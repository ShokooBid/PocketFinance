import { randomUUID } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app.js";
import { signNonce, tokenHash } from "../../src/auth/crypto.js";
import { googleVerifier } from "../../src/auth/google.js";
import { createAuthService } from "../../src/auth/service.js";
import { testConfig, testRateLimits } from "../fixtures.js";
import { disposableDatabase } from "../support/disposable.js";

const database = disposableDatabase();
const db = database.db;
const config = testConfig();
let now = new Date();
let app: Awaited<ReturnType<typeof buildApp>>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
type Tokens = { accessToken: string; tokenType: "Bearer" };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const uniqueEmail = () => `${randomUUID()}@example.invalid`;

beforeAll(async () => {
  await database.start();
  keys = await generateKeyPair("RS256");
  const jwk = await exportJWK(keys.publicKey);
  const auth = await createAuthService(
    db,
    config,
    googleVerifier(
      config,
      createLocalJWKSet({ keys: [{ ...jwk, kid: "synthetic", alg: "RS256" }] })
    ),
    () => now
  );
  app = await buildApp(config, auth, {
    logger: false,
    ...testRateLimits
  });
});
afterAll(async () => {
  try {
    await app?.close();
  } finally {
    await database.close();
  }
});

async function post(url: string, payload?: object, access?: string) {
  return app.inject({
    method: "POST",
    url: `/v1/auth/${url}`,
    ...(payload ? { payload } : {}),
    headers: access ? bearer(access) : {}
  });
}
async function challenge() {
  const response = await post("google/challenges");
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ nonce: string }>().nonce;
}
async function googleProof(
  nonce: string,
  subject = `synthetic-${randomUUID()}`,
  email = uniqueEmail(),
  extra: Record<string, unknown> = {}
) {
  const idToken = await new SignJWT({
    nonce,
    email,
    email_verified: true,
    azp: "synthetic-native-client",
    ...extra
  })
    .setProtectedHeader({ alg: "RS256", kid: "synthetic" })
    .setSubject(subject)
    .setIssuer("https://accounts.google.com")
    .setAudience("synthetic-web-client")
    .setIssuedAt(Math.floor(now.getTime() / 1000))
    .setExpirationTime(Math.floor(now.getTime() / 1000) + 300)
    .sign(keys.privateKey);
  return { nonce, idToken };
}
// Signs in with Google; a new subject creates a user, a known one signs in again.
async function signIn(subject = `synthetic-${randomUUID()}`) {
  const response = await post(
    "google",
    await googleProof(await challenge(), subject)
  );
  expect(response.statusCode, response.body).toBe(200);
  return { token: response.json<Tokens>().accessToken, subject };
}
const me = (token: string) =>
  app.inject({ url: "/v1/me", headers: bearer(token) });
const userId = async (token: string) => (await me(token)).json().id as string;
const day = 86_400_000;
const lastUsedAt = async (token: string) =>
  (
    await db.session.findUniqueOrThrow({
      where: { tokenHash: tokenHash(token) }
    })
  ).lastUsedAt.getTime();
// Runs work with a movable service clock and always restores it afterwards.
// go(ms) sets the clock to ms after the moment travel started.
async function travel(work: (go: (ms: number) => void) => Promise<void>) {
  const startedAt = now;
  try {
    await work((ms) => {
      now = new Date(startedAt.getTime() + ms);
    });
  } finally {
    now = startedAt;
  }
}

