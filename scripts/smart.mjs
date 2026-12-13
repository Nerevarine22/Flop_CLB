import { setTimeout as wait } from "node:timers/promises";
import { epoch, limits, request } from "./providers.mjs";
import { openStore } from "./storage.mjs";

import {
  smartQuery,
  saveSmart,
  scoreInterval,
  smartCount,
  smartAllowance,
  smartPerCycle,
} from "./refresh.mjs";

const db = openStore();
const save = db.prepare(saveSmart);
const lock = db
  .prepare(
    `INSERT INTO leases VALUES ('smart',?)
  ON CONFLICT(name) DO UPDATE SET until=excluded.until WHERE until<?`,
  )
  .run(epoch() + 300, epoch());

async function run() {
  const first = process.argv.includes("--initial");
  const [sql, ...params] = smartQuery(epoch(), first ? 3500 : smartPerCycle);
  const queue = db.prepare(sql).all(...params);
  if (!queue.length) return console.log("Smart Followers up to date");
  const quota = await limits();
  const interval = scoreInterval(quota);
  const max = first ? quota.remaining - 40 : smartAllowance(quota, epoch());
  if (max <= 0) throw new Error("TwitterScore quota reserve reached");
  let checked = 0,
    unavailable = 0,
    repeated = 0;
  for (const author of queue.slice(0, max)) {
    if (author.smartChecked !== null) repeated++;
    const started = Date.now();
    const n = await smartCount(author.id, request);
    save.run(n, epoch(), author.id);
    if (n === null) unavailable++;
    if (++checked % 100 === 0) console.log({ checked, unavailable });
    await wait(Math.max(0, started + interval - Date.now()));
  }
  console.log({ checked, repeated, unavailable });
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
