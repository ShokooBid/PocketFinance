// Inactivity rule for device sessions, kept free of persistence so it can be
// tested at its boundaries without a database.

// lastUsedAt only needs day-level accuracy for the idle rule, so it is
// touched (set to now) at most once per hour instead of on every request.
export const SESSION_TOUCH_MS = 3_600_000;

// "touch" updates lastUsedAt only; the token itself never changes.
export type SessionActivity = "expired" | "touch" | "fresh";

// The latest lastUsedAt that counts as expired at `now`.
export const idleCutoff = (now: Date, idleMs: number) =>
  new Date(now.getTime() - idleMs);

export function sessionActivity(
  lastUsedAt: Date,
  now: Date,
  idleMs: number
): SessionActivity {
  if (lastUsedAt <= idleCutoff(now, idleMs)) return "expired";
  return now.getTime() - lastUsedAt.getTime() > SESSION_TOUCH_MS
    ? "touch"
    : "fresh";
}
