import { Types } from "mongoose";
import { NewsletterActivityLog } from "@/app/server/models/Newsletter";

/**
 * Opens, clicks, bounces, spam complaints and unsubscribes for a sent newsletter, read from
 * Brevo. Each recipient's email has its own Brevo message ID (saved in the "sent" activity
 * log when the campaign went out), so events are fetched per message and every recipient is
 * counted once, however many times they open or click.
 *
 * Brevo keeps transactional events for about 90 days, so older campaigns keep their last
 * synced numbers.
 */

const EVENTS_URL = "https://api.brevo.com/v3/smtp/statistics/events";
const DAY = 86400000;
const REFRESH_AFTER_MS = 10 * 60 * 1000;
const CONCURRENCY = 6;

type BrevoEvent = { event?: string; date?: string };

/** What one recipient did with the email, saved on their "sent" activity log as metadata.engagement. */
export interface RecipientEngagement {
  opened: boolean;
  opens: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  clicked: boolean;
  firstClickedAt: string | null;
  bounced: boolean;
  complained: boolean;
  unsubscribed: boolean;
  deliveredAt: string | null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function eventsForMessage(messageId: string, startDate: string, endDate: string, apiKey: string): Promise<BrevoEvent[]> {
  const url = `${EVENTS_URL}?${new URLSearchParams({ messageId, startDate, endDate, limit: "100" })}`;
  const res = await fetch(url, { headers: { "api-key": apiKey, accept: "application/json" } });
  if (!res.ok) throw new Error(`Brevo events ${res.status}`);
  const data = await res.json().catch(() => ({}));
  return (data.events || []) as BrevoEvent[];
}

/** Turn one message's Brevo events into a recipient summary. A click counts as an open. */
function summarise(events: BrevoEvent[]): RecipientEngagement {
  const times = (type: string) =>
    events
      .filter((e) => e.event === type && e.date)
      .map((e) => new Date(e.date as string).toISOString())
      .sort();
  const opens = times("opened");
  const clicks = times("clicks");
  const openedTimes = [...opens, ...clicks].sort();
  const has = (type: string) => events.some((e) => e.event === type);
  return {
    opened: openedTimes.length > 0,
    opens: opens.length || (clicks.length ? 1 : 0),
    firstOpenedAt: openedTimes[0] || null,
    lastOpenedAt: openedTimes[openedTimes.length - 1] || null,
    clicked: clicks.length > 0,
    firstClickedAt: clicks[0] || null,
    bounced: has("hardBounces") || has("softBounces"),
    complained: has("spam"),
    unsubscribed: has("unsubscribed"),
    deliveredAt: times("delivered")[0] || null,
  };
}

/** Whether a campaign's numbers are due a refresh from Brevo. */
export function statsAreStale(campaign: { status?: string; sentAt?: Date | null; statsSyncedAt?: Date | null }) {
  if (campaign.status !== "sent" || !campaign.sentAt) return false;
  if (Date.now() - new Date(campaign.sentAt).getTime() > 90 * DAY) return false; // Brevo no longer has the events
  return !campaign.statsSyncedAt || Date.now() - new Date(campaign.statsSyncedAt).getTime() > REFRESH_AFTER_MS;
}

/**
 * Recount a campaign's engagement from Brevo and save it on the campaign. Recounting from
 * scratch each time keeps the numbers right however often it runs.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a Mongoose Campaign document
export async function syncCampaignStats(campaign: any) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey || !campaign?.sentAt) return false;

  const logs = await NewsletterActivityLog.find({ campaignId: campaign._id, eventType: "sent" }).select("_id metadata").lean();
  const byMessage = new Map<string, string[]>(); // messageId -> log ids
  for (const l of logs) {
    const id = (l.metadata as { messageId?: string } | undefined)?.messageId;
    if (!id) continue;
    byMessage.set(id, [...(byMessage.get(id) || []), String(l._id)]);
  }
  const messageIds = [...byMessage.keys()];
  if (!messageIds.length) return false;

  const start = new Date(Math.max(new Date(campaign.sentAt).getTime(), Date.now() - 89 * DAY));
  const startDate = ymd(start);
  const endDate = ymd(new Date());

  const counts = { opened: 0, clicked: 0, bounced: 0, complained: 0, unsubscribed: 0 };
  const updates: { logId: string; engagement: RecipientEngagement }[] = [];
  let failures = 0;
  for (let i = 0; i < messageIds.length; i += CONCURRENCY) {
    const slice = messageIds.slice(i, i + CONCURRENCY);
    const batch = await Promise.allSettled(slice.map((id) => eventsForMessage(id, startDate, endDate, apiKey)));
    batch.forEach((r, j) => {
      if (r.status !== "fulfilled") {
        failures++;
        return;
      }
      const e = summarise(r.value);
      if (e.opened) counts.opened++;
      if (e.clicked) counts.clicked++;
      if (e.bounced) counts.bounced++;
      if (e.complained) counts.complained++;
      if (e.unsubscribed) counts.unsubscribed++;
      for (const logId of byMessage.get(slice[j]) || []) updates.push({ logId, engagement: e });
    });
  }
  // Don't overwrite good numbers with a half-failed read
  if (failures > messageIds.length / 2) {
    console.error(`[Newsletter stats] Brevo read failed for ${failures} of ${messageIds.length} messages`);
    return false;
  }

  // Each recipient's own activity, shown in the campaign's recipient list
  if (updates.length) {
    await NewsletterActivityLog.bulkWrite(
      updates.map((u) => ({
        updateOne: { filter: { _id: new Types.ObjectId(u.logId) }, update: { $set: { "metadata.engagement": u.engagement } } },
      }))
    );
  }

  const sent = campaign.sentCount || messageIds.length;
  const rate = (n: number) => (sent > 0 ? Number(((n / sent) * 100).toFixed(2)) : 0);
  campaign.openCount = counts.opened;
  campaign.clickCount = counts.clicked;
  campaign.bounceCount = counts.bounced;
  campaign.complaintCount = counts.complained;
  campaign.unsubscribeCount = counts.unsubscribed;
  campaign.analytics = {
    openRate: rate(counts.opened),
    clickRate: rate(counts.clicked),
    bounceRate: rate(counts.bounced),
    complaintRate: rate(counts.complained),
    unsubscribeRate: rate(counts.unsubscribed),
  };
  campaign.statsSyncedAt = new Date();
  await campaign.save();
  return true;
}
