import { day } from "./providers.mjs";
import { profileImage } from "./filter.mjs";

export const scanInterval = 4 * 3600;
export const metricsPerCycle = 200;
export const metricsPerRequest = 20;
export const smartPerCycle = 40;

// A near-due record can be picked up even if the preceding cycle finished a few
// minutes late. Keep a share of each page for the archive when new posts spike.
export function metricsQuery(now, limit = metricsPerRequest) {
  return [
    `WITH ages AS (
        SELECT id,authorId,published,refreshed,
          max(observed,coalesce(refreshed,0)) AS lastCheck,
          CASE WHEN published > ? THEN 0 WHEN published > ? THEN 1
               WHEN published > ? THEN 2 WHEN published > ? THEN 3 ELSE 4 END AS tier
        FROM ranked_posts
      ), due AS (
        SELECT *,row_number() OVER(PARTITION BY tier ORDER BY lastCheck,published DESC,id) AS position
        FROM ages
        WHERE lastCheck <= ? - CASE tier
          WHEN 0 THEN CASE WHEN refreshed IS NULL THEN 3600 ELSE 14400 END
          WHEN 1 THEN 43200
          WHEN 2 THEN 86400
          WHEN 3 THEN 86400 * CASE WHEN refreshed IS NULL THEN 1+cast(substr(id,-6) AS INTEGER)%7 ELSE 7 END
          ELSE 86400 * CASE WHEN refreshed IS NULL THEN 1+cast(substr(id,-6) AS INTEGER)%21 ELSE 21 END
        END
      )
      SELECT id,authorId FROM due
      ORDER BY (position-1)/(CASE tier WHEN 0 THEN 6 WHEN 1 THEN 4 WHEN 2 THEN 5 WHEN 3 THEN 2 ELSE 3 END),
        tier,position LIMIT ?`,
    now - day,
    now - 3 * day,
    now - 7 * day,
    now - 30 * day,
    now + 15 * 60,
    Math.max(0, Math.min(metricsPerCycle, limit)),
  ];
}

export async function metricUpdates(targets, now, load) {
  const data = await load("x", "/twitter/tweets", { tweet_ids: targets.map((t) => t.id).join(",") });
  if (!Array.isArray(data.tweets)) throw new Error("Malformed metrics");
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  const byId = new Map(data.tweets.map((t) => [t.id, t]));
  const cost = Math.max(1, data.tweets.length) * 15;
  const statements = [];
  let matched = 0;
  for (const { id, authorId } of targets) {
    const t = byId.get(id);
    if (!t || t.author?.id !== authorId) {
      statements.push(["UPDATE posts SET refreshed=? WHERE id=?", now, id]);
      continue;
    }
    matched++;
    statements.push(
      [
        `UPDATE posts SET views=coalesce(?,views), likes=coalesce(?,likes),
       reposts=coalesce(?,reposts), quotes=coalesce(?,quotes), replies=coalesce(?,replies),
       observed=?,refreshed=? WHERE id=?`,
        count(t.viewCount),
        count(t.likeCount),
        count(t.retweetCount),
        count(t.quoteCount),
        count(t.replyCount),
        now,
        now,
        id,
      ],
      [
        "UPDATE authors SET followers=coalesce(?,followers),avatarUrl=coalesce(?,avatarUrl),observed=? WHERE id=?",
        count(t.author.followers),
        profileImage(t.author.profilePicture),
        now,
        authorId,
      ],
    );
  }
  statements.push(["INSERT INTO usage VALUES (?,?,?)", now, "metrics", cost]);
  return { statements, cost, matched };
}

// Alternate groups of four new and returning authors. Fill idle slots from either group.
export function smartQuery(now, limit) {
  return [
    `WITH creators AS (
    SELECT a.id,a.smartChecked,sum(p.views) reach,
      CASE WHEN max(p.published)>=? OR a.smartFollowers IS NULL THEN 604800 ELSE 1209600 END cadence
    FROM authors a JOIN ranked_posts p ON a.id=p.authorId
    GROUP BY a.id
  ), due AS (
    SELECT *,row_number() OVER(
      PARTITION BY smartChecked IS NULL ORDER BY smartChecked+cadence,reach DESC,id
    ) AS position
    FROM creators WHERE smartChecked IS NULL OR smartChecked+cadence<=?
  )
  SELECT id,smartChecked FROM due
  ORDER BY (position-1)/4,smartChecked IS NULL DESC,position LIMIT ?`,
    now - 7 * day,
    now,
    limit,
  ];
}

// The quota check itself is metered. Allow for one per remaining cycle.
export function smartAllowance(quota, now) {
  const remaining = Math.max(0, quota.remaining - 40);
  const slots = quota.resetAt > now ? Math.ceil((quota.resetAt - now) / scanInterval) : 1;
  const share = Math.floor((remaining - (slots - 1)) / slots);
  return Math.max(0, Math.min(smartPerCycle, share));
}
export const saveSmart =
  "UPDATE authors SET smartFollowers=coalesce(?,smartFollowers),smartChecked=? WHERE id=?";
export function scoreInterval({ requests, period }) {
  const millis = { minute: 60000, second: 1000, hour: 3600000, day: 86400000 }[period];
  if (!millis || !(requests > 0)) throw new Error("Unsupported rate period");
  return Math.ceil(millis / requests) + 30;
}
export async function smartCount(id, load) {
  const body = await load("score", "/get_followers_score_sum", { twitter_id: id });
  if (body === null) return null;
  const n = body.smart_followers_count;
  if (body.success !== true || body.twitter_id !== id || !Number.isSafeInteger(n) || n < 0)
    throw new Error("Unverified TwitterScore response");
  return n;
}
