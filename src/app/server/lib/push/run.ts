import PushState from "@/app/server/models/PushState";
import { processPushAlerts } from "./alerts";
import { planFeePushes } from "./feeAlerts";
import { processPushQueue } from "./send";
import { planMeetingReminders } from "./meetingReminders";
import { planStaffReminders } from "./staffReminders";

/**
 * One run of the phone notification queue:
 *   1. alerts that have waited their time (absence 15 minutes, results 10 minutes)
 *   2. the morning staff reminders that are due (sign-in, attendance, leader summaries)
 *   3. today's fee reminders (once a day, from 7am)
 *   4. parent–teacher meeting reminders (booking open, the evening before, an hour before)
 *   5. phone notifications that are due (retries, ones held until 7am, big sends)
 * Called every few minutes by the queue runner, with the daily cron as a backstop. Never throws.
 */
export async function runPushQueue(o: { timeBudgetMs?: number } = {}) {
  const budget = o.timeBudgetMs ?? 20_000;
  const started = Date.now();
  const left = (share: number) => Math.max(1_000, Math.min(budget * share, budget - (Date.now() - started)));
  const fail = (error: unknown) => ({ error: (error as Error)?.message });
  const alerts = await processPushAlerts({ limit: 100, timeBudgetMs: left(0.35) }).catch(fail);
  const staff = await planStaffReminders({ timeBudgetMs: left(0.2) }).catch(fail);
  const fees = await planFeePushes({ timeBudgetMs: left(0.2) }).catch(fail);
  const meetings = await planMeetingReminders({ timeBudgetMs: left(0.25) }).catch(fail);
  const queue = await processPushQueue({ limit: 200, timeBudgetMs: Math.max(2_000, budget - (Date.now() - started)) }).catch(fail);
  const lastRun = { alerts, staff, fees, meetings, queue, ms: Date.now() - started };
  await PushState.updateOne({ key: "global" }, { $set: { lastRunAt: new Date(), lastRun } }, { upsert: true }).catch(() => {});
  return lastRun;
}
