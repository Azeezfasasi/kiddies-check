/**
 * Report card field configuration, shared by the server, the settings page, the create/edit
 * form and the printable templates.
 *
 * Each card type has groups (sections). A school can switch a whole group off, or individual
 * fields inside it. Everything is on unless a school turns it off, so a school without settings
 * keeps today's full report card. Each report card stores the configuration it was created with
 * (`fieldConfig`), so later settings changes don't alter cards that already exist.
 */

export type CardType = "nursery" | "primary" | "secondary";
export const CARD_TYPES: CardType[] = ["nursery", "primary", "secondary"];
export const CARD_TYPE_LABELS: Record<CardType, string> = {
  nursery: "Nursery",
  primary: "Primary",
  secondary: "Secondary",
};

export interface FieldDef {
  key: string;
  label: string;
  /** Optional heading the field is listed under in settings (nursery rating sections). */
  heading?: string;
}

export interface GroupDef {
  key: string;
  label: string;
  description?: string;
  fields: FieldDef[];
}

export interface GroupConfig {
  enabled: boolean;
  fields: Record<string, boolean>;
}

export type TypeConfig = Record<string, GroupConfig>;
export type SchoolReportCardSettings = Partial<Record<CardType, TypeConfig>>;

// ---------------------------------------------------------------------------
// Nursery rating questions (the default list a new nursery card starts with)

export const NURSERY_QUESTIONS: { type: "section" | "subsection" | "question"; label: string }[] = [
  { type: "section", label: "SOCIAL AND EMOTIONAL LEARNING" },
  { type: "question", label: "Adjusting to Nur. Experiments?" },
  { type: "question", label: "Get along with other?" },
  { type: "question", label: "Very Shy?" },
  { type: "question", label: "Fights Often?" },
  { type: "question", label: "Ready to share with others" },
  { type: "question", label: "Considerate to others" },
  { type: "question", label: "Self Confident?" },
  { type: "question", label: "Punctual?" },
  { type: "question", label: "Cross Motor Skills - throwing balls, running, jumping, climbing?" },
  { type: "question", label: "Participate in mutual work e.g gardening?" },
  { type: "question", label: "Physical defects - easily fatigued?" },
  { type: "subsection", label: "Language Learning" },
  { type: "question", label: "Skill in listening and understanding spoken language skills" },
  { type: "section", label: "INTELLECTUAL DEVELOPMENT" },
  { type: "question", label: "Able to solve problems" },
  { type: "question", label: "Able to seek relationships" },
  { type: "question", label: "Able to extend his experience" },
  { type: "question", label: "Able to gain information" },
  { type: "section", label: "PHYSICAL DEVELOPMENT" },
  { type: "question", label: "Fine Motor Skills - handling small toys, drawing, crayon, writing" },
  { type: "question", label: "Attention Span" },
  { type: "question", label: "Personal Attractiveness Neatness - Clothes, Shoes, Hair, Teeth, Nails Skin" },
];

