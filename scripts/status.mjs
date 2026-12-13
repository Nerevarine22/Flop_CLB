import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

if (!existsSync("data/flop.sqlite")) throw new Error("Run npm run scan:initial first.");
const db = new DatabaseSync("data/flop.sqlite", { readOnly: true, timeout: 5000 });
db.exec("BEGIN");
const stats = db
  .prepare(
    `
  SELECT count(*) posts, count(distinct authorId) creators,
    sum(kind='original') originals, sum(kind='quote') quotes, sum(kind='article') articles,
    count(distinct CASE WHEN smartChecked IS NOT NULL THEN authorId END) checked,
    count(distinct CASE WHEN smartFollowers IS NOT NULL THEN authorId END) observed,
    count(distinct date(published,'unixepoch')) days,
    sum(views) views FROM ranked_posts p JOIN authors a ON a.id=p.authorId
`,
  )
  .get();
const progress = db
  .prepare(
    `
  SELECT datetime((SELECT max(until) FROM batches WHERE finished IS NOT NULL),'unixepoch') throughUTC,
    count(*) FILTER(WHERE done=0) pending, count(issue) issues,
    (SELECT count(*) FROM ranked_posts JOIN excluded_authors ON authorId=excluded_authors.id) invalid
  FROM jobs
`,
  )
  .get();
db.close();
console.log({ ...stats, ...progress });
if (progress.invalid || progress.issues || progress.pending) process.exitCode = 1;