describe("opaque sessions", () => {
  it("stores only the session token hash", async () => {
    const { token } = await signIn();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const session = await db.session.findUniqueOrThrow({
      where: { tokenHash: tokenHash(token) }
    });
    expect(session.userId).toBe(await userId(token));
    expect(JSON.stringify(session)).not.toContain(token);
  });
  it("no longer serves password registration or login", async () => {
    const email = uniqueEmail();
    for (const path of ["register", "login"]) {
      const response = await post(path, {
        email,
        password: "synthetic long passphrase 17"
      });
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("NOT_FOUND");
    }
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });
  it("rejects missing, malformed, unknown and non-bearer tokens", async () => {
    const { token } = await signIn();
    expect((await app.inject("/v1/me")).statusCode).toBe(401);
    for (const header of [
      "Bearer invalid.token.signature",
      `Bearer ${"A".repeat(43)}`,
      `Bearer ${token}x`,
      `Basic ${token}`,
      token
    ])
      expect(
        (
          await app.inject({
            url: "/v1/me",
            headers: { authorization: header }
          })
        ).statusCode
      ).toBe(401);
    expect((await me(token)).statusCode).toBe(200);
  });
  it("keeps a session used within 30 days and touches its last use", async () => {
    await travel(async (go) => {
      const { token } = await signIn();
      go(29 * day);
      expect((await me(token)).statusCode).toBe(200);
      expect(await lastUsedAt(token)).toBe(now.getTime());
    });
  });
  it("rejects and deletes a session after 30 days without use", async () => {
    await travel(async (go) => {
      const { token } = await signIn();
      go(30 * day + 1000);
      expect((await me(token)).statusCode).toBe(401);
      expect(
        await db.session.count({ where: { tokenHash: tokenHash(token) } })
      ).toBe(0);
    });
  });
  it("measures inactivity from last use, so regular use outlives 30 days", async () => {
    await travel(async (go) => {
      const { token } = await signIn();
      go(20 * day);
      expect((await me(token)).statusCode).toBe(200);
      go(45 * day);
      expect((await me(token)).statusCode).toBe(200);
    });
  });
  it("writes last use at most once an hour", async () => {
    await travel(async (go) => {
      const { token } = await signIn();
      const issuedAt = now.getTime();
      go(30 * 60_000);
      expect((await me(token)).statusCode).toBe(200);
      expect(await lastUsedAt(token)).toBe(issuedAt);
      go(61 * 60_000);
      expect((await me(token)).statusCode).toBe(200);
      expect(await lastUsedAt(token)).toBe(now.getTime());
    });
  });
  it("answers parallel requests with an expired session with 401, never 500", async () => {
    await travel(async (go) => {
      const { token } = await signIn();
      go(31 * day);
      const responses = await Promise.all([me(token), me(token), me(token)]);
      expect(responses.map((response) => response.statusCode)).toEqual([
        401, 401, 401
      ]);
    });
  });
  it("removes only the signing-in user's expired sessions at sign-in", async () => {
    await travel(async (go) => {
      const first = await signIn();
      const other = await signIn();
      go(31 * day);
      const again = await signIn(first.subject);
      expect(
        await db.session.count({ where: { tokenHash: tokenHash(first.token) } })
      ).toBe(0);
      expect(
        await db.session.count({ where: { tokenHash: tokenHash(other.token) } })
      ).toBe(1);
      expect((await me(again.token)).statusCode).toBe(200);
    });
  });
  it("logs out the current or all devices by deleting sessions, without affecting another user", async () => {
    const first = await signIn();
    const second = (await signIn(first.subject)).token;
    const other = await signIn();
    expect((await post("logout", {}, first.token)).statusCode).toBe(200);
    expect((await me(first.token)).statusCode).toBe(401);
    expect(
      await db.session.count({ where: { tokenHash: tokenHash(first.token) } })
    ).toBe(0);
    expect((await me(second)).statusCode).toBe(200);
    const third = (await signIn(first.subject)).token;
    const owner = await userId(second);
    expect(
      (await post("logout", { allSessions: true }, second)).statusCode
    ).toBe(200);
    for (const revoked of [second, third])
      expect((await me(revoked)).statusCode).toBe(401);
    expect(await db.session.count({ where: { userId: owner } })).toBe(0);
    expect((await me(other.token)).statusCode).toBe(200);
    expect((await post("logout", {}, second)).statusCode).toBe(401);
  });
  it("rejects every session of a disabled user immediately", async () => {
    const { token } = await signIn();
    await db.user.update({
      where: { id: await userId(token) },
      data: { disabledAt: now }
    });
    expect((await me(token)).statusCode).toBe(401);
  });
  it("authenticates a stored token against a fresh service instance (API restart)", async () => {
    const { token } = await signIn();
    const restarted = await createAuthService(
      db,
      config,
      googleVerifier(config),
      () => now
    );
    expect((await restarted.authenticate(token)).userId).toBe(
      await userId(token)
    );
  });
  it("no longer serves refresh, linking or reauthentication", async () => {
    const { token } = await signIn();
    for (const path of ["refresh", "google/link", "reauthenticate"])
      expect((await post(path, {}, token)).statusCode).toBe(404);
  });
});