/** Stable key for a rating question, from its label. */
export const questionKey = (label: unknown) =>
  String(label ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const nurseryQuestionFields: FieldDef[] = (() => {
  const fields: FieldDef[] = [];
  let heading = "";
  for (const q of NURSERY_QUESTIONS) {
    if (q.type === "section") heading = q.label;
    else if (q.type === "subsection") heading = `${heading.split(" · ")[0]} · ${q.label}`;
    else fields.push({ key: questionKey(q.label), label: q.label, heading });
  }
  return fields;
})();

// ---------------------------------------------------------------------------
// Groups per card type

const PRIMARY_GROUPS: GroupDef[] = [
  {
    key: "details",
    label: "Card details",
    fields: [{ key: "teacher", label: "Teacher / Observer" }],
  },
  {
    key: "attendance",
    label: "Attendance",
    description: "Regularity and punctuality table",
    fields: [
      { key: "row0", label: "Row: No. of times school opened / activities held" },
      { key: "row1", label: "Row: No. of times present" },
      { key: "row2", label: "Row: No. of times punctual" },
      { key: "school", label: "Column: School" },
      { key: "sports", label: "Column: Sports" },
      { key: "activities", label: "Column: Other organised activities" },
    ],
  },
  {
    key: "conduct",
    label: "Conduct",
    description: "Special reports during the half-term",
    fields: [
      { key: "greenNumber", label: "Green (exemplary) number" },
      { key: "greenDeed", label: "Green deed" },
      { key: "redNumber", label: "Red (bad conduct) number" },
      { key: "redDeed", label: "Red deed" },
      { key: "comments", label: "Comments" },
      { key: "remarks", label: "Remarks" },
    ],
  },
  {
    key: "physical",
    label: "Physical development, health and cleanliness",
    fields: [
      { key: "height", label: "Height (start and end of term)" },
      { key: "weight", label: "Weight (start and end of term)" },
      { key: "illnessDays", label: "Days absent due to illness" },
      { key: "illnessNature", label: "Nature of illness" },
      { key: "cleanliness", label: "Cleanliness rating" },
      { key: "cleanlinessRemarks", label: "Cleanliness remarks" },
    ],
  },
  {
    key: "subjects",
    label: "Performance in subjects",
    description: "The total is always shown",
    fields: [
      { key: "continuousAssess", label: "Continuous assessment (CA) scores" },
      { key: "testScore", label: "Exam / summative test scores" },
    ],
  },
  {
    key: "sports",
    label: "Sports",
    fields: [
      { key: "level", label: "Level attained" },
      { key: "comments", label: "Comments" },
    ],
  },
  {
    key: "clubs",
    label: "Clubs, youth organisations etc.",
    fields: [],
  },
  {
    key: "signatures",
    label: "Comments and signatures",
    description: "The footer of the printed card",
    fields: [
      { key: "classTeacher", label: "Class teacher's comments and signature" },
      { key: "headTeacher", label: "Head teacher's comments and signature" },
      { key: "parent", label: "Parent's name and signature" },
      { key: "returnNote", label: "Return-to-school note" },
    ],
  },
];

export const FIELD_GROUPS: Record<CardType, GroupDef[]> = {
  nursery: [
    {
      key: "details",
      label: "Card details",
      fields: [{ key: "teacher", label: "Teacher / Observer" }],
    },
    {
      key: "ratings",
      label: "Ratings",
      description: "Excellent / Good / Fair / Poor for each area",
      fields: nurseryQuestionFields,
    },
    {
      key: "generalComments",
      label: "General comments",
      fields: [],
    },
    {
      key: "signatures",
      label: "Head teacher's sign-off",
      description: "Printed when the sign-off below is turned on",
      fields: [
        { key: "headTeacher", label: "Head teacher's comment, signature and stamp" },
        { key: "returnNote", label: "Next-term return date" },
      ],
    },
  ],
  primary: PRIMARY_GROUPS,
  secondary: PRIMARY_GROUPS,
};

// ---------------------------------------------------------------------------
// Resolving and reading a configuration

const isCardType = (value: unknown): value is CardType => CARD_TYPES.includes(value as CardType);

/** A complete configuration for a card type: every known group and field, defaulting to on. */
export function resolveTypeConfig(cardType: unknown, stored?: unknown): TypeConfig {
  const type: CardType = isCardType(cardType) ? cardType : "primary";
  const source = (stored && typeof stored === "object" ? stored : {}) as Record<string, Partial<GroupConfig>>;
  const config: TypeConfig = {};
  for (const group of FIELD_GROUPS[type]) {
    const saved = source[group.key] || {};
    const fields: Record<string, boolean> = {};
    for (const field of group.fields) {
      fields[field.key] = saved.fields?.[field.key] !== false;
    }
    config[group.key] = { enabled: saved.enabled !== false, fields };
  }
  return config;
}

/** All three card types, resolved. */
export function resolveSchoolSettings(stored?: unknown): Record<CardType, TypeConfig> {
  const source = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  return {
    nursery: resolveTypeConfig("nursery", source.nursery),
    primary: resolveTypeConfig("primary", source.primary),
    secondary: resolveTypeConfig("secondary", source.secondary),
  };
}

export const groupOn = (config: TypeConfig | null | undefined, group: string) => !config || config[group]?.enabled !== false;

export const fieldOn = (config: TypeConfig | null | undefined, group: string, field: string) =>
  groupOn(config, group) && (!config || config[group]?.fields?.[field] !== false);

/** Nursery rating rows to show: questions that are on, plus headings that still have a question under them. */
export function visibleRatingRows<T extends { type?: string; label?: unknown }>(rows: T[], config: TypeConfig | null | undefined): T[] {
  if (!groupOn(config, "ratings")) return [];
  const keep = rows.map((row) =>
    row.type === "section" || row.type === "subsection" ? true : fieldOn(config, "ratings", questionKey(row.label))
  );
  // Drop headings whose questions are all hidden
  return rows.filter((row, i) => {
    if (row.type !== "section" && row.type !== "subsection") return keep[i];
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j].type === "section") break;
      if (row.type === "subsection" && rows[j].type === "subsection") break;
      if (rows[j].type !== "section" && rows[j].type !== "subsection" && keep[j]) return true;
    }
    return false;
  });
}
