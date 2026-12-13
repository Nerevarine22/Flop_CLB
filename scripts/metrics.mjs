import { epoch, request } from "./providers.mjs";
import { transaction } from "./storage.mjs";
import { metricsQuery, metricUpdates, metricsPerCycle, metricsPerRequest } from "./refresh.mjs";

export function dueMetrics(db, now, limit = metricsPerCycle) {
  const [sql, ...params] = metricsQuery(now, limit);
  return db.prepare(sql).all(...params);
}

export async function refreshMetrics(db, load = request, available = metricsPerCycle * 15) {
  const targets = dueMetrics(db, epoch(), Math.floor(available / 15));
  let spent = 0;
  for (let i = 0; i < targets.length; i += metricsPerRequest) {
    const group = targets.slice(i, i + metricsPerRequest);
    const { statements, cost } = await metricUpdates(group, epoch(), load);
    transaction(db, () => {
      for (const [sql, ...params] of statements) db.prepare(sql).run(...params);
    });
    spent += cost;
  }
  return spent;
}
