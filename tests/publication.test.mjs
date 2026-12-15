import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

const through = Date.UTC(2026, 11, 15, 9, 21, 8) / 1000;
const next = through + 4 * 3600;

async function tab(t) {
  const { watchPublication } = await import("../lib/publication.ts?" + t.name);
  const window = new EventTarget();
  const document = new EventTarget();
  Object.assign(globalThis, { document, window });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: next * 1000 - 1000 });
  let version = through;
  const checks = t.mock.method(globalThis, "fetch", async (path) => {
    assert.equal(path, "/api/version");
    return Response.json({ through: version });
  });
  return {
    watchPublication,
    publish() {
      version = next;
    },
    checks: () => checks.mock.callCount(),
    async tick(ms) {
      await setImmediate();
      t.mock.timers.tick(ms);
      await setImmediate();
    },
  };
}

test("waits for the cutoff, polls only the version and replaces data after publication", async (t) => {
  const { watchPublication, publish, tick, checks } = await tab(t);
  const applied = [];
  const load = t.mock.fn(async () => ({ through: next }));
  const stop = watchPublication(through, load, (data) => applied.push(data));
  await tick(999);
  assert.equal(checks(), 0);
  await tick(1);
  assert.equal(checks(), 1);
  publish();
  window.dispatchEvent(new Event("focus"));
  await tick(59_999);
  assert.equal(load.mock.callCount(), 0);
  await tick(1);
  assert.equal(checks(), 2);
  assert.deepEqual(applied, [{ through: next }]);
  stop();
  window.dispatchEvent(new Event("pageshow"));
  await tick(240_000);
  assert.equal(load.mock.callCount(), 1);
});

test("a background tab catches up on return and retries errors and stale snapshots", async (t) => {
  const { watchPublication, publish, tick, checks } = await tab(t);
  const applied = [];
  document.hidden = true;
  let loads = 0;
  const stop = watchPublication(
    through,
    async () => {
      loads++;
      if (loads === 1) throw new Error("Temporary network failure");
      return { through: loads === 2 ? through : next };
    },
    (data) => applied.push(data),
  );
  publish();
  await tick(5 * 60_000);
  assert.equal(checks(), 0);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  await tick(0);
  assert.equal(loads, 1);
  await tick(10_000);
  assert.equal(loads, 2);
  assert.deepEqual(applied, []);
  await tick(20_000);
  assert.deepEqual(applied, [{ through: next }]);
  assert.equal(checks(), 1);
  stop();
});

test("switching dashboards shares a pending check and discards a departed page", async (t) => {
  const { watchPublication, publish, tick, checks } = await tab(t);
  publish();
  await tick(1000);
  const departed = t.mock.fn();
  const active = t.mock.fn();
  const stop = watchPublication(through, async () => ({ through: next }), departed);
  stop();
  const cleanup = watchPublication(through, async () => ({ through: next }), active);
  await tick(0);
  assert.equal(checks(), 1);
  assert.equal(departed.mock.callCount(), 0);
  assert.equal(active.mock.callCount(), 1);
  cleanup();
});
