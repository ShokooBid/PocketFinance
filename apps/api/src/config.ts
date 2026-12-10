import { isIP } from "node:net";
import { z } from "zod";

// Fastify `trustProxy`: decides which X-Forwarded-For entries become
// `request.ip`, the rate-limit key. Only proxies identified by address are
// trusted, so the immediate peer is always checked:
// - `true` would trust every entry, letting a client pick a new IP per request;
// - hop counts cannot check the peer, and Fastify 5 treats them as "trust
//   nothing", so they are refused rather than silently ignored.
export type TrustProxy = false | string[];
// proxy-addr's named ranges (private and local networks only).
const namedProxyRanges = new Set(["loopback", "linklocal", "uniquelocal"]);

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
  CORS_ORIGINS: z.string().default(""),
  TRUST_PROXY: z.string().default("")
});

const split = (input: string) =>
  input
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

// A named range, or an IPv4/IPv6 address with an optional CIDR prefix. A /0
// prefix is refused: trusting every address is as unsafe as `true`.
function isProxyRange(range: string) {
  if (namedProxyRanges.has(range)) return true;
  const [address = "", prefix, ...rest] = range.split("/");
  const version = isIP(address);
  if (version === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  if (!/^\d+$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits >= 1 && bits <= (version === 4 ? 32 : 128);
}

// Returns undefined for an invalid value so the caller can fail without
// echoing it.
function parseTrustProxy(input: string): TrustProxy | undefined {
  const value = input.trim();
  if (value === "" || value === "false") return false;
  const ranges = split(value);
  return ranges.length > 0 && ranges.every(isProxyRange) ? ranges : undefined;
}

export function readConfig(environment: Record<string, string | undefined>) {
  const result = environmentSchema.safeParse(environment);
  // Never print Zod errors: they can contain environment values.
  if (!result.success)
    throw new Error(
      "Invalid API configuration. Check the environment template."
    );
  const value = result.data;
  // An empty list is allowed everywhere and denies every browser origin. The
  // API serves native clients, which send no Origin (TECHNICAL_DECISIONS.md).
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
    })
  ) {
    throw new Error("Configure exact CORS origins (HTTPS in production).");
  }
  const trustProxy = parseTrustProxy(value.TRUST_PROXY);
  if (trustProxy === undefined)
    throw new Error(
      "Invalid TRUST_PROXY. Use false, or trusted proxy addresses, CIDR ranges or loopback/linklocal/uniquelocal."
    );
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
    origins,
    trustProxy
  };
}

export type Config = ReturnType<typeof readConfig>;