describe("Google sign-in", () => {
  it("creates a Google-only user and resolves the subject before a changed email", async () => {
    const subject = `synthetic-${randomUUID()}`;
    const email = uniqueEmail();
    const response = await post(
      "google",
      await googleProof(await challenge(), subject, email)
    );
    expect(response.statusCode, response.body).toBe(200);
    const token = response.json<Tokens>().accessToken;
    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(user).toMatchObject({ passwordHash: null, googleSubject: subject });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect((await me(token)).json()).toMatchObject({
      id: user.id,
      emailVerified: true,
      methods: { password: false, google: true }
    });
    const changed = await post(
      "google",
      await googleProof(await challenge(), subject, uniqueEmail())
    );
    expect(changed.statusCode).toBe(200);
    expect(await userId(changed.json<Tokens>().accessToken)).toBe(user.id);
    expect((await me(token)).json().email).toBe(email);
  });
  it("rejects forged, expired and mismatched nonces before trusting the proof", async () => {
    const proof = await googleProof(await challenge());
    const forged = signNonce(
      new Uint8Array(32),
      new Date(now.getTime() + 60_000)
    );
    expect((await post("google", await googleProof(forged))).statusCode).toBe(
      401
    );
    expect(
      (await post("google", { ...proof, nonce: await challenge() })).statusCode
    ).toBe(401);
    expect(
      (await post("google", { ...proof, nonce: "x".repeat(43) })).statusCode
    ).toBe(422);
    const original = now;
    try {
      now = new Date(now.getTime() + (config.challengeSeconds + 1) * 1000);
      expect((await post("google", proof)).statusCode).toBe(401);
    } finally {
      now = original;
    }
    expect((await post("google", proof)).statusCode).toBe(200);
  });
  it("rejects invalid provider proof and unverified onboarding email", async () => {
    const nonce = await challenge();
    expect(
      (await post("google", { nonce, idToken: "invalid-token" })).statusCode
    ).toBe(401);
    const email = uniqueEmail();
    expect(
      (
        await post(
          "google",
          await googleProof(await challenge(), undefined, email, {
            email_verified: false
          })
        )
      ).statusCode
    ).toBe(401);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
  });
  it("never merges a Google identity into an existing account by email", async () => {
    // Legacy rows from before Google-only sign-in, including a mixed-case,
    // space-padded email, still block a new subject with the same email.
    const legacy = uniqueEmail();
    const padded = uniqueEmail();
    const { id } = await db.user.create({
      data: { email: legacy, passwordHash: "$argon2id$legacy-synthetic" }
    });
    await db.user.create({ data: { email: ` ${padded.toUpperCase()} ` } });
    for (const email of [legacy.toUpperCase(), padded]) {
      const subject = `synthetic-${randomUUID()}`;
      expect(
        (
          await post(
            "google",
            await googleProof(await challenge(), subject, email)
          )
        ).statusCode
      ).toBe(401);
      expect(await db.user.count({ where: { googleSubject: subject } })).toBe(
        0
      );
    }
    expect(await db.user.findUniqueOrThrow({ where: { id } })).toMatchObject({
      googleSubject: null,
      email: legacy
    });
  });
  it("creates exactly one user for concurrent first sign-ins with the same subject", async () => {
    const subject = `synthetic-${randomUUID()}`;
    const email = uniqueEmail();
    const proofs = await Promise.all([
      googleProof(await challenge(), subject, email),
      googleProof(await challenge(), subject, email)
    ]);
    const results = await Promise.all(
      proofs.map((proof) => post("google", proof))
    );
    expect(
      results.every((response) => [200, 401].includes(response.statusCode))
    ).toBe(true);
    expect(await db.user.count({ where: { googleSubject: subject } })).toBe(1);
    expect(await db.user.count({ where: { email } })).toBe(1);
  });
  it("rejects disabled Google users, even with a verified proof", async () => {
    const subject = `synthetic-${randomUUID()}`;
    const login = await post(
      "google",
      await googleProof(await challenge(), subject)
    );
    await db.user.update({
      where: { id: await userId(login.json<Tokens>().accessToken) },
      data: { disabledAt: now }
    });
    expect(
      (await post("google", await googleProof(await challenge(), subject)))
        .statusCode
    ).toBe(401);
  });
  it("refuses Google challenges when Google is not configured", async () => {
    const auth = await createAuthService(
      db,
      { ...config, googleAudiences: [] },
      googleVerifier(config)
    );
    expect(() => auth.challenge()).toThrow();
  });
});
