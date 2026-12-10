# Lightweight threat model

## Scope and assumptions

This is the PocketFinance threat model, amended on 2026-10-30 for
[Issue #64](mobile-redesign/README.md). It covers the Expo mobile app, Fastify API,
PostgreSQL, fixed/personal categories, named financial accounts, same-currency
transfers, logs and deployment. Account-bound CSV/PDF processing is a later
increment with acceptance gates below; no upload provider is enabled by #64.
Bank connections, receipt/voice execution and external AI integrations remain
outside the implemented boundary and require a separate review before enablement.

Google sign-in is an additional identity-provider trust boundary as of 2026-10-19.
Only identity information crosses it; financial records are not sent to Google.

Protected assets include transaction data, categories, financial accounts/opening
balances, permanent currency choices, statement drafts/provenance, account identity,
session token hashes, database credentials and operational logs.

Reporting in #117 keeps aggregate reads scoped to the authenticated owner and one
account currency. `allDates=true` intentionally removes only the date constraint;
it does not enable cross-user/currency access or an unbounded transaction response.
Recents stay capped, transfers stay excluded, and unsafe totals fail explicitly.
Each summary response uses one database snapshot. Client request guards reject
stale selection/source results. The
[verification record](mobile-redesign/verification.md#issue-117-overview-reports-2026-11-17)
documents the executed ownership/currency tests and outstanding device checks.

## Threats and mitigations

| Threat                                                                                      | Primary mitigation                                                                                                                                                                                                                        | Residual risk / verification                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Account takeover through password guessing or credential stuffing                           | Not applicable since #161: there are no PocketFinance passwords. Sign-in is Google-only, so password strength, reuse and recovery are Google's responsibility; sessions still revoke immediately (device or all devices) | **Accepted risks (#161):** no Sign in with Apple yet (App Store 4.8, needed before an iOS release); web and Expo Go are demo-only; legacy local password-only accounts cannot sign in. Test that `/v1/auth/register` and `/login` return 404. |
| Forged or replayed Google login proof                                                       | Verify signature, issuer, configured audience/authorized presenter, expiry and a server-signed, short-lived nonce on the server using a maintained library; use the provider subject as identity                                                    | Nonces are stateless and not single-use: a captured ID token can be replayed within the nonce window (default 5 min). Test wrong client, expiry, signature, forged/expired nonces, unavailable keys and outages. |
| Account takeover through automatic email linking                                            | No linking flow exists; a Google proof whose email matches an existing account is rejected. `User.googleSubject` is unique and never reassigned                                                                         | Test matching-email collisions, unverified email claims and concurrent first sign-in. Linking, recovery and merging are deferred.                                                                                        |
| Stolen session token                                                                        | Store only hashes server-side; HTTPS only; OS secure storage on device; never log tokens; all-device sign-out and `disabledAt` revoke immediately; sessions expire after `SESSION_IDLE_DAYS` (default 30) without use (#151)                | **Accepted risk:** tokens do not rotate, so a copied token works until sign-out or 30 days without use, and reuse is not detected while it is used. Test idle expiry boundaries, hourly `lastUsedAt` touch and sign-in cleanup. |
| Stolen/lost device or leaked mobile token                                                   | Store tokens only in OS secure storage (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`); give users a logout/all-device revocation path; never expose tokens in diagnostics                                                                         | A device compromised at the OS level can use the session until it is revoked from another device; an abandoned device's session ends after 30 days without use.                                                                                    |
| Cross-user data read or write (IDOR)                                                        | Derive identity from the authenticated session; scope every transaction query by owner; validate category references as shared-or-owned in API and SQL; integration-test with two users                                                   | An untested new endpoint can regress isolation. Require authorization tests for every resource route and code review of ownership filters.                                                                               |
| Secret, token, or financial-data leakage through source control, logs, analytics, or errors | Use `.env` files outside version control, `.env.example` without secrets, structured-log redaction, safe error envelope, and no raw request-body/auth-header logging                                                                      | An operator with production infrastructure access remains privileged. Restrict access and review logs/configuration before release.                                                                                      |
| CSV formula injection, malformed rows, or unintended bulk import                            | Treat CSV as untrusted; parse with size/row limits; validate schema and row values; render imported text safely; neutralize spreadsheet formula prefixes in exports; preview and explicitly confirm before commit                         | Supported bank formats vary. Document the format and test dangerous prefixes (`=`, `+`, `-`, `@`) and malformed/oversized files.                                                                                         |
| Network interception or API abuse                                                           | Enforce HTTPS in production, use an explicit CORS allowlist, authenticate protected endpoints, validate all input, constrain pagination/date ranges, and rate-limit sensitive routes                                                      | A compromised trusted network or client remains possible. Do not claim end-to-end encryption; monitor service errors without storing sensitive payloads.                                                                 |
| Database loss, corruption, or unsafe migration                                              | Use Prisma migrations, least-privilege database credentials, tested backups/restores before beta, and reversible/verified migration procedures                                                                                            | Backup retention and recovery objectives are not yet set. Define and test them before production deployment.                                                                                                             |
| Accidental or malicious transaction changes                                                 | Require authenticated writes, validate requests, make destructive UI flows deliberate, retain audit-relevant timestamps, and test duplicate/retry behavior                                                                                | Full audit history/versioning is deferred. Communicate destructive actions clearly and add deeper audit logging before regulated use.                                                                                    |
| User mutation of fixed defaults or cross-user category trees                                | Single-ID category/parent references with shared-or-owned SQL/API guards; immutable null-owner defaults with unique keys; visible normalized sibling-name checks; exactly two levels and active ancestors                                 | Personal children under defaults are permitted. Test forged default identity, direct API bypass, duplicate siblings and archive/assignment races.                                                                        |
| Currency selection bypass, conflicting choices or silent relabeling                         | Null until explicit choice; serialize first selection under the owner lock and enforce permanent non-null choice/owner in database triggers, including clearing/deletion attempts. Accounts inherit that immutable currency.              | Test concurrent first choices, identical retries, direct writes and null-preference account inserts. Navigation readiness is not a substitute for server enforcement.                                                    |
| Transaction reassignment silently changing money denomination                               | Immutable account currency is the only stored transaction denomination; owner-safe account foreign key and owner-locked service/SQL guards reject cross-currency reassignment. Responses and reports derive currency through the account. | Test direct SQL/API moves, archived history and account-currency report filters; failed moves must leave amount and account unchanged.                                                                                   |
| Duplicate manual transaction or retry overwriting edits                                     | Owner-locked creation stores immutable request UUID and original SHA-256 fingerprint on Transaction; owner-scoped unique index and strict request schemas enforce identity. Replay returns current data without rewriting it.             | Test concurrent equal/conflicting creates, normalization, direct identity mutation and replay after edits. Protection ends at hard deletion: a late retry can recreate the row. No deletion tombstones or soft deletion. |
| Unbalanced transfer, independent leg mutation or retry duplication                          | Aggregate plus exactly two matching postings in one DB transaction; commit-time guards; dedicated endpoints; owner-scoped request identity/fingerprint retained after deletion                                                            | Test partial failures, key reuse, deleted-resource replay, concurrent archive/edit and summary exclusion. Never rely on the UI to balance entries.                                                                       |
| Stale pre-release client sending obsolete finance fields                                    | Deploy matching API/mobile clients and reject unknown write fields through strict Zod schemas. Transaction currency is read from the account; requests cannot choose it.                                                                  | Verify currency-bearing create/patch rejection and derived response validation. Breaking changes after public release require versioning.                                                                                |
| Later statement posted to an unintended account or duplicated transfer                      | Bind batch/account/owner server-side; revalidate on confirmation; invalidate review on account changes; preserve row/page provenance and request identity                                                                                 | Test foreign/archived accounts, mismatch, changed account, duplicate upload/confirmation and both statements covering one transfer. Extraction never authorizes posting.                                                 |
| Later hostile PDF/CSV upload or external extraction leakage                                 | Define type/size/page/row/time limits, protected storage/access and retention before enablement; treat extracted text/model output as untrusted drafts                                                                                    | Supported PDF layouts/OCR/provider choices remain later work. No files, notes or financial payloads in routine logs/analytics; synthetic fixtures only.                                                                  |
| Future AI or tool-driven unauthorized write                                                 | Keep AI/MCP out of MVP. Later integrations must use least privilege and create a reviewable draft requiring explicit user confirmation before persistence                                                                                 | Prompt injection and model error are accepted risks only while no AI/tool write path exists. Revisit this model before enabling such a feature.                                                                          |

## Security requirements carried into implementation

- Never commit credentials, access tokens, database dumps, real CSV statements,
  screenshots containing financial data, or production logs.
- Use only synthetic records in seeds, fixtures, demos, and automated tests.
- Treat all client input, imported CSV/PDF content, and future tool output as untrusted.
- Add tests for authentication failures, authorization boundaries, invalid input,
  CSV edge cases, token revocation, and error redaction as the relevant features
  are implemented.
- Review this document whenever a trust boundary changes, especially before adding
  file/image uploads, bank access, multi-user sharing, AI providers, MCP tools,
  or a production environment.
- Backend proof verification and server-checked opaque sessions (Issue #7,
  simplified on 2026-11-25: no rotation, linking or cleanup job; 30-day
  inactivity expiry added in #151). Tests use
  synthetic identities and local provider keys. Native Google setup, secure mobile
  storage/restoration and device behavior remain Issues #11/#21/#22. Future finance
  routes must still prove owner scoping per endpoint; authentication alone is not
  authorization for a client-supplied resource ID.
- Rate limiting is process-local and per client IP: 60 requests a minute
  globally, and 10 a minute on each Google sign-in route, which replaces the
  global limit there (#156). Since #161 the sign-in routes have no other limit
  (there is no per-account limiter). Deploying multiple API workers requires a
  shared limiter (accepted risk while there is one instance).
- Proxy trust defaults off (`TRUST_PROXY` empty), so `X-Forwarded-For` is
  ignored. Behind a reverse proxy, set `TRUST_PROXY` to the proxy's own address
  range so each client gets its own bucket (#156). Only address-based trust is
  accepted: `true` and hop counts are refused, because they would let a client
  choose the IP the limiter sees. Trust the narrowest range observed for the
  host's proxy.
- CORS: the API serves native clients, which send no `Origin`, so an empty
  `CORS_ORIGINS` is allowed in production and denies every browser origin. CORS
  is not an authentication control; bearer sessions protect the data.
