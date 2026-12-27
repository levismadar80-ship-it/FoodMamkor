// @ts-check
/**
 * Module:   submission-gate
 * Purpose:  Answer "may this business be sent for review, and if not, what is
 *           missing?" on the CLIENT, so the dashboard can disable the
 *           "שליחה לבדיקה" CTA and name the remaining items before the owner
 *           clicks and gets a 422.
 * Does NOT: decide anything. The SERVER is the authority
 *           (backend/app/services/submission_gate.py); this is an affordance,
 *           and POST /producers/me/submit-for-review re-checks every rule. A
 *           client that ignores the disabled button still gets 422 with the
 *           same codes. Does NOT compute profile completeness — that is
 *           lib/producer-completeness.js, which answers "how polished is
 *           this?" (and counts a tagline and opening hours, neither of which
 *           blocks submission).
 * Related:  backend/app/services/submission_gate.py (the authority — the code
 *           strings below are its contract, returned in
 *           `detail.params.missing`), components/producer/DraftSubmitBanner.jsx
 *           (the only consumer), lib/producer-points.js (the location rule this
 *           reuses rather than re-derives).
 * History:  MEH-2100 (creation).
 *
 * ON DUPLICATING THE BACKEND. This is a deliberate second implementation, and
 * the alternative was worse: the only way to know what is missing without one
 * is to POST and read the 422, which means the CTA is always enabled and the
 * owner discovers the gate by failing it. The duplication is bounded — a few
 * boolean rules, no copy. The code lists and their order are the server's,
 * read from the generated server-constants.json, and
 * __tests__/SubmissionGateParity.test.js fails when a named code below is not
 * on them or a code on them has no name here.
 */

import { producerPoints } from "./producer-points.js";
import { isDefaultDescription } from "./producer-completeness.js";
import { resolveStoreHours } from "./hours.js";
import SHARED from "@/lib/server-constants.json";

// The machine-readable codes. These MUST match
// backend/app/services/submission_gate.py — they cross the API boundary in
// `detail.params.missing`, so a mismatch means the dashboard cannot highlight
// what the server rejected.
export const MISSING_IMAGE = "image";
export const MISSING_PRODUCT = "product";
export const MISSING_CATEGORY = "category";
export const MISSING_LOCATION = "location";
// MEH-4467: how customers get what the business sells (declaresReceiving).
export const MISSING_RECEIVING = "receiving";
export const MISSING_PHONE_VERIFIED = "phone_verified";
// MEH-3660: the owner's email is confirmed — businesses only. GET
// /producers/me fills `owner_email_verified` (submission_gate
// .attach_owner_email_verified); absent → missing, fail-closed.
export const MISSING_EMAIL_VERIFIED = "email_verified";

// Canonical order — the order the owner reads her remaining items in. The
// server's SUBMISSION_REQUIREMENTS, read from the generated server-constants.json;
// __tests__/SubmissionGateParity.test.js holds the named codes above to it.
export const SUBMISSION_REQUIREMENTS = SHARED.submission_requirements;

// MEH-2460: an organizer (kind='organizer', ADR-036) sells nothing — no
// product / category / location requirement. Its page is a description and
// its events. Mirrors ORGANIZER_SUBMISSION_REQUIREMENTS in
// backend/app/services/submission_gate.py (parity: SubmissionGateParity.test.js).
export const ORGANIZER_MISSING_DESCRIPTION = "description";
export const ORGANIZER_MISSING_EVENT = "upcoming_event";

export const ORGANIZER_SUBMISSION_REQUIREMENTS = SHARED.organizer_submission_requirements;

/** True for an organizer row. One predicate for every branch on kind. */
export function isOrganizer(producer) {
  return producer?.kind === "organizer";
}

/**
 * MEH-4423 / MEH-4503: a workshop host's offering is her workshops; one that
 * is not rejected counts like a product (server: owner_experiences_count).
 * One predicate for the submit gate and the dashboard home's «menu» row.
 */
export function hasWorkshops(producer) {
  return (Number(producer?.owner_experiences_count) || 0) > 0;
}

/** MEH-4467: a host who sells workshops and has no product to point at. */
export function sellsOnlyWorkshops(producer) {
  const products = Number(producer?.products?.length ?? producer?.products_count) || 0;
  return hasWorkshops(producer) && products === 0;
}

function organizerMissingItems(producer) {
  const missing = [];
  if ((producer.images || []).length === 0) missing.push(MISSING_IMAGE);
  // Review #3711 F4: the STORY step's «אכתוב אחר כך» writes a placeholder
  // description — it is not a description, and it calls her «בית עסק».
  const description = (producer.description || "").trim();
  if (!description || isDefaultDescription(description)) {
    missing.push(ORGANIZER_MISSING_DESCRIPTION);
  }
  // GET /producers/me fills upcoming_events_count for organizers only
  // (submission_gate.attach_upcoming_events_count). Absent → 0 → missing:
  // fail-closed, same as every check here.
  if ((producer.upcoming_events_count ?? 0) < 1) missing.push(ORGANIZER_MISSING_EVENT);
  if (!producer.phone_verified) missing.push(MISSING_PHONE_VERIFIED);
  return missing;
}

/**
 * True for a business with no physical location that delivers. Exported so
 * the draft banner's "where do I fill this in" link (MEH-2327) follows the
 * SAME split this gate uses, instead of a second copy of the predicate.
 */
