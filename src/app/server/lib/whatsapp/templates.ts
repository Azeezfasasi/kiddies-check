import User from "@/app/server/models/User";
import WhatsAppTemplate from "@/app/server/models/WhatsAppTemplate";
import { sendEmailViaBrevo } from "@/app/server/utils/brevoEmailService";
import { TEMPLATE_STOP_EVENTS, type TemplateEvent } from "@/utils/whatsappDelivery";

/**
 * Template status from Meta. A paused, disabled or recategorised template stops being used
 * straight away (alerts fall back to email), and platform admins are told by email.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function notifyAdmins(subject: string, text: string) {
  try {
    const admins = await User.find({ role: "admin", isActive: { $ne: false }, accountStatus: { $ne: "deleted" } }).select("email").lean<{ email?: string }[]>();
    const to = admins.map((a) => a.email).filter(Boolean) as string[];
    if (!to.length) return;
    await sendEmailViaBrevo({ to, subject, htmlContent: `<p>${esc(text)}</p><p>Open Dashboard &gt; WhatsApp Admin in Kiddies Check for details.</p>`, textContent: text });
  } catch (error) {
    console.error("[WhatsApp admin notice failed]", (error as Error)?.message);
  }
}

/** System events have no signed-in user, so they go to the server log rather than Logs. */
const logTemplate = (description: string) => console.info(`[WhatsApp template] ${description}`);

/** Stops using a template (Meta paused it, or a send said so). Admins are told once per pause. */
export async function pauseTemplate(name: string, language: string, reason: string) {
  const before = await WhatsAppTemplate.findOneAndUpdate(
    { name, language },
    { $set: { paused: true, pausedReason: reason, lastEventAt: new Date() } },
    { upsert: true, new: false }
  ).lean<{ paused?: boolean } | null>();
  if (!before?.paused) {
    logTemplate(`"${name}" (${language}) paused: ${reason}`);
    await notifyAdmins(`WhatsApp template paused: ${name}`, `Meta has paused or changed the WhatsApp template "${name}" (${language}): ${reason}. Alerts that use it are going by email until Meta approves it again as Utility.`);
  }
}

/** Applies a template status or category webhook from Meta. */
export async function applyTemplateEvent(ev: TemplateEvent) {
  const language = ev.language || "";
  if (ev.type === "category") {
    const category = (ev.newCategory || "").toUpperCase();
    await WhatsAppTemplate.updateOne({ name: ev.name, language }, { $set: { category, lastEventAt: new Date() } }, { upsert: true });
    if (category && category !== "UTILITY") await pauseTemplate(ev.name, language, `Meta changed its category to ${category}`);
    return;
  }
  const event = (ev.event || "").toUpperCase();
  if (TEMPLATE_STOP_EVENTS.has(event)) {
    await WhatsAppTemplate.updateOne({ name: ev.name, language }, { $set: { status: event } }, { upsert: true });
    await pauseTemplate(ev.name, language, `${event.toLowerCase().replace(/_/g, " ")}${ev.reason && ev.reason !== "NONE" ? ` (${ev.reason})` : ""}`);
    return;
  }
  const doc = await WhatsAppTemplate.findOneAndUpdate({ name: ev.name, language }, { $set: { status: event, lastEventAt: new Date() } }, { upsert: true, new: true });
  // Approved again (and still Utility): back in use
  if (event === "APPROVED" && doc.paused && (!doc.category || doc.category === "UTILITY")) {
    await WhatsAppTemplate.updateOne({ _id: doc._id }, { $set: { paused: false }, $unset: { pausedReason: "" } });
    logTemplate(`"${ev.name}" (${language}) approved again and back in use`);
  }
}
