// @ts-check
/**
 * The one path to a business page.
 *
 * Two public routes reach a business, and each takes a different key:
 *   - `/{slug}`          → app/[locale]/[slug]      (the slug, Hebrew or Latin)
 *   - `/producer/{id}`   → app/[locale]/producer/[id] (the UUID ONLY — it
 *     calls GET /producers/{id}, which answers 422 for anything that is not a
 *     UUID, and the page turns that into «בית העסק הזה לא נמצא»)
 *
 * So `/producer/${slug}` is always a dead link. That is exactly what the
 * surprise-bag row shipped with (`/producer/${producer.slug || producer.id}`)
 * — every bag on staging opened the not-found page. Build the path here and
 * nowhere else; the ESLint rule `structural/producer-path-owner`
 * (eslint-rules/structural.mjs, MEH-3531) fails a hand-written
 * `/producer/${…slug…}`.
 *
 * A market organizer (`kind: "organizer"`) has no business page: both routes
 * above answer 404 for her. Her page is `/organizers/{slug}` (MEH-4503), so
 * a caller that passes `kind` gets that, or null when she has no slug yet.
 *
 * @param {{ slug?: string|null, id?: string|number|null, kind?: string|null }} producer
 * @param {string} [hash] optional section anchor, without the `#`
 * @returns {string|null} null when neither key is present
 */
export function producerPath(producer, hash) {
  if (!producer) return null;
  if (producer.kind === "organizer") {
    return producer.slug ? `/organizers/${producer.slug}` : null;
  }
  const base = producer.slug
    ? `/${producer.slug}`
    : producer.id
      ? `/producer/${producer.id}`
      : null;
  if (!base) return null;
  return hash ? `${base}#${hash}` : base;
}

/** The id of the business page's surprise-bag section (RescueSection). */
export const RESCUE_SECTION_ID = "section-rescue";

/**
 * A surprise bag's own page (MEH-3586). Lists and cards open the bag here,
 * the way Too Good To Go opens a bag before its store; the business page
 * still carries the bag block for someone already there.
 *
 * @param {{ id?: unknown, [key: string]: unknown } | null | undefined} offer
 * @returns {string|null}
 */
export function rescueOfferPath(offer) {
  return offer?.id ? `/rescue/${offer.id}` : null;
}
