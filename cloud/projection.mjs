import { activityPublishSQL, activitySchemaSQL } from "./activity.mjs";
import { creatorScore } from "../lib/score.mjs";

// Only publish the counters and profile fields used by the app.
// Keep the SQL for the cloud projection and the SQLite verification in sync.
export const totalsSQL = `
  SELECT a.id, a.handle, a.name, a.avatarUrl, a.followers, a.smartFollowers, a.smartChecked, count(*) posts,
    CASE WHEN count(views) = count(*) THEN sum(views) END views,
    CASE WHEN count(likes) = count(*) THEN sum(likes) END likes,
    CASE WHEN count(reposts) = count(*) THEN sum(reposts) END reposts,
    CASE WHEN count(quotes) = count(*) THEN sum(quotes) END quotes,
    json_group_array(json_array(p.published/86400,p.views)) reach,
    json_group_array(json_array(p.published,p.views,p.likes,p.reposts,p.quotes))
      FILTER (WHERE p.published >= (SELECT max(until) FROM batches WHERE finished IS NOT NULL)-30*86400) recent
  FROM authors a JOIN ranked_posts p ON a.id=p.authorId
  GROUP BY a.id`;

export const schemaSQL = `
  ${activitySchemaSQL}
  CREATE TABLE IF NOT EXISTS board_snapshot (part INTEGER PRIMARY KEY, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS board_state (id INTEGER PRIMARY KEY CHECK(id=1), through INTEGER);
`;

// Store ~200 authors per row, well below D1's 2 MB per-row limit.
// D1 batch() replaces all parts and the watermark in the same transaction.
export const publishSQL = [
  "DELETE FROM board_snapshot",
  `INSERT INTO board_snapshot(part,payload)
   SELECT part, json_group_array(json_object(
    'id',id,'handle',handle,'name',name,'avatarUrl',avatarUrl,
    'followers',followers,'smartFollowers',smartFollowers,'smartChecked',smartChecked,
    'posts',posts,'views',views,'likes',likes,'reposts',reposts,'quotes',quotes,
    'reach',json(reach),'recent',json(recent)))
   FROM (SELECT (row_number() OVER (ORDER BY id)-1)/200 AS part, * FROM (${totalsSQL}))
   GROUP BY part`,
  "INSERT OR REPLACE INTO board_state SELECT 1,max(until) FROM batches WHERE finished IS NOT NULL",
  ...activityPublishSQL,
];

// Leave room for a complete X smart tag at the 500-character preview boundary.
export const postsSQL = `SELECT id, published, kind, substr(body,1,564) body, views, likes, reposts, quotes
  FROM ranked_posts WHERE authorId=? ORDER BY published DESC`;

export const historySQL = `SELECT day,rank,score FROM creator_history
  WHERE creator=? ORDER BY day DESC LIMIT 90`;

// Today's point is always the live board. At UTC rollover, preserve the last
// published board before replacing it, in the same transaction as publication.
export const queueHistorySQL = `
  INSERT OR IGNORE INTO history_queue(day,part,payload)
  SELECT (s.through-1)/86400, p.part, p.payload
  FROM batches b JOIN board_state s ON s.id=1 CROSS JOIN board_snapshot p
  WHERE b.id=? AND (s.through-1)/86400 < (b.until-1)/86400`;

// Keep the scanner's CPU budget independent of leaderboard size. Each idle
// tick scores one published part (<=200 creators), then D1 sorts the full day.
export async function archiveStep(db) {
  const chunk = await db.prepare(`
    SELECT day,part,payload,
      (SELECT count(*) FROM history_queue b WHERE b.day=q.day AND b.scored=0) AS remaining
    FROM history_queue q WHERE scored=0 ORDER BY day,part LIMIT 1`).first();
  if (!chunk) return;
  const scores = JSON.parse(chunk.payload).map((c) => [
    c.id, creatorScore(c), c.views,
    // The en-US collation used by rankCreators puts '_' before digits and letters.
    c.handle.toLowerCase().replaceAll("_", "!"),
  ]);
  const statements = [
    db.prepare("UPDATE history_queue SET payload=?,scored=1 WHERE day=? AND part=? AND scored=0")
      .bind(JSON.stringify(scores), chunk.day, chunk.part),
  ];
  if (chunk.remaining === 1) {
    statements.push(
      db.prepare(`
        INSERT OR IGNORE INTO creator_history(creator,day,rank,score)
        SELECT j.value->>0, q.day, row_number() OVER (
          ORDER BY j.value->>1 DESC, j.value->>2 DESC, j.value->>3, q.part, j.key
        ), j.value->>1
        FROM history_queue q, json_each(q.payload) j
        WHERE q.day=? AND j.value->>1 IS NOT NULL`).bind(chunk.day),
      db.prepare("DELETE FROM history_queue WHERE day=?").bind(chunk.day),
    );
  }
  await db.batch(statements);
}
