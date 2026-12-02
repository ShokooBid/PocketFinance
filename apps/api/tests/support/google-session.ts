import { randomUUID } from "node:crypto";
import type { GoogleVerifier } from "../../src/auth/google.js";

type Injector = {
  inject(options: {
    method: "POST";
    url: string;
    payload?: object;
  }): Promise<{ statusCode: number; body: string; json(): unknown }>;
};

// Test-only Google verifier: the ID token is the Google subject, and a verified
// synthetic email is derived from it. Real ID-token checks are covered by
// tests/google.test.ts and tests/integration/auth.test.ts.
export const fakeGoogle: GoogleVerifier = (idToken) =>
  Promise.resolve({
    subject: idToken,
    email: syntheticEmail(idToken),
    verifiedEmail: true
  });

export const syntheticEmail = (subject: string) =>
  `${subject.toLowerCase()}@example.invalid`;

// Signs in a new synthetic user through the real challenge and /v1/auth/google
// routes. The app's auth service must use fakeGoogle.
export async function googleSignIn(
  app: Injector,
  subject = `synthetic-${randomUUID()}`
) {
  const challenge = await app.inject({
    method: "POST",
    url: "/v1/auth/google/challenges"
  });
  if (challenge.statusCode !== 201)
    throw new Error(`Google challenge failed: ${challenge.statusCode}`);
  const { nonce } = challenge.json() as { nonce: string };
  const response = await app.inject({
    method: "POST",
    url: "/v1/auth/google",
    payload: { nonce, idToken: subject }
  });
  if (response.statusCode !== 200)
    throw new Error(
      `Google sign-in failed: ${response.statusCode} ${response.body}`
    );
  const { accessToken } = response.json() as { accessToken: string };
  return { token: accessToken, email: syntheticEmail(subject), subject };
}
