/**
 * The sick bay and medicine log: shared shapes, checks and words, used by the server and the
 * dashboard. Pure functions only, so tests can import this file directly.
 *
 * Two kinds of entry:
 *   visit     a pupil came to the sick bay (what was wrong, what was done, where they went next)
 *   medicine  a dose given at school, on its own (a daily inhaler, an afternoon antibiotic)
 */

export const ENTRY_KINDS = ["visit", "medicine"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const OUTCOMES = ["class", "rested", "home", "hospital"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_LABELS: Record<Outcome, string> = {
  class: "Back to class",
  rested: "Rested, then back to class",
  home: "Sent home",
  hospital: "Taken to a hospital or clinic",
};
/** Outcomes where the pupil leaves school: the class teacher is told too. */
export const LEAVES_SCHOOL: readonly Outcome[] = ["home", "hospital"];

export const MAX_MEDICINES = 10;
/** The same medicine again within this long gets a warning. */
export const REPEAT_DOSE_HOURS = 4;
const MAX_FUTURE_MS = 10 * 60 * 1000;
const MAX_PAST_MS = 7 * 86_400_000;

export type MedicineGiven = { name: string; dose: string; at: string };
export type SickBayFields = {
  kind: EntryKind;
  at: string;
  complaint: string;
  temperature: number | null;
  action: string;
  medicines: MedicineGiven[];
  outcome: Outcome;
  notes: string;
  tellParent: boolean;
};

export class SickBayInputError extends Error {}

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

/** A time on or near today: not in the future (beyond a few minutes' clock drift) or over a week ago. */
function readTime(v: unknown, now: Date, label: string) {
  const d = v ? new Date(String(v)) : now;
  if (Number.isNaN(d.getTime())) throw new SickBayInputError(`Check the time for ${label}`);
  if (d.getTime() > now.getTime() + MAX_FUTURE_MS) throw new SickBayInputError(`The time for ${label} is in the future`);
  if (d.getTime() < now.getTime() - MAX_PAST_MS) throw new SickBayInputError(`The time for ${label} is more than a week ago`);
  return d.toISOString();
}

/** Checks and tidies an entry sent from the form. Medicine rows with no name are dropped. */
export function readSickBayEntry(body: unknown, now = new Date()): SickBayFields {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const kind: EntryKind = b.kind === "medicine" ? "medicine" : "visit";
  const at = readTime(b.at, now, kind === "visit" ? "the visit" : "the medicine");

  const complaint = text(b.complaint, 200);
  if (kind === "visit" && !complaint) throw new SickBayInputError("Say what was wrong");

  let temperature: number | null = null;
  if (b.temperature !== undefined && b.temperature !== null && String(b.temperature).trim() !== "") {
    const t = Number(String(b.temperature).replace(",", "."));
    if (!Number.isFinite(t) || t < 30 || t > 45) throw new SickBayInputError("Enter the temperature in °C, between 30 and 45");
    temperature = Math.round(t * 10) / 10;
  }

  if (b.medicines !== undefined && b.medicines !== null && !Array.isArray(b.medicines)) throw new SickBayInputError("Medicines must be a list");
  const rawMeds = ((b.medicines as unknown[]) || []).filter((m) => m && typeof m === "object" && text((m as Record<string, unknown>).name, 60)) as Record<string, unknown>[];
  if (rawMeds.length > MAX_MEDICINES) throw new SickBayInputError(`Add up to ${MAX_MEDICINES} medicines`);
  const medicines = rawMeds.map((m) => {
    const name = text(m.name, 60);
    return { name, dose: text(m.dose, 60), at: readTime(m.at || at, now, name) };
  });
  if (kind === "medicine" && !medicines.length) throw new SickBayInputError("Add the medicine that was given");

  const outcome: Outcome = kind === "medicine" ? "class" : (OUTCOMES as readonly string[]).includes(String(b.outcome)) ? (b.outcome as Outcome) : "class";
  return {
    kind,
    at,
    complaint,
    temperature,
    action: text(b.action, 300),
    medicines,
    outcome,
    notes: String(b.notes ?? "").trim().slice(0, 500),
    // Parents are always told about medicine; for a visit the staff member can choose
    tellParent: kind === "medicine" || medicines.length > 0 || LEAVES_SCHOOL.includes(outcome) ? true : b.tellParent !== false,
  };
}

// ---- Safety checks ----------------------------------------------------------------------------

const words = (s: string) =>
  String(s || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);
/** "Paracetamol 500mg syrup" and "paracetamol" are the same medicine for the repeat check. */
export const medicineKey = (name: string) => words(name)[0] || String(name || "").trim().toLowerCase();

export type AllergyLike = { name: string; severity?: string };
export type RecentDose = { name: string; at: string | Date; by?: string };

/**
 * Warnings before a dose is given, in plain words:
 *   - the medicine shares a word with one of the pupil's allergies ("Penicillin V" / "Penicillin")
 *   - the same medicine was already given in the last few hours
 * They don't block: the staff member reads them and confirms.
 */
export function medicineWarnings(o: { firstName: string; medicines: { name: string; at?: string }[]; allergies: AllergyLike[]; recent: RecentDose[]; timeZone?: string }) {
  const who = String(o.firstName || "").trim() || "This pupil";
  const out: string[] = [];
  for (const m of o.medicines) {
    const mw = new Set(words(m.name));
    for (const a of o.allergies) {
      if (words(a.name).some((w) => mw.has(w) || [...mw].some((x) => x.startsWith(w) || w.startsWith(x)))) {
        out.push(`${who} is allergic to ${a.name}${a.severity === "severe" ? " (severe)" : ""}. Check before giving ${m.name}.`);
      }
    }
    const at = m.at ? new Date(m.at).getTime() : Date.now();
    const key = medicineKey(m.name);
    for (const r of o.recent) {
      const t = new Date(r.at).getTime();
      if (medicineKey(r.name) === key && Math.abs(at - t) < REPEAT_DOSE_HOURS * 3_600_000) {
        out.push(`${r.name} was already given at ${clock(r.at, o.timeZone)}${r.by ? ` by ${r.by}` : ""}.`);
      }
    }
  }
  return [...new Set(out)];
}

/** "10:15" in the school's time zone. */
export const clock = (at: string | Date, timeZone = "Africa/Lagos") =>
  new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });

