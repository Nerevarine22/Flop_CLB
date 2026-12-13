import { day } from "./providers.mjs";
import { profileImage } from "./filter.mjs";

export function metricsQuery(now) {
  return [
    `SELECT id,authorId FROM ranked_posts
    WHERE published<=? AND max(observed, coalesce(refreshed,0))<=CASE
      WHEN published>? THEN ?
      WHEN published>? THEN ?
      ELSE ? END
    ORDER BY max(observed, coalesce(refreshed,0)), published DESC LIMIT 20`,
    now - day / 2,
    now - 2 * day,
    now - day,
    now - 7 * day,
    now - 3 * day,
    now - 30 * day,
  ];
}

export async function metricUpdates(targets, now, load) {
  const data = await load("x", "/twitter/tweets", { tweet_ids: targets.map((t) => t.id).join(",") });
  if (!Array.isArray(data.tweets)) throw new Error("Malformed metrics");
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  const byId = new Map(data.tweets.map((t) => [t.id, t]));
  const cost = Math.max(1, data.tweets.length) * 15;
  const statements = [];
  for (const { id, authorId } of targets) {
    statements.push(["UPDATE posts SET refreshed=? WHERE id=?", now, id]);
    const t = byId.get(id);
    if (!t || t.author?.id !== authorId) continue;
    statements.push(
      [
        `UPDATE posts SET views=coalesce(?,views), likes=coalesce(?,likes),
       reposts=coalesce(?,reposts), quotes=coalesce(?,quotes), replies=coalesce(?,replies),
       observed=? WHERE id=?`,
        count(t.viewCount),
        count(t.likeCount),
        count(t.retweetCount),
        count(t.quoteCount),
        count(t.replyCount),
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
  return { statements, cost };
}

export const smartQuery = `SELECT a.id, a.smartChecked FROM authors a JOIN ranked_posts p ON a.id=p.authorId
  WHERE a.smartChecked IS NULL OR a.smartChecked<=?
  GROUP BY a.id ORDER BY a.smartChecked IS NULL DESC, a.smartChecked, sum(p.views) DESC LIMIT ?`;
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
