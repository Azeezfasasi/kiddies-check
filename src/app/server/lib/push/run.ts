import PushState from "@/app/server/models/PushState";
import { processPushAlerts } from "./alerts";
import { processPushQueue } from "./send";

/**
 * One run of the phone notification queue: absence alerts whose 15 minutes are up, then phone
 * notifications that are due (retries, ones held until 7am, big sends). Called every 5 minutes by
 * the queue runner, with the daily cron as a backstop. Never throws.
 */
export async function runPushQueue(o: { timeBudgetMs?: number } = {}) {
  const budget = o.timeBudgetMs ?? 20_000;
  const started = Date.now();
  const alerts = await processPushAlerts({ limit: 100, timeBudgetMs: budget / 2 }).catch((error) => ({ error: (error as Error)?.message }));
  const queue = await processPushQueue({ limit: 200, timeBudgetMs: Math.max(2_000, budget - (Date.now() - started)) }).catch((error) => ({ error: (error as Error)?.message }));
  const lastRun = { alerts, queue, ms: Date.now() - started };
  await PushState.updateOne({ key: "global" }, { $set: { lastRunAt: new Date(), lastRun } }, { upsert: true }).catch(() => {});
  return lastRun;
}
