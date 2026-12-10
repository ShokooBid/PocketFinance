import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import type { AuthService } from "../src/auth/service.js";
import { invalidCredentials } from "../src/errors.js";
import { readConfig } from "../src/config.js";
import { testConfig } from "./fixtures.js";

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
// Well-formed but never-issued Google sign-in nonce (passes the body schema).
const syntheticNonce = `9999999999.${"A".repeat(22)}.${"A".repeat(43)}`;
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
async function setup(
  auth = {} as AuthService,
  options: Parameters<typeof buildApp>[2] = { logger: false },
  config = testConfig()
) {
  const app = await buildApp(config, auth, options);
  apps.push(app);
  return app;
}

describe("Fastify foundation", () => {
  it("serves safe health, fresh server-generated request IDs and no-store", async () => {
    const app = await setup();
    const response = await app.inject({
      url: "/health",
      headers: { "x-request-id": "untrusted" }
    });
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["x-request-id"]).not.toBe("untrusted");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect((await app.inject("/health")).headers["x-request-id"]).not.toBe(
      response.headers["x-request-id"]
    );
  });
  it("rejects malformed sign-in bodies, extra fields and malformed JSON without echoing values", async () => {
    const app = await setup();
    for (const payload of [
      { nonce: "synthetic-bad-nonce", idToken: "synthetic-private-token" },
      {
        nonce: syntheticNonce,
        idToken: "synthetic-private-token",
        userId: "injected"
      }
    ]) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/auth/google",
        payload
      });
      expect(response.statusCode).toBe(422);
      expect(response.body).not.toContain("synthetic-private-token");
    }
    const malformed = await app.inject({
      method: "POST",
      url: "/v1/auth/google",
      headers: { "content-type": "application/json" },
      payload: '{"idToken":"sensitive"'
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.body).not.toContain("sensitive");
  });
  it("no longer serves password registration or login", async () => {
    const app = await setup();
    for (const path of ["register", "login"]) {
      const response = await app.inject({
        method: "POST",
        url: `/v1/auth/${path}`,
        payload: {
          email: "synthetic@example.invalid",
          password: "synthetic long passphrase"
        }
      });
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("NOT_FOUND");
      expect(response.body).not.toContain("synthetic@example.invalid");
    }
  });
  it("maps missing auth, unknown routes and unhandled errors into safe envelopes", async () => {
    const app = await setup({
      googleLogin: async () => {
        throw new Error("SQL secret synthetic-password");
      }
    } as unknown as AuthService);
    expect((await app.inject("/v1/me")).statusCode).toBe(401);
    const unknown = await app.inject("/missing?secret=synthetic-password");
    expect(unknown.statusCode).toBe(404);
    const failure = await app.inject({
      method: "POST",
      url: "/v1/auth/google",
      payload: { nonce: syntheticNonce, idToken: "synthetic-password" }
    });
    expect(failure.statusCode).toBe(500);
    expect(failure.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
        requestId: failure.headers["x-request-id"]
      }
    });
    expect(failure.body).not.toMatch(/SQL|stack|synthetic-password/);
  });
  it("enforces an exact CORS allowlist and preflight", async () => {
    const app = await setup();
    expect(
      (
        await app.inject({
          url: "/health",
          headers: { origin: "https://evil.example.invalid" }
        })
      ).statusCode
    ).toBe(403);
    const allowed = await app.inject({
      method: "OPTIONS",
      url: "/v1/auth/google",
      headers: {
        origin: "https://app.example.invalid",
        "access-control-request-method": "POST"
      }
    });
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "https://app.example.invalid"
    );
  });
  it("rate limits sign-in routes per IP with their own budget instead of the global one", async () => {
    const googleLogin = vi.fn(async () => {
      throw invalidCredentials();
    });
    const challenge = vi.fn(() => ({
      nonce: syntheticNonce,
      expiresAt: new Date(0).toISOString()
    }));
    // A global budget of 1 would block the second request; sign-in routes
    // use the sign-in budget instead.
    const app = await setup(
      { googleLogin, challenge } as unknown as AuthService,
      { logger: false, rateLimitMax: 1, signInRateLimitMax: 3 }
    );
    for (let i = 0; i < 4; i++) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/auth/google",
        payload: { nonce: syntheticNonce, idToken: "synthetic-invalid" }
      });
      expect(response.statusCode).toBe(i < 3 ? 401 : 429);
    }
    expect(googleLogin).toHaveBeenCalledTimes(3);
    // The challenge route keeps its own counter.
    for (let i = 0; i < 4; i++)
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/v1/auth/google/challenges"
          })
        ).statusCode
      ).toBe(i < 3 ? 201 : 429);
    expect(challenge).toHaveBeenCalledTimes(3);
    const other = await app.inject({
      method: "POST",
      url: "/v1/auth/google",
      remoteAddress: "127.0.0.2",
      payload: { nonce: syntheticNonce, idToken: "synthetic-invalid" }
    });
    expect(other.statusCode).toBe(401);
    const limited = await setup({} as AuthService, {
      logger: false,
      rateLimitMax: 1
    });
    await limited.inject("/health");
    const response = await limited.inject("/health");
    expect(response.statusCode).toBe(429);
    expect(response.json().error.code).toBe("RATE_LIMITED");
  });
  it("ignores X-Forwarded-For unless the connecting peer is a trusted proxy", async () => {
    const proxy = "10.0.0.9";
    const health = (
      app: Awaited<ReturnType<typeof setup>>,
      peer: string,
      forwarded: string
    ) =>
      app
        .inject({
          url: "/health",
          remoteAddress: peer,
          headers: { "x-forwarded-for": forwarded }
        })
        .then((response) => response.statusCode);
    const limits = { logger: false, rateLimitMax: 1 } as const;

    // Default: every client behind the proxy shares the proxy's bucket.
    const untrusting = await setup({} as AuthService, limits);
    expect(await health(untrusting, proxy, "203.0.113.5")).toBe(200);
    expect(await health(untrusting, proxy, "198.51.100.7")).toBe(429);

    const trusting = await setup({} as AuthService, limits, {
      ...testConfig(),
      trustProxy: ["10.0.0.0/8"]
    });
    // Two clients behind the trusted proxy get separate buckets.
    expect(await health(trusting, proxy, "203.0.113.5")).toBe(200);
    expect(await health(trusting, proxy, "198.51.100.7")).toBe(200);
    // A spoofed leftmost entry doesn't change the key: the proxy appended the
    // real client IP on the right.
    expect(await health(trusting, proxy, "192.0.2.1, 203.0.113.5")).toBe(429);
    // A direct, untrusted peer can't choose its IP with the header.
    expect(await health(trusting, "198.51.100.99", "192.0.2.50")).toBe(200);
    expect(await health(trusting, "198.51.100.99", "192.0.2.51")).toBe(429);
  });
  it("denies every browser origin when the CORS allowlist is empty", async () => {
    const app = await setup(
      {} as AuthService,
      { logger: false },
      {
        ...testConfig(),
        origins: []
      }
    );
    const fromBrowser = await app.inject({
      url: "/health",
      headers: { origin: "https://app.example.invalid" }
    });
    expect(fromBrowser.statusCode).toBe(403);
    expect(fromBrowser.json().error.code).toBe("ORIGIN_DENIED");
    // Native clients send no Origin header.
    expect((await app.inject("/health")).statusCode).toBe(200);
  });
  it("generates OpenAPI from implemented Zod route contracts", async () => {
    const app = await setup();
    await app.ready();
    const paths = app.swagger().paths!;
    expect(Object.keys(paths)).toHaveLength(5);
    for (const retired of [
      "register",
      "login",
      "refresh",
      "google/link",
      "reauthenticate"
    ])
      expect(paths).not.toHaveProperty(`/v1/auth/${retired}`);
    expect(paths["/v1/auth/google"]?.post).toHaveProperty("requestBody");
    expect(paths["/v1/me"]?.get?.security).toEqual([{ bearerAuth: [] }]);
  });
  it("logs no raw request, token, provider or database error values", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      }
    });
    const app = await setup(
      {
        googleLogin: async () => {
          throw new Error("synthetic-database-secret");
        }
      } as unknown as AuthService,
      { logger: { level: "info", stream } }
    );
    await app.inject({
      method: "POST",
      url: "/v1/auth/google?token=synthetic-query-secret",
      headers: {
        authorization: "Bearer synthetic-bearer-secret",
        cookie: "synthetic-cookie-secret"
      },
      payload: { nonce: syntheticNonce, idToken: "synthetic-id-token-secret" }
    });
    expect(lines.join("")).not.toMatch(/synthetic-/);
    expect(lines.join("")).toContain("request completed");
  });
  it.each(["development", "production"] as const)(
    "keeps detailed terminal errors limited to development (%s)",
    async (environment) => {
      const lines: string[] = [];
      const stream = new Writable({
        write(chunk, _encoding, callback) {
          lines.push(String(chunk));
          callback();
        }
      });
      const failure = Object.assign(
        new Error("Synthetic missing database column", {
          cause: new Error("Synthetic driver cause")
        }),
        {
          code: "P2022",
          meta: { query: "private-error-metadata" }
        }
      );
      const app = await setup(
        {
          googleLogin: async () => {
            throw failure;
          }
        } as unknown as AuthService,
        { logger: { level: "info", stream } },
        { ...testConfig(), environment }
      );
      const response = await app.inject({
        method: "POST",
        url: "/v1/auth/google?token=private-query-value",
        headers: { authorization: "Bearer private-header-value" },
        payload: { nonce: syntheticNonce, idToken: "private-payload-token" }
      });
      expect(response.statusCode).toBe(500);
      expect(response.body).not.toMatch(/Synthetic|P2022|stack/);
      const output = lines.join("");
      const records = output
        .trim()
        .split("\n")
        .map(
          (line) =>
            JSON.parse(line) as {
              msg: string;
              requestId?: string;
              route?: string;
              statusCode?: number;
              err?: {
                message?: string;
                stack?: string;
                code?: string;
                cause?: { message?: string };
              };
            }
        );
      const record = records.find((row) => row.msg === "request failed")!;
      expect(record).toMatchObject({
        requestId: response.headers["x-request-id"],
        route: "/v1/auth/google",
        statusCode: 500
      });
      if (environment === "development") {
        expect(record.err).toMatchObject({
          message: failure.message,
          code: "P2022",
          cause: { message: "Synthetic driver cause" }
        });
        expect(record.err?.stack).toContain("app.test.ts");
      } else {
        expect(record.err).toBeUndefined();
        expect(output).not.toMatch(/Synthetic|P2022/);
      }
      expect(output).not.toMatch(
        /private-query-value|private-header-value|private-payload|private-error-metadata/
      );
      // Startup errors use this same serializer without a request context.
      lines.length = 0;
      app.log.error({ err: failure }, "API startup failed.");
      if (environment === "development")
        expect(lines.join("")).toContain(failure.message);
      else expect(lines.join("")).not.toMatch(/Synthetic|P2022/);
    }
  );
  it("logs rejected requests and validation fields in development without logging request bodies", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      }
    });
    const app = await setup(
      {} as AuthService,
      { logger: { level: "info", stream } },
      { ...testConfig(), environment: "development" }
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/auth/google",
          payload: { nonce: "invalid", idToken: "private-token-value" }
        })
      ).statusCode
    ).toBe(422);
    expect((await app.inject("/v1/me")).statusCode).toBe(401);
    expect(
      (await app.inject("/missing?token=private-query-value")).statusCode
    ).toBe(404);
    const records = lines
      .join("")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            msg: string;
            level: number;
            statusCode?: number;
            validation?: { field: string; message: string }[];
          }
      );
    const invalid = records.find(
      (row) => row.msg === "request rejected" && row.statusCode === 422
    )!;
    expect(invalid.level).toBe(40);
    expect(
      invalid.validation?.some(
        (issue) => issue.field.includes("nonce") && !!issue.message
      )
    ).toBe(true);
    expect(
      records.some(
        (row) => row.msg === "request rejected" && row.statusCode === 401
      )
    ).toBe(true);
    expect(
      records.some(
        (row) => row.msg === "route not found" && row.statusCode === 404
      )
    ).toBe(true);
    expect(lines.join("")).not.toMatch(
      /private-token-value|private-query-value/
    );
  });
  it("validates configuration without echoing secrets", () => {
    expect(() =>
      readConfig({ ACCESS_TOKEN_SECRET: "synthetic-secret" })
    ).toThrow("Invalid API configuration");
    const env = {
      DATABASE_URL: "postgresql://unused:unused@localhost/unused",
      ACCESS_TOKEN_SECRET: "A".repeat(43),
      NODE_ENV: "production",
      GOOGLE_CLIENT_IDS: "synthetic-web-client",
      GOOGLE_PRESENTER_IDS: "synthetic-native-client"
    };
    expect(readConfig(env).challengeSeconds).toBe(300);
    for (const origins of [
      "*",
      "http://app.example.invalid",
      "https://app.example.invalid/path"
    ])
      expect(() => readConfig({ ...env, CORS_ORIGINS: origins })).toThrow(
        "CORS"
      );
    expect(
      readConfig({ ...env, CORS_ORIGINS: "https://app.example.invalid" })
        .origins
    ).toEqual(["https://app.example.invalid"]);
  });
  it("allows an empty CORS allowlist in production, which serves only native clients", () => {
    const config = readConfig({
      DATABASE_URL: "postgresql://unused:unused@localhost/unused",
      ACCESS_TOKEN_SECRET: "A".repeat(43),
      NODE_ENV: "production",
      GOOGLE_CLIENT_IDS: "synthetic-web-client",
      GOOGLE_PRESENTER_IDS: "synthetic-native-client"
    });
    expect(config.origins).toEqual([]);
  });
  it("trusts proxies only by address and refuses true, hop counts and catch-all ranges", () => {
    const env = {
      DATABASE_URL: "postgresql://unused:unused@localhost/unused",
      ACCESS_TOKEN_SECRET: "A".repeat(43)
    };
    const trustProxy = (value?: string) =>
      readConfig(value === undefined ? env : { ...env, TRUST_PROXY: value })
        .trustProxy;
    expect(trustProxy()).toBe(false);
    expect(trustProxy("")).toBe(false);
    expect(trustProxy("false")).toBe(false);
    expect(trustProxy("10.0.0.0/8, 2001:db8::/32 ,203.0.113.7")).toEqual([
      "10.0.0.0/8",
      "2001:db8::/32",
      "203.0.113.7"
    ]);
    expect(trustProxy("uniquelocal,loopback")).toEqual([
      "uniquelocal",
      "loopback"
    ]);
    for (const value of [
      "true",
      "1",
      "0",
      "10.0.0.0/0",
      "::/0",
      "10.0.0.0/33",
      "10.0.0.0/8/1",
      "10.0.0.0/x",
      "private-proxy-value",
      ","
    ])
      expect(() => trustProxy(value)).toThrow(
        /^Invalid TRUST_PROXY\. Use false, or trusted proxy addresses, CIDR ranges or loopback\/linklocal\/uniquelocal\.$/
      );
  });
  it("requires both Google client ID lists in production only", () => {
    const env = {
      DATABASE_URL: "postgresql://unused:unused@localhost/unused",
      ACCESS_TOKEN_SECRET: "A".repeat(43),
      CORS_ORIGINS: "https://app.example.invalid"
    };
    const production = { ...env, NODE_ENV: "production" };
    for (const google of [
      {},
      { GOOGLE_CLIENT_IDS: "synthetic-web-client" },
      { GOOGLE_PRESENTER_IDS: "synthetic-native-client" },
      { GOOGLE_CLIENT_IDS: " , ", GOOGLE_PRESENTER_IDS: " , " }
    ])
      expect(() => readConfig({ ...production, ...google })).toThrow(
        "GOOGLE_CLIENT_IDS and GOOGLE_PRESENTER_IDS"
      );
    for (const environment of ["development", "test"])
      expect(
        readConfig({ ...env, NODE_ENV: environment }).googleAudiences
      ).toEqual([]);
  });
  it("defaults session inactivity expiry to 30 days and bounds it to 1-365", () => {
    const env = {
      DATABASE_URL: "postgresql://unused:unused@localhost/unused",
      ACCESS_TOKEN_SECRET: "A".repeat(43)
    };
    expect(readConfig(env).sessionIdleMs).toBe(30 * 86_400_000);
    expect(readConfig({ ...env, SESSION_IDLE_DAYS: "7" }).sessionIdleMs).toBe(
      7 * 86_400_000
    );
    for (const value of ["0", "366", "1.5", "private-idle-value"])
      expect(() => readConfig({ ...env, SESSION_IDLE_DAYS: value })).toThrow(
        /^Invalid API configuration\. Check the environment template\.$/
      );
  });
});
