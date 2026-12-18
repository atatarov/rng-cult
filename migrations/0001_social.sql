PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar TEXT,
  visible INTEGER NOT NULL DEFAULT 0 CHECK(visible IN (0,1)),
  stats_since INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ritual_stats (
  user_id TEXT NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  ritual_id TEXT NOT NULL, started_at INTEGER NOT NULL, completed_at INTEGER NOT NULL,
  channel INTEGER NOT NULL, rounds INTEGER NOT NULL, hosted INTEGER NOT NULL,
  bless INTEGER NOT NULL, curse INTEGER NOT NULL,
  winner_bless INTEGER NOT NULL, winner_curse INTEGER NOT NULL,
  outcome TEXT CHECK(outcome IN ('success','failure') OR outcome IS NULL),
  PRIMARY KEY(user_id,ritual_id)
);
CREATE INDEX IF NOT EXISTS ritual_recent ON ritual_stats(user_id,completed_at DESC);
CREATE INDEX IF NOT EXISTS profiles_visible ON profiles(visible);
