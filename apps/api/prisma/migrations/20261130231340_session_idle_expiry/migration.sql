-- Inactivity expiry for device sessions (#151). The API rejects and deletes a
-- session once lastUsedAt is SESSION_IDLE_DAYS old, and touches it (sets it to
-- now) at most hourly. Existing sessions start their idle window at deploy
-- time. No new index: cleanup filters by userId, which Session_userId_idx
-- already covers.
ALTER TABLE "Session" ADD COLUMN "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
