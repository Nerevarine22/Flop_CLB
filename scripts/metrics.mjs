import { day, epoch, request } from "./providers.mjs";
import { transaction } from "./storage.mjs";
import { profileImage } from "./filter.mjs";

export function dueMetrics(db, now) {
  // Prioritize young posts while retaining a rotation for older publications.
  return db
    .prepare(
      `
    SELECT id,authorId FROM ranked_posts
    WHERE published<=? AND max(observed, coalesce(refreshed,0))<=CASE
      WHEN published>? THEN ?
      WHEN published>? THEN ?
      ELSE ? END
    ORDER BY max(observed, coalesce(refreshed,0)), published DESC LIMIT 20
  `,
    )
    .all(now - day / 2, now - 2 * day, now - day, now - 7 * day, now - 3 * day, now - 30 * day);
}

export async function refreshMetrics(db, load = request) {
  const now = epoch();
  const targets = dueMetrics(db, now);
  if (!targets.length) return 0;
  const data = await load("x", "/twitter/tweets", { tweet_ids: targets.map((t) => t.id).join(",") });
  if (!Array.isArray(data.tweets)) throw new Error("Malformed metrics");
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  const byId = new Map(data.tweets.map((t) => [t.id, t]));
  const check = db.prepare("UPDATE posts SET refreshed=? WHERE id=?");
  const update = db.prepare(`
    UPDATE posts SET views=coalesce(?,views), likes=coalesce(?,likes),
    reposts=coalesce(?,reposts), quotes=coalesce(?,quotes), replies=coalesce(?,replies),
    observed=? WHERE id=?
  `);
  const author = db.prepare(
    "UPDATE authors SET followers=coalesce(?,followers),avatarUrl=coalesce(?,avatarUrl),observed=? WHERE id=?",
  );
  const cost = Math.max(1, data.tweets.length) * 15;
  transaction(db, () => {
    for (const { id, authorId } of targets) {
      check.run(now, id);
      const t = byId.get(id);
      if (!t || t.author?.id !== authorId) continue;
      update.run(
        count(t.viewCount),
        count(t.likeCount),
        count(t.retweetCount),
        count(t.quoteCount),
        count(t.replyCount),
        now,
        id,
      );
      author.run(count(t.author.followers), profileImage(t.author.profilePicture), now, authorId);
    }
    db.prepare("INSERT INTO usage VALUES (?,?,?)").run(now, "metrics", cost);
  });
  return cost;
}
