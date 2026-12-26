// @ts-check
/**
 * Frontend utility helpers — keep small, pure, and side-effect-free.
 * More specialized utilities live in their own files (see `validators.js`
 * for form validators, `cloudinary.js` for image URL builders, etc).
 */
import { internationalDigits } from "@/lib/phone";  // MEH-4465
import { MARKET } from "@/lib/site-region";  // MEH-4468

import { numberFormat } from "./intl-cache.js";

/**
 * Build a WhatsApp direct-message URL for a normalised phone number.
 * ONE form, every environment: `wa.me`.
 *
 * MEH-2189, ruling ב' (02/09): this used to branch on
 * `matchMedia("(hover: hover) and (pointer: fine)")` and hand desktop a
 * `web.whatsapp.com/send` URL — the MEH-152 optimisation against a
 * wa.me dead-end on desktop browsers with no app installed.
 *
 * That branch had already stopped working, and the measurement is why it
 * went rather than being repaired: the SSR HTML always carries wa.me, and
 * the rewrite only lands if hydration runs before the click. Sampled 20
 * desktop loads of a live page, the href switched to web.whatsapp.com in
 * **7 of 20**, never later than +1.5s — so ~65% of desktop visitors were
 * already being handed wa.me, and no interstitial or redirect loop has
 * ever been reported. React does not repair an attribute mismatch, so the
 * branch could not be made reliable without a hook and a visible href
 * flash across seven call sites; that bought determinism for a failure
 * mode the data says is not occurring.
 *
 * Keep it one form. If a genuine desktop loop is ever observed (an actual
 * loop, not WhatsApp's ordinary interstitial), the revert is this function.
 *
 * @param {string} phone — normalised digits (output of normalizePhone)
 * @param {string} [text] - pre-filled message text (plain, not encoded)
 */
export function getWhatsAppHref(phone, text = "") {
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

/**
 * MEH-3603: a wa.me link with NO prefilled text — a chat with `phone`, or,
 * with no phone, WhatsApp itself. The one other wa.me form the site uses;
 * scripts/checks/whatsapp-link-owner-guard.sh fails a wa.me built anywhere else.
 *
 * @param {string} [phone] - normalised digits, or "" to just open WhatsApp
 */
export function getWhatsAppChatHref(phone = "") {
  return `https://wa.me/${phone}`;
}

/**
 * MEH-1525: tag a business's own outbound website URL with the referral
 * params GA4 maps to its "Referral" channel, so the business owner sees
 * traffic from mehamakor in her own analytics — the cross-domain side of
 * source-marking (the WhatsApp side is MEH-1524). Pure + synchronous, no
 * side effects. Apply ONLY to a business's own website URL — never to a
 * social profile, an external_order link, or the JSON-LD canonical URL.
 *
 * Contract:
 *  - Parse with `new URL()`. If it throws, prepend "https://" and retry
 *    once; if it still throws, return `rawUrl` UNCHANGED — never emit a
 *    broken href.
 *  - Preserve every existing query param (URLSearchParams, no string
 *    concatenation) and the hash fragment (params land before the hash).
 *  - If `utm_source` is ALREADY present, return `rawUrl` UNCHANGED — the
 *    business set it deliberately; do not overwrite.
 *
 * @param {string} rawUrl — the business website URL (scheme optional)
 * @returns {string} the tagged URL, or `rawUrl` unchanged on any failure
 */
export function withReferralParams(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") return rawUrl;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    try {
      url = new URL(`https://${rawUrl}`);
    } catch {
      return rawUrl;
    }
  }
  // Business set utm_source deliberately — leave their URL untouched.
  if (url.searchParams.has("utm_source")) return rawUrl;
  url.searchParams.set("utm_source", "mehamakor");
  url.searchParams.set("utm_medium", "referral");
  return url.toString();
}

