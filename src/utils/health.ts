/**
 * Pupil health records: shared shapes, checks and summaries, used by the server and the
 * dashboard. Pure functions only, so tests can import this file directly.
 */

export const SEVERITIES = ["mild", "moderate", "severe"] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = { mild: "Mild", moderate: "Moderate", severe: "Severe" };

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export const GENOTYPES = ["AA", "AS", "AC", "SS", "SC", "CC"] as const;

export const LIMITS = { allergies: 20, conditions: 20, medicines: 20, contacts: 6 } as const;

export type Allergy = { name: string; severity: Severity; reaction: string; action: string };
export type Condition = { name: string; notes: string; action: string };
export type Medicine = { name: string; dose: string; when: string; atSchool: boolean; notes: string };
export type Contact = { name: string; relationship: string; phone: string; canPickUp: boolean };
export type Doctor = { name: string; phone: string; clinic: string };

export type HealthRecordFields = {
  allergies: Allergy[];
  conditions: Condition[];
  medicines: Medicine[];
  bloodGroup: string;
  genotype: string;
  dietary: string;
  contacts: Contact[];
  doctor: Doctor;
  notes: string;
};

export const HEALTH_FIELDS = ["allergies", "conditions", "medicines", "bloodGroup", "genotype", "dietary", "contacts", "doctor", "notes"] as const;
export const FIELD_LABELS: Record<(typeof HEALTH_FIELDS)[number], string> = {
  allergies: "allergies",
  conditions: "medical conditions",
  medicines: "medicines",
  bloodGroup: "blood group",
  genotype: "genotype",
  dietary: "dietary needs",
  contacts: "emergency contacts",
  doctor: "doctor",
  notes: "notes",
};

export const emptyHealthRecord = (notes = ""): HealthRecordFields => ({
  allergies: [],
  conditions: [],
  medicines: [],
  bloodGroup: "",
  genotype: "",
  dietary: "",
  contacts: [],
  doctor: { name: "", phone: "", clinic: "" },
  notes: String(notes || "").trim().slice(0, 1000),
});

// ---- Checks ---------------------------------------------------------------------------------

export class HealthInputError extends Error {}

/**
 * Emergency numbers are called, not messaged, so landlines and foreign numbers are fine:
 * 7 to 20 characters of digits, spaces, + ( ) and -, with at least 7 digits.
 */
export function isContactPhone(v: unknown) {
  const s = String(v ?? "").trim();
  return /^[+()\-\s\d]{7,20}$/.test(s) && (s.match(/\d/g) || []).length >= 7;
}

/** A tel: link that works on phones ("0803 123 4567" → "tel:08031234567"). */
export const telHref = (phone: string) => `tel:${String(phone || "").replace(/[^\d+]/g, "")}`;

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const longText = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const rows = (v: unknown, max: number, label: string): Record<string, unknown>[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HealthInputError(`${label} must be a list`);
  const kept = v.filter((r) => r && typeof r === "object" && Object.values(r).some((x) => typeof x === "string" && x.trim()));
  if (kept.length > max) throw new HealthInputError(`Add up to ${max} ${label}`);
  return kept as Record<string, unknown>[];
};
const named = (r: Record<string, unknown>, label: string) => {
  const name = text(r.name, 60);
  if (!name) throw new HealthInputError(`Give each ${label} a name`);
  return name;
};

