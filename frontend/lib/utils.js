// @ts-check
/**
 * Frontend utility helpers — keep small, pure, and side-effect-free.
 * More specialized utilities live in their own files (see `validators.js`
 * for form validators, `cloudinary.js` for image URL builders, etc).
 */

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
 * Rules:
 *   1. Strip every non-digit character. Spaces, dashes, parens, dots,
 *      letters, stray `+` signs — all gone. This is deliberately more
 *      aggressive than the task file's "spaces, dashes, parentheses"
 *      wording, because real user input includes all of those.
 *   2. If the resulting digits start with `0` (Israeli local format),
 *      replace that leading `0` with `972` (Israel's country code).
 *   3. Otherwise return the digits as-is. This handles input that
 *      already started with `+972...` (where step 1 dropped the `+`
 *      and left `972...`) and the already-normalized case.
 *
 * Output examples:
 *   normalizePhone("052-123-4567")     → "972521234567"
 *   normalizePhone("+972501234567")    → "972501234567"
 *   normalizePhone("(050) 123-4567")   → "972501234567"
 *   normalizePhone("0501234567")       → "972501234567"
 *   normalizePhone("972501234567")     → "972501234567"
 *   normalizePhone(" 0501234567 ")     → "972501234567"   (no order bug)
 *   normalizePhone("050.123.4567")     → "972501234567"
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
  if (!phone) return "";
  // Step 1: strip all non-digit characters in one pass.
  const digits = String(phone).replace(/\D/g, "");
  // Step 2: Israeli local format (leading 0) → international.
  const normalized = digits.startsWith("0") ? "972" + digits.slice(1) : digits;
  // Step 3: validate Israeli mobile — must be 972 + prefix [5-9] + 8 digits.
  // Rejects truncated/extra digits (e.g. "9725012345678" has 13 digits → invalid).
  if (!/^972[5-9]\d{8}$/.test(normalized)) return "";
  return normalized;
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
  const digits = String(phone).replace(/\D/g, "");
  const local = digits.startsWith("972") ? digits.slice(3) : digits.replace(/^0/, "");
  if (!/^[2-9]\d{7,8}$/.test(local)) return String(phone).trim();
  return `+972${local}`;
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
 *   formatPrice(1234.5)                   → "1,234.5₪"     (he-IL grouping, ≤2 decimals)
 *
 * dir="ltr" wrapping stays at the call site where the surface already does it
 * (the ₪ is a bidi European Terminator, so "35₪" holds together either way).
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
  const digits = n.toLocaleString("he-IL", { maximumFractionDigits: 2 });
  const base = `${digits}₪`;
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
 * («380₪», «30₪–45₪»). Anything with words or a sign of its own («מ-30₪»,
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
 * MEH-1140: min–max range in the same canon: "35₪–60₪".
 * min only → "35₪" · both equal → "35₪" · neither → null.
 */
export function formatPriceRange(min, max) {
  const lo = formatPrice(min);
  const hi = formatPrice(max);
  if (lo && hi && lo !== hi) return `${lo}–${hi}`;
  return lo || hi;
}