// ---- Alerts -----------------------------------------------------------------------------------

/**
 * The parent's alert. Like every alert it can show on a locked phone, so it never names the
 * illness or the medicine. Leaving school asks the parent to call.
 */
export function sickBayAlertText(o: { kind: EntryKind; outcome: Outcome; firstName: string; time: string }) {
  const who = String(o.firstName || "").trim().split(/\s+/)[0] || "Your child";
  if (o.outcome === "hospital") return { title: "Please call the school", body: `Please call the school about ${who} now. Tap for details.` };
  if (o.outcome === "home") return { title: "Please call the school", body: `${who} is unwell and needs to go home. Please call the school. Tap for details.` };
  if (o.kind === "medicine") return { title: "Medicine given at school", body: `${who} was given medicine at school at ${o.time}. Tap for details.` };
  return { title: "Sick bay visit", body: `${who} visited the sick bay at ${o.time} and is back in class. Tap for details.` };
}

/** The class teacher's alert when a pupil leaves school unwell. */
export function leftSchoolText(o: { outcome: Outcome; firstName: string }) {
  const who = String(o.firstName || "").trim().split(/\s+/)[0] || "A pupil";
  return o.outcome === "hospital"
    ? { title: "Pupil taken to a clinic", body: `${who} has been taken to a hospital or clinic from the sick bay. Tap for details.` }
    : { title: "Pupil sent home", body: `${who} is going home unwell from the sick bay. Tap for details.` };
}

/** One line for a list: "Headache · 37.8°C · Paracetamol 5ml · Back to class". */
export function entrySummary(e: Pick<SickBayFields, "kind" | "complaint" | "temperature" | "medicines" | "outcome">) {
  const meds = e.medicines.map((m) => [m.name, m.dose].filter(Boolean).join(" ")).join(", ");
  return [e.kind === "visit" ? e.complaint : "", e.temperature != null ? `${e.temperature}°C` : "", meds, e.kind === "visit" ? OUTCOME_LABELS[e.outcome] : ""].filter(Boolean).join(" · ");
}
