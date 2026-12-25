// @ts-check
// A compact card label is not the owner’s editable description limit.
const CARD_TAGLINE_MAX = 32;

/** Does this text say something the card does not already show?
 * @param {string} text
 * @param {{ name?: string | null, city?: string | null }} producer
 * @param {string | undefined} category
 */
export function addsCardFact(text, producer, category) {
  const key = (value) => (value ?? "").normalize("NFKC")
    .toLowerCase().replace(/[\p{P}\p{S}\p{M}\s]/gu, "");
  const candidate = key(text);
  const alreadyShown = [producer.name, category, producer.city,
    [category, producer.city].filter(Boolean).join(" "),
    [producer.city, category].filter(Boolean).join(" ")];
  return candidate !== "" && !alreadyShown.some((value) => key(value) === candidate);
}

/** The owner's published short description, only when it adds a new fact to the card.
 * Categories and place remain structured even when the display label changes.
 * @param {{ short_description?: string | null, name?: string | null, city?: string | null }} producer
 * @param {string | undefined} category
 */
export function producerCardTagline(producer, category) {
  const tagline = (producer.short_description ?? "").replace(/\s+/gu, " ").trim();
  if (!addsCardFact(tagline, producer, category)) return "";
  // Use an intact category (and place), not an arbitrary fragment of longer copy.
  return [...tagline].length <= CARD_TAGLINE_MAX ? tagline : "";
}
