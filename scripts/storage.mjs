import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { day, start } from "./providers.mjs";

export function openStore(file = "data/flop.sqlite") {
  if (file !== ":memory:") mkdirSync("data", { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS authors (
      id TEXT PRIMARY KEY, handle TEXT NOT NULL, name TEXT, followers INTEGER,
      observed INTEGER NOT NULL, smartFollowers INTEGER, smartChecked INTEGER
    );
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, authorId TEXT NOT NULL REFERENCES authors(id),
      published INTEGER NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL,
      quoteOf TEXT, reason TEXT NOT NULL, views INTEGER, likes INTEGER, reposts INTEGER,
      quotes INTEGER, replies INTEGER, observed INTEGER NOT NULL, refreshed INTEGER
    );
    CREATE INDEX IF NOT EXISTS byAuthor ON posts(authorId);
    CREATE TABLE IF NOT EXISTS excluded_authors (
      id TEXT PRIMARY KEY, reason TEXT NOT NULL
    );
    INSERT OR IGNORE INTO excluded_authors VALUES
      ('983993370048630785','FLOP founder'),
      ('2062193216074715136','Official FLOP account');
    CREATE VIEW IF NOT EXISTS ranked_posts AS
      SELECT * FROM posts WHERE reason!='excluded'
        AND authorId NOT IN (SELECT id FROM excluded_authors);
    CREATE TABLE IF NOT EXISTS official (
      id TEXT PRIMARY KEY, published INTEGER NOT NULL, quotes INTEGER, body TEXT
    );
    CREATE TABLE IF NOT EXISTS batches (
      id INTEGER PRIMARY KEY, since INTEGER NOT NULL, until INTEGER NOT NULL,
      created INTEGER NOT NULL, finished INTEGER
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY, batch INTEGER NOT NULL REFERENCES batches(id),
      type TEXT NOT NULL, since INTEGER NOT NULL, until INTEGER NOT NULL, target TEXT NOT NULL DEFAULT '',
      cursor TEXT NOT NULL DEFAULT '', pages INTEGER DEFAULT 0, received INTEGER DEFAULT 0,
      accepted INTEGER DEFAULT 0, done INTEGER DEFAULT 0, issue TEXT,
      UNIQUE(batch,type,since,until,target)
    );
    CREATE TABLE IF NOT EXISTS cursors(job INTEGER, token TEXT, PRIMARY KEY(job,token));
    CREATE TABLE IF NOT EXISTS usage (at INTEGER, kind TEXT, units INTEGER);
    CREATE TABLE IF NOT EXISTS leases (name TEXT PRIMARY KEY, until INTEGER);
  `);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('authors') WHERE name='avatarUrl'").get()) {
    db.exec("ALTER TABLE authors ADD COLUMN avatarUrl TEXT");
  }
  return db;
}

export function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function batchFor(db, now) {
  const last = db.prepare("SELECT * FROM batches ORDER BY id DESC LIMIT 1").get();
  if (last && !last.finished) return last;
  if (last && now - last.until < 300) return null;
  const from = last ? Math.max(start, last.until - 1800) : start;
  return transaction(db, () => {
    const batch = db
      .prepare("INSERT INTO batches(since,until,created) VALUES (?,?,?) RETURNING *")
      .get(from, now, now);
    const add = db.prepare("INSERT INTO jobs(batch,type,since,until) VALUES (?,?,?,?)");
    for (const [type, days] of [
      ["official", 14],
      ["original", 1],
      ["article", 30],
    ]) {
      for (let t = from; t < now;) {
        const end = Math.min(now, (Math.floor(t / day) + days) * day);
        add.run(batch.id, type, t, end);
        t = end;
      }
    }
    return batch;
  });
}