/**
 * Normalize an Israeli phone number into the exact format that WhatsApp's
 * `wa.me` deep-link expects: a contiguous digit string with NO `+`, NO
 * spaces, NO dashes, NO parentheses, NO dots, NO other punctuation.
 *
 * Before this helper existed, at least 4 call sites (`ProducerCard.jsx`,
 * `MapComponent.jsx`, `ProducerDetail.jsx`, `WhatsAppButton.jsx`) each
 * rolled their own version of this logic with subtly-different bugs —
 * most famously an order-of-operations bug where
 *   `phone.replace(/^0/, "972").replace(/[-\s]/g, "")`
 * fails on inputs with a leading space (` 0501234567`) because the `^0`
 * regex doesn't match when position 0 is a space. Extracting and
 * hardening the logic eliminates that whole class of bug.
 *
 * Rules (MEH-4465: lib/phone.js `marketNational`, the server's split_number):
 *   1. Drop everything but digits (and the direction marks of a pasted number).
 *   2. Read «00972…», «972…» (with or without «+»), «0…» and bare digits as a
 *      number of the market; a «+» with another calling code is foreign → "".
 *   3. Keep it only when the national number meets the market's «whatsapp»
 *      rule (MARKET.phone.whatsapp; Israel: 9 digits from 5 to 9).
 *
 * Output examples:
 *   normalizePhone("052-123-4567")     → "972521234567"
 *   normalizePhone("+972501234567")    → "972501234567"
 *   normalizePhone("(050) 123-4567")   → "972501234567"
 *   normalizePhone("0501234567")       → "972501234567"
 *   normalizePhone("972501234567")     → "972501234567"
 *   normalizePhone(" 0501234567 ")     → "972501234567"   (no order bug)
 *   normalizePhone("050.123.4567")     → "972501234567"
 *   normalizePhone("00972501234567")   → "972501234567"   (MEH-4465; was "")
 *   normalizePhone("501234567")        → "972501234567"   (MEH-4465; was "")
 *   normalizePhone("")                 → ""
 *   normalizePhone(null)               → ""
 *
 * Usage:
 *   const url = `https://wa.me/${normalizePhone(producer.phone)}?text=${encoded}`;
 *
 * Guard empty-input with:
 *   const num = normalizePhone(producer.phone);
 *   if (!num) return null;
 *
 * @param {string | null | undefined} phone — raw phone in any reasonable format
 * @returns {string} digits-only string ready for `wa.me`, or "" if input was empty
 */
export function normalizePhone(phone) {
  // MEH-4465: read by lib/phone.js against the market's «whatsapp» rule.
  return internationalDigits(phone, "whatsapp");
}

/**
 * MEH-3638: an Israeli phone (mobile OR landline) in E.164 — "+972…" — for
 * schema.org `telephone`, where Google asks for the international form.
 * Unlike normalizePhone (mobile-only, for wa.me) this keeps 02/03/04/08/09
 * landlines and 07x numbers. Anything that is not 9–10 local digits is
 * returned unchanged rather than guessed at.
 */
export function toE164Phone(phone) {
  if (!phone) return "";
  // MEH-4465: read by lib/phone.js against the market's «any» rule.
  const digits = internationalDigits(phone, "any");
  return digits ? `+${digits}` : String(phone).trim();
}

/**
 * The digits of a sum: «1,840» and «71.20», never «1840» or «71.2».
 * @param {number} shekels
 */
