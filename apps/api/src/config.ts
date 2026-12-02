import { z } from "zod";

const seconds = z.coerce.number().int().positive().max(31_536_000);
const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.url().refine((value) => /^postgres(ql)?:/.test(value)),
  // HMAC key for Google sign-in nonces. Name kept for deployment compatibility.
  ACCESS_TOKEN_SECRET: z
    .string()
    .min(43)
    .refine((value) => {
      return (
        /^[A-Za-z0-9_-]+$/.test(value) &&
        Buffer.from(value, "base64url").length >= 32
      );
    }),
  CHALLENGE_TTL_SECONDS: seconds.max(600).default(300),
  // A session unused for this many days stops working (inactivity expiry).
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  GOOGLE_CLIENT_IDS: z.string().default(""),
  GOOGLE_PRESENTER_IDS: z.string().default(""),
  CORS_ORIGINS: z.string().default("")
});

export function readConfig(environment: Record<string, string | undefined>) {
  const result = environmentSchema.safeParse(environment);
  // Never print Zod errors: they can contain environment values.
  if (!result.success)
    throw new Error(
      "Invalid API configuration. Check the environment template."
    );
  const value = result.data;
  const split = (input: string) =>
    input
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const origins = split(value.CORS_ORIGINS);
  if (
    origins.some((origin) => {
      try {
        return (
          new URL(origin).origin !== origin ||
          (value.NODE_ENV === "production" && !origin.startsWith("https://"))
        );
      } catch {
        return true;
      }
    }) ||
    (value.NODE_ENV === "production" && origins.length === 0)
  ) {
    throw new Error(
      "Configure explicit allowed CORS origins (HTTPS in production)."
    );
  }
  const googleAudiences = split(value.GOOGLE_CLIENT_IDS);
  const googlePresenters = split(value.GOOGLE_PRESENTER_IDS);
  // Google is the only sign-in method. Android ID tokens always carry azp, so
  // production needs presenters as well as audiences or every sign-in fails.
  if (
    value.NODE_ENV === "production" &&
    (googleAudiences.length === 0 || googlePresenters.length === 0)
  ) {
    throw new Error(
      "Configure GOOGLE_CLIENT_IDS and GOOGLE_PRESENTER_IDS in production."
    );
  }
  return {
    environment: value.NODE_ENV,
    host: value.HOST,
    port: value.PORT,
    databaseUrl: value.DATABASE_URL,
    nonceKey: new Uint8Array(
      Buffer.from(value.ACCESS_TOKEN_SECRET, "base64url")
    ),
    challengeSeconds: value.CHALLENGE_TTL_SECONDS,
    sessionIdleMs: value.SESSION_IDLE_DAYS * 86_400_000,
    googleAudiences,
    googlePresenters,
    origins
  };
}

export type Config = ReturnType<typeof readConfig>;
