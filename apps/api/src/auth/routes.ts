import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { invalidCredentials } from "../errors.js";
import { nonceFormat } from "./crypto.js";
import type { AuthService, Principal } from "./service.js";

declare module "fastify" {
  interface FastifyRequest {
    principal: Principal | null;
  }
  interface FastifyInstance {
    authenticate(request: FastifyRequest): Promise<void>;
  }
}

export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string()
  })
});
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  413: errorSchema,
  415: errorSchema,
  422: errorSchema,
  429: errorSchema,
  500: errorSchema,
  503: errorSchema
};
const googleInput = z.strictObject({
  nonce: z.string().regex(nonceFormat),
  idToken: z.string().min(1).max(16384)
});
// One opaque bearer token per device. It is valid until logout or
// SESSION_IDLE_DAYS without use.
const tokens = z.object({
  accessToken: z.string(),
  tokenType: z.literal("Bearer")
});
const ok = z.object({ ok: z.literal(true) });
const challengeResponse = z.object({
  nonce: z.string(),
  expiresAt: z.iso.datetime()
});

// Per-IP request budget for the unauthenticated sign-in routes. app.ts owns
// the numbers; this module only decides which routes it covers.
export type SignInRateLimit = { max: number; timeWindow: string };

export function registerAuthRoutes(
  instance: FastifyInstance,
  auth: AuthService,
  signInRateLimit: SignInRateLimit
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  app.decorateRequest("principal", null);
  app.decorate("authenticate", async (request: FastifyRequest) => {
    const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(
      request.headers.authorization ?? ""
    );
    if (!match?.[1]) throw invalidCredentials();
    request.principal = await auth.authenticate(match[1]);
  });

  // Google is the only sign-in method and there is no per-account limiter, so
  // both sign-in routes replace the global per-IP limit with the stricter
  // sign-in budget. Each route keeps its own counter.
  const signInLimit = { rateLimit: signInRateLimit };
  const schema = { tags: ["Authentication"], response: errors };
  const secured = { ...schema, security: [{ bearerAuth: [] }] };

  app.post(
    "/v1/auth/google/challenges",
    {
      config: signInLimit,
      schema: {
        ...schema,
        response: { ...errors, 201: challengeResponse }
      }
    },
    async (_request, reply) => reply.code(201).send(auth.challenge())
  );
  app.post(
    "/v1/auth/google",
    {
      config: signInLimit,
      schema: {
        ...schema,
        body: googleInput,
        response: { ...errors, 200: tokens }
      }
    },
    async (request) => auth.googleLogin(request.body)
  );
  app.post(
    "/v1/auth/logout",
    {
      preHandler: app.authenticate,
      schema: {
        ...secured,
        body: z.strictObject({ allSessions: z.boolean().default(false) }),
        response: { ...errors, 200: ok }
      }
    },
    async (request) => {
      await auth.logout(request.principal!, request.body.allSessions);
      return { ok: true as const };
    }
  );
  app.get(
    "/v1/me",
    {
      preHandler: app.authenticate,
      schema: {
        ...secured,
        response: {
          ...errors,
          200: z.object({
            id: z.uuid(),
            email: z.string(),
            emailVerified: z.boolean(),
            methods: z.object({ password: z.boolean(), google: z.boolean() })
          })
        }
      }
    },
    async (request) => auth.currentUser(request.principal!)
  );
}
