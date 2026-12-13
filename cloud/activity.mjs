// Public series are published alongside the leaderboard, never from an in-progress scan.
export const activitySchemaSQL = `
  CREATE TABLE IF NOT EXISTS view_samples (
    captured INTEGER PRIMARY KEY, views INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_snapshot (
    id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL
  );
`;

export const activityPublishSQL = [
  `INSERT OR IGNORE INTO view_samples(captured,views)
     SELECT (SELECT max(finished) FROM batches),sum(views)
     FROM ranked_posts HAVING count(*)>0 AND count(*)=count(views)`,
  `INSERT OR REPLACE INTO activity_snapshot(id,payload)
   WITH first_posts AS (
     SELECT *,row_number() OVER(PARTITION BY authorId ORDER BY published,id) AS sequence
     FROM ranked_posts
   ), daily AS (
     SELECT published/86400 AS day, count(*) AS posts, count(DISTINCT authorId) AS active,
       sum(sequence=1) AS newcomers, sum(kind='original') AS originals,
       sum(kind='quote') AS quotePosts, sum(kind='article') AS articles,
       CASE WHEN count(views)=count(*) THEN sum(views) END AS views,
       CASE WHEN count(likes)=count(*) THEN sum(likes) END AS likes,
       CASE WHEN count(replies)=count(*) THEN sum(replies) END AS replies,
       CASE WHEN count(reposts)=count(*) THEN sum(reposts) END AS reposts,
       CASE WHEN count(quotes)=count(*) THEN sum(quotes) END AS quotes
     FROM first_posts GROUP BY day ORDER BY day
   ), periods AS (
     SELECT count(DISTINCT authorId) AS total,
       count(DISTINCT CASE WHEN published/86400 >= (through-1)/86400-6 THEN authorId END) AS week,
       count(DISTINCT CASE WHEN published/86400 >= (through-1)/86400-29 THEN authorId END) AS month,
       count(DISTINCT CASE WHEN published/86400 >= (through-1)/86400-89 THEN authorId END) AS quarter
     FROM ranked_posts CROSS JOIN board_state
   ), windows AS (
     SELECT captured/86400 AS day, min(captured) AS first, max(captured) AS last
     FROM view_samples GROUP BY day
   ), changes AS (
     SELECT day,last,coalesce(
       (SELECT w.last FROM windows w WHERE w.day=windows.day-1),first
     ) AS baseline FROM windows
   )
   SELECT 1,json_object(
     'through',through,
     'active',json_object('7',week,'30',month,'90',quarter,'all',total),
     'days',json((SELECT json_group_array(json_object(
        'day',day,'newcomers',newcomers,'active',active,'posts',posts,'originals',originals,
        'quotePosts',quotePosts,'articles',articles,'views',views,'likes',likes,'reposts',reposts,
        'replies',replies,'quotes',quotes)) FROM daily)),
     'changes',json((SELECT json_group_array(json_object(
        'day',day,'from',baseline,'to',last,'delta',b.views-a.views))
        FROM changes JOIN view_samples a ON a.captured=baseline
        JOIN view_samples b ON b.captured=last WHERE last>baseline))
   ) FROM periods CROSS JOIN board_state`,
];
