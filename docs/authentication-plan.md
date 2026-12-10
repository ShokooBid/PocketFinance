# Authentication plan: Google sign-in and device sessions

Accepted on 2026-10-19 at the user's request and implemented in Issues #7, #11
and #16. **Simplified on 2026-11-25**
([#143](https://github.com/ShokooBid/PocketFinance/issues/143)): the
original JWT + rotating refresh-token design, Google linking and
reauthentication were replaced by one opaque session token per device. The
section [Why the design was simplified](#why-the-design-was-simplified) records
the trade-off. **Amended on 2026-11-30**
([#151](https://github.com/ShokooBid/PocketFinance/issues/151)): sessions now
end after 30 days without use. **Amended on 2026-12-02**
([#161](https://github.com/ShokooBid/PocketFinance/issues/161)): email/password
registration and login were removed; Google is the only sign-in method. See
[Why sign-in is Google-only](#why-sign-in-is-google-only). See the
[development guide](../DEVELOPMENT.md) for configuration and verification, and
the [API source](../apps/api/src/openapi.ts) for routes.

The avatar menu offers **Accounts** and **Sign out** or **Exit demo**
([#124](https://github.com/ShokooBid/PocketFinance/issues/124)). Signing out or
exiting the demo discards the transaction draft without a prompt. All-device
sign-out is an API capability.

## User experience

Signed-out users see one **Sign in** screen (`/sign-in`, `src/sign-in-form.tsx`,
rules in `src/sign-in-data.ts`) with **Continue with Google** and **Explore
demo**. There is no separate create-account screen: the first Google sign-in
creates the account. Builds that cannot use Google show only the demo with a
short reason: the web preview and builds without an API URL ("isn't available in
this preview"), and Expo Go or builds missing client IDs ("isn't set up in this
build"). A refused Google sign-in shows one neutral message, so accounts cannot
be probed. After the first sign-in, finance setup (currency, then first account)
completes onboarding. A signed-in device
**stays signed in until the user signs out**, as long as it is used at least
once every 30 days: closing/reopening the app restores the session with no
renewal step. Sign-out on another device ("all devices"), a disabled account,
30 days without use, or missing secure credentials require signing in again.
Google cancellation or failure leaves the sign-in screen usable. Biometric app
lock, automatic account merging, a second login method (for example Sign in with
Apple) and web Google sign-in remain separate work.

## Database responsibilities

| Model | Meaning and invariant |
| --- | --- |
| `User` | Stable owner of finance data. `passwordHash` is legacy and unused since #161 (kept to avoid a migration; null for every Google account). `googleSubject` is Google's verified `sub`, unique and nonblank when set; it is never an email or client value. `emailVerifiedAt` records verified contact email; `disabledAt` blocks every session immediately. |
| `Session` | One signed-in device: `userId`, a unique SHA-256 hex `tokenHash`, `createdAt`, `lastUsedAt`. It expires after `SESSION_IDLE_DAYS` without use; deleting the row is revocation. |

Session tokens have 256 bits of cryptographically random entropy, so a SHA-256
hash supports lookup without storing the bearer secret. SQL enforces hash syntax,
token and subject uniqueness and nonblank subjects; it cannot prove randomness or
that the application actually hashed a secret.

Migration `20261125000000_opaque_sessions` copies each `AuthIdentity` subject onto
its existing user (same user ID, so linked and Google-only ledgers are kept),
drops `AuthIdentity`, `AuthChallenge`, `RefreshToken` and the `AuthProvider`
enum, and deletes all old sessions: every device signs in once more. No finance
row is changed. Foreign keys use RESTRICT; account deletion, when built, must
delete sessions and owned finance data explicitly.

The service creates a Google user atomically with its subject, rejects disabled
accounts, and never issues a session without a valid Google proof. Emails are
normalized by trimming and lowercasing, including for Google email collisions;
the `User_normalized_email_key` index closes races. Request bodies are never
logged.

## Google sign-in

1. The app calls `POST /v1/auth/google/challenges` and receives a short-lived
   nonce (`CHALLENGE_TTL_SECONDS`, default 300). The nonce is stateless:
   `<expiry>.<random>.<HMAC-SHA256>` signed with `ACCESS_TOKEN_SECRET`. It is not
   stored and **not single-use**; it only proves the ID token was requested for
   this server within the window.
2. The native Google SDK embeds that exact nonce in the ID token. The backend
   rejects a forged or expired nonce before any provider I/O, then verifies the ID
   token's signature, issuer, configured audience, authorized presenter, expiry,
   subject and nonce equality. A client-supplied user ID is never accepted.
3. Resolve `User.googleSubject` first, so the owner stays stable when Google
   changes the email claim.
4. For a new subject, require a verified email with no existing account and
   create the user with its subject atomically.
5. If the email already belongs to a PocketFinance account (for example a
   legacy password account from before #161), return the generic credential
   error. Accounts are never merged by email.
6. Success issues a PocketFinance session token. Google ID tokens are never API
   bearer tokens; only identity scopes are requested.

These choices follow Google's
[OpenID Connect verification guidance](https://developers.google.com/identity/openid-connect/openid-connect).

Production requires both `GOOGLE_CLIENT_IDS` (audiences) and
`GOOGLE_PRESENTER_IDS` (authorized presenters); the API refuses to start without
them, because without them nobody could sign in. Android ID tokens always carry
the Android client ID as `azp`, so it must be a listed presenter.

## Why sign-in is Google-only

Password sign-up let anyone register an email they don't own. Because accounts
are never merged by email, that also blocked the real owner's Google sign-in.
Fixing it needed email verification codes and a mail sender, and the planned
free hosting (#145) blocks outbound SMTP. For a pre-release portfolio project,
removing passwords was simpler: Google has already verified the email, and
password hashing, password reset, per-email rate limits and email codes all
disappear (#153 and #154 were closed). Accepted consequences:

- Legacy local password-only accounts can no longer sign in, and a Google
  sign-in with the same email is still refused. Pre-release data is synthetic.
- Web and Expo Go can only show the demo; real sign-in needs a development or
  release build.
- Apple usually requires Sign in with Apple when an app offers only a
  third-party login (guideline 4.8). Needed before any iOS release.
- `/v1/auth/google*` has no per-account limiter. Each route has its own per-IP
  limit of 10 a minute, stricter than the global 60 (#156).

## Sessions

Google sign-in returns `{ accessToken, tokenType: "Bearer" }`.
`accessToken` is an opaque 43-character random value; only its hash is stored.
Every protected request hashes the bearer token and loads the session with its
user in one lookup, rejecting a missing session or disabled user. Responses are
the same generic 401 for every failure.

**Inactivity expiry (#151).** A session whose `lastUsedAt` is
`SESSION_IDLE_DAYS` (default 30, 1–365) or more in the past is deleted and the
request gets the same 401. Otherwise `lastUsedAt` is touched (set to now; the
token never changes) when it is more than an hour old, so most requests do not
write. Timestamps come from the
service clock. The rule lives in `api/src/auth/session-policy.ts`.

`POST /v1/auth/logout` deletes the current session, or all of the user's
sessions with `{ "allSessions": true }`. Revocation is immediate. Each sign-in
deletes that user's expired sessions, so no cleanup job exists. Raw tokens, authorization headers and
Google proofs never belong in logs.

The mobile app stores `{ version: 2, token }` in Expo SecureStore
(`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) and verifies it with `GET /v1/me` before
showing authenticated navigation. Any 401 clears the stored token and returns to
sign-in; requests are never replayed. A network failure, rate limit or server
outage keeps the token and offers a retry. If the server cannot confirm logout,
the app still clears local credentials and reports that the server session may
remain active; a later all-device sign-out removes it. A stored version 1
(refresh-token) record fails validation and is discarded.

For native verification on a development build: sign in, close the app, change
the device clock or wait, reopen and confirm protected screens load with no auth
request other than `/v1/me`. With two devices, confirm device sign-out revokes
only its session and all-device sign-out revokes both.

## Why the design was simplified

The previous design used 15-minute JWTs plus rotating refresh tokens with replay
detection, persistent/bounded session policies, a reauthentication window, a
Google linking flow, single-use challenge rows and a cleanup CLI: five auth
tables and a large client state machine (single-flight refresh, a durable
"refresh pending" marker, an ambiguous-renewal state). For a pre-release,
single-API portfolio app whose requirement is "stay signed in until sign-out",
that machinery mostly protected against a lifetime the product no longer wanted.

Kept: hashed storage, instant server-side revocation (per device and all devices),
disabled-account blocking, owner scoping, generic errors and Google verification.
Given up, deliberately:

- **Stolen token theft detection.** A copied token works until sign-out or 30
  days without use; there is no rotation to reveal reuse. Mitigation: SecureStore
  device-only storage, HTTPS, inactivity expiry (#151) and remote all-device
  sign-out.
- **Single-use Google nonces.** A captured ID token could be replayed within the
  nonce window; it still requires a valid Google signature for this app.
- **Google linking and reauthentication.** Not needed now that Google is the
  only sign-in method (#161).

Reconsider rotation or expiry before handling real financial data at scale.
OAuth background: [RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14).

## Provider setup and mobile builds

Native Google sign-in needs an Expo development build/config plugin; it cannot
be tested in Expo Go. See
[Expo's Google authentication guide](https://docs.expo.dev/guides/google-authentication/).

Configure a Google project/consent screen with synthetic test users, Android
package name and signing certificate fingerprints, iOS bundle identifier, and
the backend/web audience as required by the chosen library. Keep development and
release client registrations distinct and document their allowed audiences. Public
OAuth client IDs may be app configuration; client secrets/signing keys may not.
Browser OAuth fallback, if introduced, uses PKCE, state, exact redirect
validation and a system browser, never an embedded password webview.

Before iOS distribution, Issue #22 must review Apple's
[Login Services guideline 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services).
Google login generally requires an equivalent login option meeting Apple's
privacy requirements unless an exception applies. With Google as the only
sign-in method, plan Sign in with Apple or a documented qualifying alternative
before submission (accepted risk in #161).

## Issue history and verification

| Issue | Responsibility |
| --- | --- |
| [#6](https://github.com/ShokooBid/PocketFinance/issues/6) | Original schema, additive migration, disabled synthetic seeds, fresh/upgrade database tests. |
| #8 | Fastify, validated contracts, redaction, configuration foundation before auth routes. |
| [#7](https://github.com/ShokooBid/PocketFinance/issues/7) | Password and Google backend login (originally with rotation and linking). |
| [#11](https://github.com/ShokooBid/PocketFinance/issues/11) | Native Google development build, forms/provider flow, secure session restore. |
| [#16](https://github.com/ShokooBid/PocketFinance/issues/16) | Current/all-device logout and accurate privacy statements (linking later removed). |
| [#20](https://github.com/ShokooBid/PocketFinance/issues/20) / [#21](https://github.com/ShokooBid/PocketFinance/issues/21) | API and mobile auth tests. |
| [#22](https://github.com/ShokooBid/PocketFinance/issues/22) | Physical-device and iOS login-policy review. |
| [#151](https://github.com/ShokooBid/PocketFinance/issues/151) | Session expiry after 30 days without use. |
| [#161](https://github.com/ShokooBid/PocketFinance/issues/161) | Google-only sign-in: password routes, Argon2 and the sign-up screen removed. |

Tests use only synthetic subjects and token hashes; CI never contacts Google or
needs real credentials. Provider verification uses local signed fixtures; manual
development-build tests verify the actual Google setup. Finance ownership
protections remain required for all login methods.
