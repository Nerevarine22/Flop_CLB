const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const epoch = () => Math.floor(Date.now() / 1000);
export const start = Date.parse("2026-08-18T00:00:00Z") / 1000;
export const day = 86400;
export const dayOf = (t) => new Date(t * 1000).toISOString().slice(0, 10);

const api = {
  x: ["https://api.twitterapi.io", "TWITTERAPI_IO_KEY"],
  score: ["https://twitterscore.io/api/v1", "TWITTERSCORE_API_KEY"],
};

export async function request(service, path, params = {}, keys = process.env, attempts = 4) {
  const [base, env] = api[service];
  const key = keys[env]?.trim();
  if (!key) throw new Error("Missing " + env);
  const url = new URL(base + path);
  if (url.origin !== new URL(base).origin) throw new Error("Unexpected host");
  url.search = new URLSearchParams(params).toString();
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(url, {
      headers: { "X-API-Key": key, Accept: "application/json", "User-Agent": "FLOP-Leaderboard/1.0" },
      // Workers accepts manual redirects across compatibility dates. Reject 3xx
      // below without forwarding the API key to a redirect destination.
      redirect: "manual",
      signal: AbortSignal.timeout(30000),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    const code = body?.error?.code;
    if (service === "score" && code === "account_not_found") return null;
    if (res?.ok && body && body.success !== false && body.status !== "error" && !body.error) return body;
    const retryable = !res || res.status >= 500 || res.status === 429;
    if (i + 1 === attempts || !retryable || code === "quota_exceeded") {
      const known = [
        "quota_exceeded",
        "api_key_invalid",
        "api_access_deactivated",
        "rate_limited",
      ].includes(code);
      throw new Error(service + " " + (res?.status ?? "network error") + (known ? " " + code : ""));
    }
    const delay = Number(res?.headers.get("retry-after")) || (res?.status === 429 ? 6 : 2 ** i);
    await wait(Math.min(65, delay) * 1000);
  }
}

export function search(query, from, until, cursor = "", load = request) {
  return load("x", "/twitter/tweet/advanced_search", {
    query: query + " -filter:replies -filter:nativeretweets since_time:" + from + " until_time:" + until,
    queryType: "Latest",
    cursor,
  });
}

// X since_id excludes its boundary, while max_id includes it.
export function beforeId(seconds) {
  return (((BigInt(seconds) * 1000n - 1288834974657n) << 22n) - 1n).toString();
}

export function searchById(query, since, until, cursor) {
  return request("x", "/twitter/tweet/advanced_search", {
    query:
      query +
      " -filter:replies -filter:nativeretweets since_id:" +
      beforeId(since) +
      " max_id:" +
      beforeId(until),
    queryType: "Latest",
    cursor,
  });
}

export async function credits(load = request) {
  const account = await load("x", "/oapi/my/info");
  const remaining = Number(account.recharge_credits);
  if (!Number.isFinite(remaining)) throw new Error("Missing credit balance");
  return remaining;
}

export async function limits(load = request) {
  const { rates } = await load("score", "/limits");
  const [monthly, rate] = rates;
  if (monthly.period !== "month" || !Number.isSafeInteger(monthly.remaining) || !rate.total)
    throw new Error("Invalid quota response");
  const stamp = monthly.reset_time_at;
  const resetAt =
    typeof stamp === "string"
      ? Math.floor(Date.parse(/Z$|[+-]\d\d:\d\d$/.test(stamp) ? stamp : stamp + "Z") / 1000)
      : null;
  return { remaining: monthly.remaining, resetAt, requests: rate.total, period: rate.period };
}
