import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloud/worker.mjs";
import { warmSite } from "../cloud/sync.mjs";

test("only uncached profile reads use the Worker limiter, before accessing D1", async (t) => {
  const previous = globalThis.caches;
  t.after(() => {
    if (previous) globalThis.caches = previous;
    else delete globalThis.caches;
  });
  let hit = false;
  globalThis.caches = {
    default: { match: () => (hit ? new Response("cached") : undefined), put() {} },
  };
  const keys = [];
  const env = {
    PROFILE_LIMITER: {
      limit: ({ key }) => {
        keys.push(key);
        return { success: false };
      },
    },
    DB: { prepare: () => ({ first: () => ({ payload: "{}" }) }) },
  };
  const read = (path) =>
    worker.fetch(
      new Request("https://example.com/v1/" + path, {
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      }),
      env,
      { waitUntil() {} },
    );
  for (const path of ["creators/123/posts", "creators/789/history"]) {
    const res = await read(path);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Retry-After"), "60");
  }
  assert.equal((await read("creators/abc/posts")).status, 404);
  assert.equal((await read("activity")).status, 200);
  hit = true;
  assert.equal(await (await read("creators/123/posts")).text(), "cached");
  assert.deepEqual(keys, ["192.0.2.1", "192.0.2.1"]);
});

test("the optional post-scan warm-up only reads fixed public site paths", async () => {
  const calls = [];
  const get = async (url, options) => {
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, "error");
    calls.push(url.href);
    return new Response("ok");
  };
  await warmSite("https://example.com/foo?ignored=1", get);
  await assert.rejects(warmSite("http://example.com", get));
  assert.deepEqual(
    calls,
    ["/api/board", "/", "/activity", "/api/version"].map((s) => "https://example.com" + s),
  );
});
