CREATE TABLE IF NOT EXISTS collector (
  id INTEGER PRIMARY KEY CHECK(id=1),
  wake INTEGER NOT NULL DEFAULT 0,
  batch INTEGER,
  phase TEXT NOT NULL DEFAULT 'idle',
  spent INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0,
  issue TEXT
);
INSERT OR IGNORE INTO collector(id) VALUES(1);

CREATE TABLE IF NOT EXISTS creator_history (
  creator TEXT NOT NULL,
  day INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  score REAL NOT NULL,
  PRIMARY KEY (creator, day)
) WITHOUT ROWID;

-- Each cycle selects candidates once. Subsequent cron invocations only read
-- the remaining IDs from this row, even if the Worker is restarted.
CREATE TABLE IF NOT EXISTS refresh_runs (
  batch INTEGER PRIMARY KEY REFERENCES batches(id),
  pending TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  matched INTEGER NOT NULL DEFAULT 0,
  smartPending TEXT,
  smartDelay INTEGER,
  smartRepeats INTEGER NOT NULL DEFAULT 0,
  issue TEXT
);
