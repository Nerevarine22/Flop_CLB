import { setTimeout as wait } from "node:timers/promises";
import { epoch, day, limits, request } from "./providers.mjs";
import { openStore } from "./storage.mjs";

const db = openStore();
const next = db.prepare(`
  SELECT a.id, a.smartChecked FROM authors a JOIN ranked_posts p ON a.id=p.authorId
  WHERE a.smartChecked IS NULL OR a.smartChecked<=?
  GROUP BY a.id ORDER BY a.smartChecked IS NULL DESC, a.smartChecked, sum(p.views) DESC LIMIT 1
`);
const save = db.prepare(
  "UPDATE authors SET smartFollowers=coalesce(?,smartFollowers),smartChecked=? WHERE id=?",
);
const due = () => next.get(epoch() - 7 * day);
const lock = db
  .prepare(
    `INSERT INTO leases VALUES ('smart',?)
  ON CONFLICT(name) DO UPDATE SET until=excluded.until WHERE until<?`,
  )
  .run(epoch() + 300, epoch());

async function run() {
  if (!due()) return console.log("Smart Followers up to date");
  const { remaining, requests, period } = await limits();
  const millis = { minute: 60000, second: 1000, hour: 3600000, day: 86400000 }[period];
  if (!millis) throw new Error("Unsupported rate period");
  const interval = Math.ceil(millis / requests) + 30;
  const max = Math.min(remaining - 40, process.argv.includes("--initial") ? 3500 : 40);
  if (max <= 0) throw new Error("TwitterScore quota reserve reached");
  let checked = 0,
    unavailable = 0,
    repeated = 0;
  while (checked < max) {
    const author = due();
    if (!author) break;
    if (author.smartChecked !== null && ++repeated > 4) break;
    const started = Date.now();
    const body = await request("score", "/get_followers_score_sum", { twitter_id: author.id });
    const n = body?.smart_followers_count;
    if (
      body !== null &&
      (body.success !== true || body.twitter_id !== author.id || !Number.isSafeInteger(n) || n < 0)
    )
      throw new Error("Unverified TwitterScore response");
    save.run(n ?? null, epoch(), author.id);
    if (!body) unavailable++;
    if (++checked % 100 === 0) console.log({ checked, unavailable });
    await wait(Math.max(0, started + interval - Date.now()));
  }
  console.log({ checked, unavailable });
}

if (lock.changes) {
  const timer = setInterval(
    () => db.prepare("UPDATE leases SET until=? WHERE name='smart'").run(epoch() + 300),
    60000,
  );
  try {
    await run();
  } finally {
    clearInterval(timer);
    db.exec("DELETE FROM leases WHERE name='smart'");
  }
} else console.log("TwitterScore scan already running");
db.close();
