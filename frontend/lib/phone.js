// @ts-check
/**
 * Module:   phone
 * Purpose:  The one place in the frontend that takes a phone number apart.
 *           `marketNational` reads any notation of a number of this market
 *           (local «050-…», «+972…», «972…», «00972…», bare digits, with
 *           spaces, dashes or the direction marks a pasted number carries)
 *           and returns its national significant number. The helpers that
 *           build a wa.me number, an E.164 number or a local display form
 *           check it against a named rule of the market (MARKET.phone).
 * Does NOT: parse a foreign number. A number written with another calling
 *           code is not this market's, and every helper here treats it as
 *           such (null), as the server's local_digits does.
 *           Not libphonenumber-js: measured 08/12/2026 it adds 29.6 KB gzip
 *           (9.8 KB with Israel-only metadata) to every page with a WhatsApp
 *           button, for numbers the server already parses with libphonenumber.
 * Related:  backend/app/utils/phone.py (the server twin, MEH-4449),
 *           frontend/lib/site-region.js (MARKET.phone),
 *           tests/fixtures/phone-notations.json (one table both sides read).
 * History:  MEH-4465 (creation, 08/12/2026), parent MEH-4443.
 */
import { MARKET } from "@/lib/site-region";
import SHARED from "@/lib/server-constants.json";

const CODE = MARKET.phoneCountryCode;
const { trunkPrefix } = MARKET.phone;

/**
 * @typedef {"any" | "whatsapp" | "mobile" | "signup"} PhoneRule
 */

/** One compiled RegExp per rule; normalizePhone runs inside list renders. */
const RULES = /** @type {Record<PhoneRule, RegExp>} */ (
  Object.fromEntries(
    /** @type {PhoneRule[]} */ (["any", "whatsapp", "mobile", "signup"]).map((rule) => [
      rule,
      new RegExp(`^(?:${MARKET.phone[rule]})$`),
    ]),
  )
);

/** @param {PhoneRule} rule */
const ruleRe = (rule) => RULES[rule];

/**
 * The national significant number of a number of this market, digits only,
 * or null — for every row of tests/fixtures/phone-notations.json, the answer
 * the server's split_number gives (MEH-4449). Known differences outside it:
 * «+050…» (local here, None there), non-ASCII digits and letters (null here),
 * extensions (folded in here), a second leading 0 («00501234567»: national
 * «0501234567» here, None there). None of these meets a rule, so no helper's
 * output differs. «050-123-4567»,
 * «+972 50 123 4567», «00972501234567», «972501234567», «9720501234567» and
 * «501234567» all give «501234567».
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function marketNational(raw) {
  const text = String(raw ?? "").replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").trim();
  const digits = text.replace(/\D/g, "");
  const national = readNational(text, digits);
  // As the server: a national number shorter than this is a short code
  // («*2700») or noise.
  return national !== null && national.length >= MIN_NATIONAL_LEN ? national : null;
}

const MIN_NATIONAL_LEN = SHARED.phone_min_national_digits;

/** @param {string} national */
const dropTrunk = (national) =>
  trunkPrefix && national.startsWith(trunkPrefix) ? national.slice(trunkPrefix.length) : national;

/**
 * @param {string} text the input without direction marks
 * @param {string} digits its digits
 * @returns {string | null}
 */
function readNational(text, digits) {
  if (!digits) return null;
  const international = `00${CODE}`;
  if (digits.startsWith(international)) return dropTrunk(digits.slice(international.length));
  if (/^\(?\+/.test(text)) {  // «+972…», «(+972) …»
    if (digits.startsWith(CODE)) return dropTrunk(digits.slice(CODE.length));
    // «+050…»: a stray «+» before a local number. The server's parser says
    // None here, but its sign-up and order checks take it, and so did every
    // helper before MEH-4465, so it stays a local number (the one row
    // tests/fixtures/phone-notations.json leaves out on purpose).
    if (trunkPrefix && digits.startsWith(trunkPrefix)) return dropTrunk(digits);
    // A «+» in front of another calling code: a foreign number.
    return null;
  }
  if (digits.startsWith(CODE)) {
    // «972…» with no «+» is the calling code only when what follows is a
    // whole number of the market; «97234567» is 09-7234567 written without
    // its 0. libphonenumber decides it the same way, by length.
    const rest = dropTrunk(digits.slice(CODE.length));
    if (ruleRe("any").test(rest)) return rest;
  }
  return dropTrunk(digits);
}

/**
 * The national number when it meets `rule`, else null.
 * @param {string | null | undefined} raw
 * @param {PhoneRule} rule
 */
export function nationalFor(raw, rule) {
  const national = marketNational(raw);
  return national && ruleRe(rule).test(national) ? national : null;
}

/**
 * Calling code + national number, digits only («972501234567»), when the
 * number meets `rule`; "" otherwise.
 * @param {string | null | undefined} raw
 * @param {PhoneRule} rule
 */
export function internationalDigits(raw, rule) {
  const national = nationalFor(raw, rule);
  return national ? CODE + national : "";
}

/**
 * A mobile of this market as people read it at home («050-123-4567»), or null.
 * @param {string | null | undefined} raw
 */
export function localMobile(raw) {
  const national = nationalFor(raw, "mobile");
  if (!national) return null;
  const parts = [];
  let at = 0;
  for (const size of MARKET.phone.localGroups) {
    parts.push(national.slice(at, at + size));
    at += size;
  }
  parts[0] = trunkPrefix + parts[0];
  return parts.join("-");
}
