import { after } from "next/server";
import { notifyUser, type NotifyInput } from "@/app/server/lib/notifications/notify";
import { processPushQueue } from "@/app/server/lib/push/send";
import { pushHeldUntil } from "@/utils/alertTiming";

/**
 * Telling many people about one event (a message, the stars, a staff reminder). Each person gets
 * their own bell entry through notifyUser; between 8pm and 7am the phone notifications wait until
 * 7am. A big audience is queued and sent by the queue runner instead of one by one here.
 */

/** More people than this: the phone notifications are queued, then sent in one go. */
export const SEND_INLINE_UP_TO = 25;
const CONCURRENCY = 8;

export async function notifyEach(userIds: unknown[], build: (userId: string) => Omit<NotifyInput, "userId" | "deferPush" | "pushAt">, label = "Push alert") {
  const users = [...new Set(userIds.filter(Boolean).map(String))];
  const heldUntil = pushHeldUntil();
  const many = users.length > SEND_INLINE_UP_TO;
  const outcome: Record<string, number> = {};
  const bump = (k: string) => (outcome[k] = (outcome[k] || 0) + 1);

  for (let i = 0; i < users.length; i += CONCURRENCY) {
    await Promise.all(
      users.slice(i, i + CONCURRENCY).map(async (userId) => {
        try {
          const r = await notifyUser({ ...build(userId), userId, pushAt: heldUntil, deferPush: many });
          bump(r.status);
        } catch (error) {
          bump("error");
          console.error(`[${label}]`, (error as Error)?.message);
        }
      })
    );
  }
  // A big audience: send the queued phone notifications now (the queue runner finishes any left)
  const sent = many && !heldUntil ? await processPushQueue({ limit: 300, timeBudgetMs: 25_000 }).catch(() => null) : null;
  return { told: users.length, outcome, held: heldUntil, sent };
}

/** Runs the job after the response has gone, so the page isn't slowed down. Never throws. */
export function runAfterResponse(label: string, job: () => Promise<unknown>) {
  const run = () => job().catch((error) => console.error(`[${label}]`, (error as Error)?.message));
  try {
    after(run);
  } catch {
    // Outside a request (scripts and tests): just run it
    void run();
  }
}
