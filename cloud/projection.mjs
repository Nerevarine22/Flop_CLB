import { activityPublishSQL, activitySchemaSQL } from "./activity.mjs";
import { rankCreators } from "../lib/score.mjs";

// Only publish the counters and profile fields used by the app.
// Keep the SQL for the cloud projection and the SQLite verification in sync.
export const totalsSQL = `
  SELECT a.id, a.handle, a.name, a.avatarUrl, a.followers, a.smartFollowers, a.smartChecked, count(*) posts,
    CASE WHEN count(views) = count(*) THEN sum(views) END views,
    CASE WHEN count(likes) = count(*) THEN sum(likes) END likes,
    CASE WHEN count(reposts) = count(*) THEN sum(reposts) END reposts,
    CASE WHEN count(quotes) = count(*) THEN sum(quotes) END quotes,
    json_group_array(json_array(p.published/86400,p.views)) reach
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
    'reach',json(reach)))
   FROM (SELECT (row_number() OVER (ORDER BY id)-1)/200 AS part, * FROM (${totalsSQL}))
   GROUP BY part`,
  "INSERT OR REPLACE INTO board_state SELECT 1,max(until) FROM batches WHERE finished IS NOT NULL",
  ...activityPublishSQL,
];

export const postsSQL = `SELECT id, published, kind, substr(body,1,500) body, views, likes, reposts, quotes
  FROM ranked_posts WHERE authorId=? ORDER BY published DESC`;

export const historySQL = `SELECT day,rank,score FROM creator_history
  WHERE creator=? ORDER BY day DESC LIMIT 90`;

// Today's point is always the live board. At UTC rollover, preserve the last
// published board before replacing it, in the same transaction as publication.
export async function archiveDay(db, batch) {
  const { results } = await db.prepare(`
    SELECT (s.through-1)/86400 AS day, p.payload
    FROM batches b JOIN board_state s ON s.id=1 CROSS JOIN board_snapshot p
    WHERE b.id=? AND (s.through-1)/86400 < (b.until-1)/86400
    ORDER BY p.part`).bind(batch).all();
  if (!results.length) return [];
  const ranked = rankCreators(results.flatMap((row) => JSON.parse(row.payload)));
  const samples = ranked.filter((c) => c.rank !== null).map((c) => [c.id, c.rank, c.score]);
  const statements = [];
  for (let i = 0; i < samples.length; i += 500) {
    statements.push(db.prepare(`
      INSERT OR IGNORE INTO creator_history(creator,day,rank,score)
      SELECT value->>0, ?, value->>1, value->>2 FROM json_each(?)
    `).bind(results[0].day, JSON.stringify(samples.slice(i, i + 500))));
  }
  return statements;
}
