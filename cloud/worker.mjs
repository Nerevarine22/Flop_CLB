import { historySQL, postsSQL } from "./projection.mjs";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=60, s-maxage=120",
  "X-Content-Type-Options": "nosniff",
};

async function publicData(request, env, ctx) {
  const url = new URL(request.url);
  const creator = /^\/v1\/creators\/([1-9]\d{0,19})\/(posts|history)$/.exec(url.pathname);
  const activity = url.pathname === "/v1/activity";
  if (request.method !== "GET" || url.search || (url.pathname !== "/v1/board" && !creator && !activity))
    return new Response("Not found", { status: 404 });
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  // Limit only uncached profile reads. Do not let a burst of requests for
  // different IDs exhaust D1 or interfere with publishing the main board.
  if (creator && env.PROFILE_LIMITER) {
    const key = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.PROFILE_LIMITER.limit({ key });
    if (!success) {
      return new Response("Too many requests", {
        status: 429,
        headers: { "Retry-After": "60", "Cache-Control": "no-store" },
      });
    }
  }
  const db = env.DB;
  let response;
  if (activity) {
    const snapshot = await db.prepare("SELECT payload FROM activity_snapshot WHERE id=1").first();
    if (!snapshot) throw new Error("No activity snapshot");
    response = new Response(snapshot.payload, { headers });
  } else if (creator) {
    const history = creator[2] === "history";
    const { results } = await db.prepare(history ? historySQL : postsSQL).bind(creator[1]).all();
    if (!history && !results.length) return new Response("Not found", { status: 404 });
    if (history) results.reverse();
    response = Response.json(results, { headers });
  } else {
    const { results } = await db
      .prepare(
        `
      SELECT part, payload, through FROM board_snapshot CROSS JOIN board_state
      WHERE board_state.id=1 ORDER BY part`,
      )
      .all();
    if (!results.length) throw new Error("No published snapshot");
    const chunks = results.map((r) => r.payload.slice(1, -1));
    const body =
      '{"through":' + JSON.stringify(results[0].through) + ',"rows":[' + chunks.join(",") + "]}";
    response = new Response(body, { headers });
  }
  ctx.waitUntil(cache.put(request, response.clone()));
  return response;
}

const worker = {
  async fetch(request, env, ctx) {
    try {
      return await publicData(request, env, ctx);
    } catch {
      return new Response("Leaderboard unavailable", { status: 503 });
    }
  },
};
export default worker;
