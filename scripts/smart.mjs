import { setTimeout as wait } from "node:timers/promises";
import { epoch, day, limits, request } from "./providers.mjs";
import { openStore } from "./storage.mjs";

import { smartQuery, saveSmart, scoreInterval, smartCount } from "./refresh.mjs";

const db = openStore();
const next = db.prepare(smartQuery);
const save = db.prepare(saveSmart);
const due = () => next.get(epoch() - 7 * day, 1);
const lock = db
  .prepare(
    `INSERT INTO leases VALUES ('smart',?)
  ON CONFLICT(name) DO UPDATE SET until=excluded.until WHERE until<?`,
  )
  .run(epoch() + 300, epoch());

async function run() {
  if (!due()) return console.log("Smart Followers up to date");
  const { remaining, requests, period } = await limits();
  const interval = scoreInterval({ requests, period });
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
    const n = await smartCount(author.id, request);
    save.run(n, epoch(), author.id);
    if (n === null) unavailable++;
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
