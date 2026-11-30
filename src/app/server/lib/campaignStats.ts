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

type BrevoEvent = { event?: string };

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function eventsForMessage(messageId: string, startDate: string, endDate: string, apiKey: string): Promise<Set<string>> {
  const url = `${EVENTS_URL}?${new URLSearchParams({ messageId, startDate, endDate, limit: "100" })}`;
  const res = await fetch(url, { headers: { "api-key": apiKey, accept: "application/json" } });
  if (!res.ok) throw new Error(`Brevo events ${res.status}`);
  const data = await res.json().catch(() => ({}));
  return new Set(((data.events || []) as BrevoEvent[]).map((e) => String(e.event || "")));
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

  const logs = await NewsletterActivityLog.find({ campaignId: campaign._id, eventType: "sent" }).select("metadata").lean();
  const messageIds = [...new Set(logs.map((l) => (l.metadata as { messageId?: string } | undefined)?.messageId).filter(Boolean))] as string[];
  if (!messageIds.length) return false;

  const start = new Date(Math.max(new Date(campaign.sentAt).getTime(), Date.now() - 89 * DAY));
  const startDate = ymd(start);
  const endDate = ymd(new Date());

  const counts = { opened: 0, clicked: 0, bounced: 0, complained: 0, unsubscribed: 0 };
  let failures = 0;
  for (let i = 0; i < messageIds.length; i += CONCURRENCY) {
    const batch = await Promise.allSettled(messageIds.slice(i, i + CONCURRENCY).map((id) => eventsForMessage(id, startDate, endDate, apiKey)));
    for (const r of batch) {
      if (r.status !== "fulfilled") {
        failures++;
        continue;
      }
      const ev = r.value;
      // A click means the email was opened, even if the open pixel didn't load
      if (ev.has("opened") || ev.has("clicks")) counts.opened++;
      if (ev.has("clicks")) counts.clicked++;
      if (ev.has("hardBounces") || ev.has("softBounces")) counts.bounced++;
      if (ev.has("spam")) counts.complained++;
      if (ev.has("unsubscribed")) counts.unsubscribed++;
    }
  }
  // Don't overwrite good numbers with a half-failed read
  if (failures > messageIds.length / 2) {
    console.error(`[Newsletter stats] Brevo read failed for ${failures} of ${messageIds.length} messages`);
    return false;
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
