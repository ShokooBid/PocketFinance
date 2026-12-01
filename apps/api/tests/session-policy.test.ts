import { describe, expect, it } from "vitest";
import {
  idleCutoff,
  SESSION_TOUCH_MS,
  sessionActivity
} from "../src/auth/session-policy.js";

const day = 86_400_000;
const idle = 30 * day;
const now = new Date("2026-12-01T12:00:00.000Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("session inactivity rule", () => {
  it("expires a session once it has gone the full idle window without use", () => {
    expect(sessionActivity(ago(idle), now, idle)).toBe("expired");
    expect(sessionActivity(ago(idle + 1000), now, idle)).toBe("expired");
    expect(sessionActivity(ago(400 * day), now, idle)).toBe("expired");
  });

  it("keeps a session just inside the idle window and asks for a touch", () => {
    expect(sessionActivity(ago(idle - 1), now, idle)).toBe("touch");
    expect(sessionActivity(ago(29 * day), now, idle)).toBe("touch");
  });

  it("touches lastUsedAt only after an hour, so most requests skip the write", () => {
    expect(sessionActivity(now, now, idle)).toBe("fresh");
    expect(sessionActivity(ago(30 * 60_000), now, idle)).toBe("fresh");
    expect(sessionActivity(ago(SESSION_TOUCH_MS), now, idle)).toBe("fresh");
    expect(sessionActivity(ago(SESSION_TOUCH_MS + 1), now, idle)).toBe("touch");
  });

  it("honours a configured idle window", () => {
    expect(sessionActivity(ago(2 * day), now, day)).toBe("expired");
    expect(sessionActivity(ago(2 * day), now, 3 * day)).toBe("touch");
  });

  it("computes the cleanup cutoff as the same boundary used to expire", () => {
    const cutoff = idleCutoff(now, idle);
    expect(cutoff.toISOString()).toBe("2026-11-01T12:00:00.000Z");
    expect(sessionActivity(cutoff, now, idle)).toBe("expired");
  });
});
