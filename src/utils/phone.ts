/**
 * Phone numbers in international (E.164) format, for WhatsApp.
 *
 * Nigerian numbers written the local way are converted (08012345678 -> +2348012345678).
 * Anything we would have to guess about is flagged as invalid instead, with the reason:
 * a number missing its first 0, a number without a country code that isn't Nigerian, a
 * Nigerian landline. The original text is always kept by the caller.
 */

export type PhoneStatus = "valid" | "invalid" | "missing";
export type PhoneCheck = { status: PhoneStatus; e164: string | null; original: string; issue: string };

// Nigerian mobile numbers: 070x, 071x, 080x, 081x, 090x, 091x after the leading 0
const NG_MOBILE = /^234[789][01]\d{8}$/;

export function normalizePhone(raw: unknown): PhoneCheck {
  const original = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  const result = (status: PhoneStatus, e164: string | null, issue = ""): PhoneCheck => ({ status, e164, original, issue });
  if (!original) return result("missing", null, "No phone number");
  if (/[a-z]/i.test(original)) return result("invalid", null, "Contains letters");
  if (/[^\d\s+().\-/]/.test(original)) return result("invalid", null, "Contains characters a phone number can't have");
  if (original.indexOf("+") > 0 || (original.match(/\+/g) || []).length > 1) return result("invalid", null, "The + sign is in the wrong place");

  let digits = original.replace(/\D/g, "");
  let international = original.startsWith("+");
  if (!international && digits.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }

  if (!international) {
    if (digits.length === 11 && digits.startsWith("0")) digits = `234${digits.slice(1)}`;
    else if (digits.length === 13 && digits.startsWith("234")) {
      // 2348012345678 written without the +: the country code is there, nothing to guess
    } else if (digits.length === 10 && /^[789][01]/.test(digits)) {
      return result("invalid", null, "Looks like a Nigerian number missing its first 0");
    } else return result("invalid", null, "Add the country code, e.g. +234");
  }

  if (digits.startsWith("234")) {
    if (digits.length === 14 && digits[3] === "0") return result("invalid", null, "Remove the 0 after +234");
    if (!NG_MOBILE.test(digits)) return result("invalid", null, digits.length === 13 ? "Not a Nigerian mobile number" : "A Nigerian mobile number has 11 digits, e.g. 0801 234 5678");
    return result("valid", `+${digits}`);
  }
  if (digits.startsWith("0")) return result("invalid", null, "A country code doesn't start with 0");
  if (digits.length < 8 || digits.length > 15) return result("invalid", null, "Too short or too long for an international number");
  return result("valid", `+${digits}`);
}

/** For logs and screens: the country code and last two digits only, e.g. +234 ••• ••• ••78. */
export function maskPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const d = e164.replace(/\D/g, "");
  const cc = d.startsWith("234") ? "234" : d.slice(0, Math.min(3, d.length - 4));
  return `+${cc} ••• ••• ••${d.slice(-2)}`;
}