/** Checks and tidies a record sent from the form. Empty rows are dropped. */
export function readHealthRecord(body: unknown): HealthRecordFields {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;

  const allergies = rows(b.allergies, LIMITS.allergies, "allergies").map((r) => ({
    name: named(r, "allergy"),
    severity: (SEVERITIES as readonly string[]).includes(String(r.severity)) ? (r.severity as Severity) : "mild",
    reaction: text(r.reaction, 200),
    action: text(r.action, 300),
  }));
  const conditions = rows(b.conditions, LIMITS.conditions, "conditions").map((r) => ({
    name: named(r, "condition"),
    notes: text(r.notes, 300),
    action: text(r.action, 300),
  }));
  const medicines = rows(b.medicines, LIMITS.medicines, "medicines").map((r) => ({
    name: named(r, "medicine"),
    dose: text(r.dose, 60),
    when: text(r.when, 100),
    atSchool: r.atSchool === true,
    notes: text(r.notes, 200),
  }));
  const contacts = rows(b.contacts, LIMITS.contacts, "emergency contacts").map((r) => {
    const name = named(r, "emergency contact");
    const phone = text(r.phone, 20);
    if (!isContactPhone(phone)) throw new HealthInputError(`Check the phone number for ${name}`);
    return { name, relationship: text(r.relationship, 40), phone, canPickUp: r.canPickUp === true };
  });

  const bloodGroup = text(b.bloodGroup, 3).toUpperCase().replace("−", "-");
  if (bloodGroup && !(BLOOD_GROUPS as readonly string[]).includes(bloodGroup)) throw new HealthInputError("Choose a blood group from the list");
  const genotype = text(b.genotype, 2).toUpperCase();
  if (genotype && !(GENOTYPES as readonly string[]).includes(genotype)) throw new HealthInputError("Choose a genotype from the list");

  const d = (b.doctor && typeof b.doctor === "object" ? b.doctor : {}) as Record<string, unknown>;
  const doctor = { name: text(d.name, 60), phone: text(d.phone, 20), clinic: text(d.clinic, 100) };
  if (doctor.phone && !isContactPhone(doctor.phone)) throw new HealthInputError("Check the doctor's phone number");

  return { allergies, conditions, medicines, bloodGroup, genotype, dietary: longText(b.dietary, 300), contacts, doctor, notes: longText(b.notes, 1000) };
}

// ---- Summaries ------------------------------------------------------------------------------

export type HealthLevel = "severe" | "alert" | "none";

type Summarisable = Partial<Pick<HealthRecordFields, "allergies" | "conditions" | "medicines" | "dietary">> | null | undefined;

/**
 * "severe" when any allergy is severe; "alert" when there is any allergy, condition, medicine
 * taken at school or dietary need; otherwise "none".
 */
export function healthLevel(r: Summarisable): HealthLevel {
  if (!r) return "none";
  if ((r.allergies || []).some((a) => a.severity === "severe")) return "severe";
  if ((r.allergies || []).length || (r.conditions || []).length || (r.medicines || []).some((m) => m.atSchool) || String(r.dietary || "").trim()) return "alert";
  return "none";
}

/** Short lines for the list: severe allergies first, then other allergies, conditions, medicines at school. */
export function healthHighlights(r: Summarisable, max = 4): string[] {
  if (!r) return [];
  const allergies = [...(r.allergies || [])].sort((a, b) => SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity));
  const out = [
    ...allergies.map((a) => `${a.severity === "severe" ? "Severe allergy" : "Allergy"}: ${a.name}`),
    ...(r.conditions || []).map((c) => c.name),
    ...(r.medicines || []).filter((m) => m.atSchool).map((m) => `Medicine at school: ${m.name}`),
    ...(String(r.dietary || "").trim() ? ["Dietary needs"] : []),
  ];
  return out.length > max ? [...out.slice(0, max - 1), `+${out.length - max + 1} more`] : out;
}

/** The fields that differ, for the change log (names only, never contents). */
export function changedFields(before: Partial<HealthRecordFields> | null | undefined, after: HealthRecordFields) {
  const base = { ...emptyHealthRecord(), ...(before || {}) } as HealthRecordFields;
  return HEALTH_FIELDS.filter((k) => JSON.stringify(normalise(base[k])) !== JSON.stringify(normalise(after[k])));
}

// Mongoose documents carry extra keys and key orders differ; compare plain sorted values.
function normalise(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalise);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k]) => k !== "_id")
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, normalise(x)])
    );
  }
  return v ?? "";
}

export const listOfFields = (fields: readonly string[]) => {
  const names = fields.map((f) => FIELD_LABELS[f as keyof typeof FIELD_LABELS] || f);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
};