export function isDeliveryOnly(producer) {
  return producer?.has_physical_location === false && !!producer?.offers_delivery;
}

/**
 * True when the business has told us where it is.
 *
 * MEH-213: a delivery-only business intentionally has no lat/lng, so its
 * location signal is the delivery declaration instead — nationwide, or at
 * least one named city. Demanding coordinates from it would make submission
 * unreachable, which is the exact bug the backend test suite now pins.
 *
 * MEH-904 / MEH-1838: cities come from the `delivery_areas` ROWS. The flat
 * `delivery_cities` field is dead for registration-created producers and
 * reading it here would evaluate empty for every one of them.
 */
function hasLocation(producer) {
  // MEH-3977: sold only through other stores — the names are the signal.
  // MEH-4423 (T9): or a market stand — a market_stand location with a town
  // (submission_gate._has_location agrees).
  if (producer?.has_physical_location === false && !producer?.offers_delivery) {
    if ((producer?.partner_stores || []).some((name) => (name || "").trim())) return true;
    return (producer?.locations || []).some(
      (loc) => loc?.kind === "market_stand" && (loc?.city || "").trim(),
    );
  }
  if (isDeliveryOnly(producer)) return deliversSomewhere(producer);

  // Physical: a producer_locations row with usable coordinates — the only
  // source since MEH-1938 chunk 5a (the Producer.lat/lng fallback is gone on
  // both sides: producerPoints() here, submission_gate._has_location there).
  // Reused rather than re-derived so the two cannot drift.
  return producerPoints(producer).length > 0;
}

const deliversSomewhere = (producer) =>
  !!producer?.delivery_nationwide || (producer?.delivery_areas || []).some((area) => (area?.city || "").trim());

/**
 * MEH-4467: does the page say how customers get what the business sells?
 * The server's submission_gate.declares_receiving, case for case: both read
 * tests/fixtures/receiving_cases.json.
 */
export function declaresReceiving(producer) {
  if (isOrganizer(producer)) return true;
  if (producer?.offers_delivery && deliversSomewhere(producer)) return true;
  // A point that names no place tells nobody where to come.
  const names = (loc) => !!((loc?.city || "").trim() || (loc?.address || "").trim());
  const points = (producer?.locations || []).filter((loc) => loc?.kind === "pickup" || loc?.kind === "market_stand");
  if (points.some(names)) return true;
  if ((producer?.partner_stores || []).some((name) => (name || "").trim())) return true;
  const statesWhen = !!producer?.by_arrangement || !!resolveStoreHours(producer);
  if (producer?.has_physical_location !== false && statesWhen) return true;
  // A host who only holds workshops hands over no goods.
  return sellsOnlyWorkshops(producer);
}

/**
 * Where MISSING_RECEIVING is filled in (an anchor of the edit page). A business
 * not marked «בתיאום מראש» said at sign-up that customers come at fixed hours, so
 * it lacks the hours (pickup points are in the same place); one that ticked
 * delivery lacks the cities, on the delivery card.
 */
export function receivingAnchor(producer) {
  return producer?.offers_delivery ? "delivery" : "hours";
}

/**
 * The requirement codes this producer has NOT satisfied, in canonical order.
 * Empty array = ready to submit.
 *
 * Every check proves PRESENCE, never absence, so a field that failed to load
 * reads as missing rather than satisfied — the fail-closed direction. A false
 * "missing" costs one confused owner; a false "ready" costs an enabled button
 * that 422s.
 */
export function submissionMissingItems(producer) {
  if (!producer) return [...SUBMISSION_REQUIREMENTS];
  if (isOrganizer(producer)) return organizerMissingItems(producer);

  const missing = [];

  // MEH-799: `images` can be [] or null/undefined depending on how the row was
  // inserted — both mean "no photo".
  if ((producer.images || []).length === 0) missing.push(MISSING_IMAGE);

  // MEH-1238: one product, matching the checklist's CHECKLIST_PRODUCTS_MIN —
  // deliberately NOT badges.js PRODUCTS_MIN = 3, which is the auto-badge rule.
  // /producers/me joinloads the products relation, so the array is the
  // reliable source; products_count is a listing-serializer field defaulting
  // to 0 here and is only a fallback.
  const productCount = Array.isArray(producer.products)
    ? producer.products.length
    : (producer.products_count ?? 0);
  // MEH-4423: a workshop host's offering is her workshops (hasWorkshops).
  if (productCount < 1 && !hasWorkshops(producer)) missing.push(MISSING_PRODUCT);

  if ((producer.categories || []).length === 0) missing.push(MISSING_CATEGORY);

  const located = hasLocation(producer);
  if (!located) missing.push(MISSING_LOCATION);
  // With no place of its own, the location row already asks for the same thing.
  const askedAlready = producer.has_physical_location === false && !located;
  if (!askedAlready && !declaresReceiving(producer)) missing.push(MISSING_RECEIVING);

  // MEH-745: the WhatsApp number is the channel every customer contact runs
  // through. Read from the `phone_verified` column, NOT inferred from a status
  // value — the status this was once inferred from (`pending_whatsapp`) stopped
  // being reachable for a new registration under the draft machine and was
  // removed in MEH-2124; a status-based read would have reported every draft
  // as verified.
  if (!producer.phone_verified) missing.push(MISSING_PHONE_VERIFIED);

  if (producer.owner_email_verified !== true) missing.push(MISSING_EMAIL_VERIFIED);

  return missing;
}

