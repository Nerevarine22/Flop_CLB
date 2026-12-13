import { activityPublishSQL, activitySchemaSQL } from "./activity.mjs";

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
