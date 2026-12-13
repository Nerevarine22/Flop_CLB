import { openStore, transaction } from "./storage.mjs";
import { profileImage } from "./filter.mjs";
import { credits, epoch, request } from "./providers.mjs";

const db = openStore();
const missing = db
  .prepare(
    `
  SELECT a.id FROM authors a JOIN ranked_posts p ON a.id=p.authorId
  WHERE a.avatarUrl IS NULL GROUP BY a.id ORDER BY sum(views) DESC
`,
  )
  .all()
  .map((a) => a.id);
const save = db.prepare("UPDATE authors SET avatarUrl=? WHERE id=? AND avatarUrl IS NULL");
const usage = db.prepare("INSERT INTO usage VALUES (?,'avatars',?)");
let remaining = missing.length ? await credits() : 0;
// The provider's lower per-account price starts at 100 returned profiles.
const size = Math.ceil(missing.length / Math.max(1, Math.ceil(missing.length / 150)));
while (missing.length) {
  if (remaining < 14000) throw new Error("Avatar quota reserve reached");
  const ids = missing.splice(0, size);
  const data = await request("x", "/twitter/user/batch_info_by_ids", { userIds: ids.join(",") });
  if (!Array.isArray(data.users)) throw new Error("Malformed batch response");
  const cost = Math.max(1, data.users.length) * (data.users.length >= 100 ? 1 : 18);
  remaining -= cost;
  const saved = transaction(db, () => {
    let updated = 0;
    for (const user of data.users) {
      const image = profileImage(user.profilePicture);
      if (image && ids.includes(user.id)) updated += save.run(image, user.id).changes;
    }
    usage.run(epoch(), cost);
    return updated;
  });
  console.log({ requested: ids.length, returned: data.users.length, saved, cost });
  if (process.argv.includes("--one")) break;
}
db.close();
