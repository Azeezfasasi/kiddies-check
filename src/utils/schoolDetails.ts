// A school's details as KiddiesCheck admins add and edit them (Manage Schools). Shared by the form
// and the API, so both apply the same rules. No imports, so tests can load this file directly.

export const SCHOOL_MODELS = [
  ["primary", "Primary"],
  ["secondary", "Secondary"],
  ["both", "Both Primary and Secondary"],
] as const;
export const SCHOOL_TYPES = [
  ["my-childs-school", "My Child's School"],
  ["home-school", "Home School"],
] as const;

/** Logo files: PNG, JPEG or WebP, up to 2 MB. */
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

export const LIMITS = { name: 120, email: 254, phone: 40, location: 200, website: 300, description: 2000, people: 100_000 } as const;

export class SchoolInputError extends Error {}

export type SchoolDetails = {
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  model?: string;
  schoolType?: string;
  website?: string;
  description?: string;
  numberOfTeachers?: number;
  numberOfStudents?: number;
  /** "" removes the logo; a data:image URL is a new logo to upload */
  logo?: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v: unknown, label: string, max: number) {
  if (v === null) return "";
  if (typeof v !== "string" && typeof v !== "number") throw new SchoolInputError(`${label} must be text`);
  const s = String(v).trim();
  if (s.length > max) throw new SchoolInputError(`${label} can be up to ${max} characters`);
  return s;
}

function count(v: unknown, label: string) {
  if (v === "" || v === null) return 0;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isInteger(n) || n < 0 || n > LIMITS.people) throw new SchoolInputError(`${label} must be a whole number from 0 to ${LIMITS.people.toLocaleString("en-GB")}`);
  return n;
}

/** Bytes in a base64 data URL's payload. */
export const dataUrlBytes = (dataUrl: string) => {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
};

/** A new logo: a base64 data URL of an allowed type and size. */
export function readLogo(v: unknown) {
  if (v === "" || v === null) return "";
  if (typeof v !== "string") throw new SchoolInputError("Choose a picture file for the logo");
  const m = /^data:(image\/[a-z+.-]+);base64,[A-Za-z0-9+/=\s]+$/i.exec(v);
  if (!m) throw new SchoolInputError("Choose a picture file for the logo");
  if (!(LOGO_TYPES as readonly string[]).includes(m[1].toLowerCase())) throw new SchoolInputError("The logo must be a PNG, JPEG or WebP picture");
  if (dataUrlBytes(v) > LOGO_MAX_BYTES) throw new SchoolInputError("The logo must be 2 MB or smaller");
  return v;
}

/**
 * The fields sent, checked and tidied. A new school needs a name and email; an edit changes only
 * the fields sent. A logo equal to the one already saved (`currentLogo`) is left as it is.
 */
export function readSchoolDetails(body: unknown, o: { creating: boolean; currentLogo?: string }): SchoolDetails {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const out: SchoolDetails = {};
  const has = (k: string) => b[k] !== undefined;

  if (has("name") || o.creating) {
    out.name = text(b.name ?? "", "School name", LIMITS.name).replace(/\s+/g, " ");
    if (!out.name) throw new SchoolInputError("Enter the school's name");
  }
  if (has("email") || o.creating) {
    out.email = text(b.email ?? "", "Email", LIMITS.email).toLowerCase();
    if (!EMAIL.test(out.email)) throw new SchoolInputError("Enter a valid school email");
  }
  if (has("phone")) out.phone = text(b.phone, "Phone", LIMITS.phone);
  if (has("location")) out.location = text(b.location, "Location", LIMITS.location);
  if (has("description")) out.description = text(b.description, "Description", LIMITS.description);
  if (has("model")) {
    out.model = text(b.model, "School model", 40);
    if (out.model && !SCHOOL_MODELS.some(([k]) => k === out.model)) throw new SchoolInputError("Choose the school model");
  }
  if (has("schoolType")) {
    out.schoolType = text(b.schoolType, "School type", 40);
    if (out.schoolType && !SCHOOL_TYPES.some(([k]) => k === out.schoolType)) throw new SchoolInputError("Choose the school type");
  }
  if (has("website")) {
    let w = text(b.website, "Website", LIMITS.website);
    if (w && !/^[a-z][a-z0-9+.-]*:/i.test(w)) w = `https://${w}`;
    if (w) {
      let url: URL;
      try {
        url = new URL(w);
      } catch {
        throw new SchoolInputError("Enter a valid website address");
      }
      if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) throw new SchoolInputError("Enter a valid website address");
    }
    out.website = w;
  }
  if (has("numberOfTeachers")) out.numberOfTeachers = count(b.numberOfTeachers, "Number of teachers");
  if (has("numberOfStudents")) out.numberOfStudents = count(b.numberOfStudents, "Number of students");
  if (has("logo") && !(o.currentLogo && b.logo === o.currentLogo)) out.logo = readLogo(b.logo);
  return out;
}
