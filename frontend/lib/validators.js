// @ts-check
/**
 * Shared validators for form inputs across the site.
 * Used in /register, /register/producer, and anywhere phone/password
 * need client-side validation.
 */

import SHARED from "@/lib/server-constants.json";
import { nationalFor } from "@/lib/phone";  // MEH-4465

/**
 * Israeli cell phone validator.
 * Accepts: 050-1234567 / 0501234567 / +972501234567 / 972501234567 /
 * (050) 1234567 / 050.123.4567, and a number pasted from WhatsApp or the
 * contacts app with its hidden direction marks (U+202A … U+202C).
 * Prefixes allowed: 050-058 (5X), 072-079 (7X) — standard cell prefixes.
 *
 * MEH-4015: every character except digits and a leading «+» is dropped first,
 * as the server does (backend/app/utils/phone.py::canonical_il_msisdn).
 * Stripping only dashes and spaces rejected pasted numbers the server takes.
 */
/**
 * MEH-4015: drop the invisible direction marks (LRM/RLM, U+202A–U+202E,
 * U+2066–U+2069) that a number copied from WhatsApp or the contacts app
 * carries. The digits the user sees are unchanged; a field that posts its raw
 * value (the order sheet, capped at 20 characters server-side) stays short.
 *
 * @param {string} value
 * @returns {string}
 */
export function stripDirectionMarks(value) {
  return String(value ?? "").replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
}

export function validateIsraeliPhone(phone) {
  // MEH-4465: the market's «signup» rule (Israel: 05X or 072–079, 9 digits),
  // read through lib/phone.js. A number without its 0 and «+972 (0)50…» now
  // pass, as the server takes them. «00972…» stays out: the producer schema's
  // _phone_validator (backend/app/schemas/schemas.py) still answers 422 for
  // it, and a client yes that the server turns into an error is worse.
  if (String(phone ?? "").replace(/\D/g, "").startsWith("00")) return false;
  return nationalFor(phone, "signup") !== null;
}

/**
 * Password policy floor (MEH-306).
 *
 * The server's MIN_LENGTH (services/password_policy.py), read from the
 * generated server-constants.json. Imported by PasswordInput,
 * passwordMessages, and any submit guard.
 */
export const PASSWORD_MIN_LENGTH = SHARED.password_min_length;

/**
 * Password strength rules. MEH-306 (NIST SP 800-63B Rev 4) collapsed
 * the previous 4 composition rules (length / upper / digit / special)
 * into a single length floor. Composition rules are explicitly
 * forbidden by the spec; deny-list + HIBP enforcement runs server-side
 * via /auth/check-password and the register/reset/change handlers.
 *
 * Kept as an array (rather than a single boolean) so PasswordStrength
 * — which renders this as a checklist — keeps a stable shape across
 * the migration. /register/producer (out of scope for the MEH-306
 * sub-B PR) consumes this same array; the wholesale update tightens
 * its frontend floor 8 → 12 chars.
 */
export const passwordRules = [
  {
    id: "len",
    // MEH-3170: copy is forms.password.min_length in messages/*.json.
    labelKey: "min_length",
    labelValues: { min: PASSWORD_MIN_LENGTH },
    check: (p) => (p || "").length >= PASSWORD_MIN_LENGTH,
  },
];

export function passwordValid(password) {
  return passwordRules.every((rule) => rule.check(password));
}

/**
 * Email — basic shape check: one at sign, and a dot inside the part after it. Backend
 * re-validates with EmailStr. The dot is looked for apart from the pattern: one
 * pattern for both took 14 seconds on a long pasted text («a@....@»).
 */
export function validateEmail(email) {
  if (!email) return false;
  const typed = email.trim();
  return /^[^\s@]+@[^\s@]+$/.test(typed) && typed.slice(typed.indexOf("@") + 2, -1).includes(".");
}
