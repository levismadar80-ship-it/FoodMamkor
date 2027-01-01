// @ts-check
// Single source of truth for the producer-completeness check used by the
// admin producers list. Extracted into its own module so it can be unit
// tested without spinning up React.
//
// Returns the list of missing fields (for the tooltip) and a priority bucket:
//   red    — blocks the producer from working at all (no map / no contact)
//   yellow — visible but incomplete
//   green  — every required field is filled

// MEH-1938 chunk 3: reads through producerPoints() instead of Producer.lat/lng
// directly, so a producer whose only coordinates live in a producer_locations
// row counts as having coords. Chunk 5a removed producerPoints()'s fallback to
// Producer.lat/lng, so the rows are now the ONLY source: coordinates that live
// solely in the columns no longer count, here or on the map.
import { producerPoints } from "./producer-points.js";
// MEH-2142: the same resolver the public page uses, so "does she have hours?"
// and "which hours do we show?" cannot answer differently. Reading the column
// alone here would mark every business whose hours live on her primary
// location row as permanently missing them.
import { resolveStoreHours } from "./hours.js";
import SHARED from "@/lib/server-form-constants.json";

// MEH-831: the field ids this heuristic emits in `missing`; ProfileCompletenessCard
// and the admin badge import them rather than restating them.
// MEH-2760: these used to be Hebrew labels that doubled as ids, so the admin
// tooltip read Hebrew in every locale. They are slugs now; the words are
// `dashboard.producer.completeness.fields.<slug>` in messages/{he,en}.json.
export const COMPLETENESS_FIELDS = {
  city: "city",
  coords: "coords",
  delivery: "delivery",
  contact: "contact",
  category: "category",
  image: "image",
  short_desc: "short_desc",
  hours: "hours",
};

// MEH-1173: the MEH-532 seed description, written at registration from the
// localized i18n value at auth.register.producer.default_description (he + en,
// RegisterProducerClient.jsx). A description still equal to the seed is a
// placeholder, not a real description — so it counts as MISSING here and in the
// edit-tab summary. This module is React-free and cannot call t(), so it reads
// the server gate's DEFAULT_PRODUCER_DESCRIPTIONS (services/submission_gate.py)
// from the generated server-form-constants.json — one list for both gates.
export const DEFAULT_PRODUCER_DESCRIPTIONS = SHARED.default_producer_descriptions;

export function isDefaultDescription(text) {
  return DEFAULT_PRODUCER_DESCRIPTIONS.includes((text || "").trim());
}

export function producerCompleteness(p) {
  const missing = [];
  const isDeliveryOnly = p.has_physical_location === false && p.offers_delivery;
  // MEH-3977: no place and no delivery, sold through other stores — no
  // coordinates and no store hours to ask for (submission-gate.js agrees).
  // MEH-4423: or at a market stand — the stands' town is the signal, and the
  // pin, when there is one, is the town's centre.
  const noPlace = p.has_physical_location === false
    && (p.offers_delivery || (p.partner_stores?.length ?? 0) > 0 || !!p.sells_at_markets);
  // MEH-1938 chunk 3 / 5a: true when the producer has a usable point in a
  // producer_locations row — the only source since chunk 5a.
  const hasCoords = producerPoints(p).length > 0;

  if (!p.city) missing.push(COMPLETENESS_FIELDS.city);

  // MEH-213: delivery-only producers intentionally have no lat/lng.
  // Flag missing coords only when there IS a physical location.
  if (!noPlace && !hasCoords) {
    missing.push(COMPLETENESS_FIELDS.coords);
  }

  // MEH-213: delivery-only — require either nationwide flag or at least one city.
  // MEH-904: cities are derived from the delivery_areas relation (the only
  // path the registration writer populates — the flat
  // delivery_cities column is empty for any registration-created producer).
  const deliveryCities = [...new Set(
    (p.delivery_areas || []).map((da) => da.city).filter(Boolean),
  )];
  if (isDeliveryOnly && !p.delivery_nationwide && deliveryCities.length === 0) {
    missing.push(COMPLETENESS_FIELDS.delivery);
  }

  const noContact = !p.phone && !p.instagram;
  if (noContact) missing.push(COMPLETENESS_FIELDS.contact);
  if (!p.categories || p.categories.length === 0) missing.push(COMPLETENESS_FIELDS.category);
  if (!p.images || p.images.length === 0) missing.push(COMPLETENESS_FIELDS.image);

  // MEH-1002: short_desc = the public description surface. Both fields render
  // to customers — the tagline (short_description: ProducerCard.jsx:208,
  // ProducerHeader.jsx:81) and the long story (description:
  // ProducerSections.jsx:77) — so either one filled satisfies the check.
  // MEH-1173: the MEH-532 seed description does NOT count — it's a placeholder,
  // so a producer who never wrote a real description still reads as missing.
  // Yellow-tier only: never part of redCondition below.
  const hasRealDescription =
    !!(p.description || "").trim() && !isDefaultDescription(p.description);
  const noDescription = !(p.short_description || "").trim() && !hasRealDescription;
  if (noDescription) missing.push(COMPLETENESS_FIELDS.short_desc);

  // MEH-1884: opening_hours is the visibility currency — it feeds the
  // LocalBusiness JSON-LD `openingHoursSpecification` (lib/seo.js:288-291) and
  // the open-now surfaces — but nothing told the owner it was missing. Counted
  // here so the dashboard completeness card (page.js:338 gate) and the admin
  // tooltip both surface it.
  // Yellow-tier only: never part of redCondition below — a business with no
  // hours is still findable and contactable, which is what red is reserved for.
  // DO NOT add order_window here: it is a per-cycle ordering window, not a
  // standing profile field, so an owner who runs no order cycles would read as
  // permanently incomplete. Deliberately excluded (MEH-1884).
  //
  // MEH-2142: resolved, not read off the column. Store hours became a
  // per-location fact; a business that filled them in on her primary location
  // HAS hours, and the old check would have kept telling her she did not —
  // while pointing at an editor this change removed.
  // MEH-2447: an owner who answered «בתיאום מראש» is not asked to invent hours.
  // MEH-4467: no place for visitors → no visitor hours to ask for, whether she
  // ships (T6, delivery hours live in the order settings) or not (MEH-3977).
  // Asking anyway left a row she could never complete: HoursCard has no
  // location to hang the hours on.
  const noHours = !resolveStoreHours(p) && !p.by_arrangement
    && p.has_physical_location !== false;
  if (noHours) missing.push(COMPLETENESS_FIELDS.hours);

  let priority = "green";
  const redCondition = !p.city
    || (!noPlace && !hasCoords)
    || noContact;
  if (redCondition) {
    priority = "red";
  } else if (missing.length > 0) {
    priority = "yellow";
  }
  return { missing, priority };
}
