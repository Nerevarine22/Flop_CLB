import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import { schemaSQL, publishSQL } from "../cloud/projection.mjs";

// Export an internally consistent snapshot. No credentials, provider cursors or active locks.
const source = new DatabaseSync("data/flop.sqlite", { readOnly: true });
source.exec("BEGIN");
if (source.prepare("SELECT 1 FROM jobs WHERE done=0").get())
  throw new Error("Finish the local scan first");
const sql = [];
const tables = [
  "authors",
  "posts",
  "excluded_authors",
  "official",
  "batches",
  "jobs",
  "usage",
  "cursors",
  "leases",
];
const definition = source.prepare("SELECT sql FROM sqlite_schema WHERE name=?");
function literal(value) {
  if (value === null) return "NULL";
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value !== "string") throw new Error("Unexpected SQL field");
  // Encode multiline and arbitrary post bodies without interpreting their contents as SQL.
  return /^[a-zA-Z0-9._-]*$/.test(value)
    ? "'" + value + "'"
    : "CAST(X'" + Buffer.from(value).toString("hex") + "' AS TEXT)";
}
for (const table of tables) {
  sql.push(definition.get(table).sql + ";");
  if (["leases", "cursors"].includes(table)) continue;
  const prefix = "INSERT INTO " + table + " VALUES ";
  let group = [];
  let size = 0;
  for (const record of source.prepare("SELECT * FROM " + table).iterate()) {
    if (table === "jobs") record.cursor = "";
    const row = "(" + Object.values(record).map(literal).join(",") + ")";
    if (row.length > 95000) throw new Error("Oversized row in " + table);
    if (group.length && (size + row.length > 95000 || group.length >= 75)) {
      sql.push(prefix + group.join(",") + ";");
      group = [];
      size = 0;
    }
    group.push(row);
    size += row.length + 1;
  }
  if (group.length) sql.push(prefix + group.join(",") + ";");
}
for (const name of ["byAuthor", "ranked_posts"]) sql.push(definition.get(name).sql + ";");
sql.push(schemaSQL, ...publishSQL.map((s) => s + ";"));
const dump = sql.join("\n");
const test = new DatabaseSync(":memory:");
test.exec(dump);
for (const table of [...tables.slice(0, 7), "ranked_posts"]) {
  const query = "SELECT count(*) n FROM " + table;
  if (source.prepare(query).get().n !== test.prepare(query).get().n)
    throw new Error("Count mismatch in " + table);
}
if (test.prepare("PRAGMA foreign_key_check").get()) throw new Error("Invalid references");
console.log(
  test
    .prepare(
      "SELECT count(*) parts,sum(json_array_length(payload)) creators,sum(length(payload)) bytes FROM board_snapshot",
    )
    .get(),
);
source.close();
test.close();
writeFileSync("data/bootstrap.sql", dump);
