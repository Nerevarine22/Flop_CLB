import { openStore, transaction } from "./storage.mjs";
import { reasonFor } from "./filter.mjs";

const db = openStore();
const write = db.prepare("UPDATE posts SET reason=? WHERE id=?");
const changes = transaction(db, () => {
  let changed = 0;
  for (const { id, body, reason } of db
    .prepare("SELECT id,body,reason FROM posts WHERE quoteOf IS NULL")
    .all()) {
    const current = reasonFor(body) ?? "excluded";
    if (current !== reason) changed += write.run(current, id).changes;
  }
  return changed;
});
console.log({ changes });
db.close();