export function sumDigits(shekels) {
  const whole = Number.isInteger(Math.round(shekels * 100) / 100);
  return numberFormat(MARKET.locale, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(shekels);
}

/**
 * MEH-1140: single canonical shekel price format for every display surface.
 *
 * Canon (DECIDED in the ticket — do not re-litigate per surface):
 *   formatPrice(35)                       → "35₪"        (amount then shekel, no space)
 *   formatPrice(35, { unit: "יחידה" })    → "35₪ / יחידה"
 *   formatPrice(0)                        → "0₪"          (gift/free semantics stay at
 *                                                          the call site — e.g. events
 *                                                          gate price===0 → "free" label
 *                                                          BEFORE calling this)
 *   formatPrice(null | undefined | "")    → null           (caller renders nothing)
 *   formatPrice(1234.5)                   → "1,234.50₪"    (he-IL grouping, two digits of agorot or none)
 *
 * No call site forces a direction on it: ₪ sits on the same side of the number
 * everywhere (24/12, __tests__/PriceDirectionGuard.test.js).
 * Free-text DB labels (producers.price_range / products.price_range) are DATA, not
 * formatting — never routed through here, except a label that is only a number
 * or a number range, which priceLabelText() hands over (MEH-3076).
 *
 * @param {number|string|null|undefined} amount
 * A «from» price («מ-35₪») is copy, not formatting: it lives in the messages
 * of the surface that shows it (the old `from` option had no caller, MEH-3158).
 *
 * @param {{ unit?: string|null }} [opts]
 * @returns {string|null}
 */
export function formatPrice(amount, { unit = null } = {}) {
  if (amount == null || amount === "") return null;
  const n = Number(amount);
  if (Number.isNaN(n)) return null;
  // MEH-4468: the market's grouping and sign. MEH-3816 (21/12): a no-break
  // space before the sign, the CLDR he-IL form Intl prints («1,234.50 ₪»), so
  // the copy in messages/he.json and this helper write one price form and the
  // two never split across lines.
  const digits = sumDigits(n);
  const base = `${digits}\u00A0${MARKET.currencySymbol}`;
  return unit ? `${base} / ${unit}` : base;
}

/**
 * PR #3971: a free-text price label ("מ-₪30", "45₪/ק״ג") counts as a price
 * only when it carries a digit. "₪₪" (a price-level, not a price) or "—"
 * is not something a buyer can read as a price, so it renders nothing.
 */
export function isPriceLabel(label) {
  return typeof label === "string" && /\d/.test(label);
}

/**
 * MEH-3076: a free-text price label that is ONLY a number or a number range
 * («380», «30-45») gets the shekel sign the canon gives a numeric price
 * («380 ₪», «30–45 ₪»). Anything with words or a sign of its own («מ-30₪»,
 * «45₪/ק״ג») is data and passes through untouched (MEH-1140).
 * @param {string | null | undefined} label
 * @returns {string | null | undefined}
 */
export function priceLabelText(label) {
  if (typeof label !== "string") return label;
  // Split first, then test each side with a flat pattern: one regex for the
  // whole range nests quantifiers (security/detect-unsafe-regex).
  const parts = label.split(/[-–]/).map((part) => part.trim());
  if (parts.length > 2 || !parts.every((part) => PLAIN_NUMBER.test(part))) return label;
  return formatPriceRange(parts[0], parts[1] ?? null);
}

const DIGITS = /^\d+$/;
/** «380» or «12.5» — digits, at most one decimal point. */
const PLAIN_NUMBER = {
  test: (part) => {
    const [whole, fraction, ...rest] = part.split(".");
    return rest.length === 0 && DIGITS.test(whole) && (fraction === undefined || DIGITS.test(fraction));
  },
};

/**
 * MEH-1140: min–max range in the same canon: "35–60 ₪", one ₪ after both
 * numbers (24/12/2026, as the shops write it). The numbers are an LTR isolate:
 * in a Hebrew line the dash between them would draw them as «60–35».
 * min only → "35₪" · both equal → "35₪" · neither → null.
 */
export function formatPriceRange(min, max) {
  const lo = formatPrice(min);
  const hi = formatPrice(max);
  const digits = (/** @type {string} */ price) => price.split("\u00A0")[0];
  if (lo && hi && lo !== hi) return `\u2066${digits(lo)}–${digits(hi)}\u2069\u00A0${MARKET.currencySymbol}`;
  return lo || hi;
}
