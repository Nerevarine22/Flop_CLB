import { epoch, request } from "./providers.mjs";
import { transaction } from "./storage.mjs";
import { metricsQuery, metricUpdates } from "./refresh.mjs";

export function dueMetrics(db, now) {
  const [sql, ...params] = metricsQuery(now);
  return db.prepare(sql).all(...params);
}

export async function refreshMetrics(db, load = request) {
  const now = epoch();
  const targets = dueMetrics(db, now);
  if (!targets.length) return 0;
  const { statements, cost } = await metricUpdates(targets, now, load);
  transaction(db, () => {
    for (const [sql, ...params] of statements) db.prepare(sql).run(...params);
  });
  return cost;
}
