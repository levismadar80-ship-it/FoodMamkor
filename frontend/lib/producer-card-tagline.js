// @ts-check
import { TAGLINE_MAX } from "./business-text-limits.js";

/** The owner's published short description, only when it adds a new fact to the card.
 * Categories and place remain structured even when the display label changes.
 * @param {{ short_description?: string | null, name?: string | null, city?: string | null }} producer
 * @param {string | undefined} category
 */
export function producerCardTagline(producer, category) {
  const tagline = (producer.short_description ?? "").replace(/\s+/gu, " ").trim();
  const key = (value) => (value ?? "").normalize("NFKC")
    .toLowerCase().replace(/[\p{P}\p{S}\p{M}\s]/gu, "");
  const candidate = key(tagline);
  const alreadyShown = [producer.name, category, producer.city,
    [category, producer.city].filter(Boolean).join(" "),
    [producer.city, category].filter(Boolean).join(" ")];
  if (!candidate || alreadyShown.some((value) => key(value) === candidate)) return "";
  return tagline.length > TAGLINE_MAX ? tagline.slice(0, TAGLINE_MAX).trimEnd() + "…" : tagline;
}
