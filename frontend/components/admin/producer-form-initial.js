// @ts-check

/**
 * Module:   producer-form-initial
 * Purpose:  Turn the admin producer payload (GET /admin/producers/{id}) into
 *           ProducerForm's field state and its page-open seed, so the edit
 *           form's FIRST render already holds the business.
 * Does NOT: read or save anything (ProducerForm.jsx does both).
 * Related:  components/admin/ProducerForm.jsx (the useState initialisers and
 *           the effect that refills the form when `initial` changes).
 * History:  MEH-4208 · MEH-4047 · MEH-3872 (creation): the form used to draw
 *           empty and fill itself from an effect one render later, so the
 *           licence block, the photo grid, the hours and the buttons appeared
 *           under the fields at once (CLS 0.26 on a phone, load guard). The
 *           mapping moved here unchanged so useState can start from it.
 */
import { deriveAvailability } from "@/lib/availability";

export const EMPTY_PRODUCER_FORM = {
  name: "",
  contact_name: "",
  opening_hours: "",
  phone: "",
  instagram: "",
  website: "",
  whatsapp_group: "",
  // MEH-17
  primary_contact_method: "whatsapp",
  contact_email: "",
  // MEH-296 3d
  facebook: "",
  tiktok: "",
  external_order_form: "",
  reservation_url: "", // MEH-4564
  city: "",
  lat: "",
  lng: "",
  slug: "",
  // MEH-1490: admin-only Google Maps Place ID mapping (live-fetch trust line).
  google_place_id: "",
  description: "",
  short_description: "",
  // MEH-3338: «מאחורי העסק» — the owner's line and photo.
  owner_bio: "",
  owner_photo_url: null, logo_url: null, // MEH-3611: the logo
  // MEH-3339: optional second number + label (text line; CTAs stay on phone).
  secondary_phone: "",
  secondary_phone_label: "",
  top_product_name: "",
  price_range: "",
  // MEH-1541: self-reported founding year → the public "מאז {שנה}" masthead line.
  established_year: "",
  category_ids: [],
  // MEH-2521: has_delivery, kosher and organic_certified are gone from this
  // form. None of the three reached any public surface any more (delivery is
  // derived from the delivery areas, kosher only from VERIFIED kashrut —
  // MEH-986 — and the organic badge was removed by MEH-1259), so a control
  // here only told the admin she was setting something she was not. The
  // columns stay; the payload simply omits the keys, and the admin PUT is
  // exclude_unset, so an edit never clears a stored value.
  grass_fed: false,
  // MEH-2699: owner-declared «עסק של מילואימניקים». The admin sees it and can
  // correct a false claim; `...initial` seeds it on edit.
  reservist_owned: false,
  // MEH-1508 ch2: business-level dietary scope (admin cross-check selects).
  // `...initial` overrides these from ProducerAdminOut on edit; defaults here
  // cover the admin-create path.
  vegan_scope: "unknown",
  vegetarian_scope: "unknown",
  gluten_free_facility: "unknown",
  // MEH-293: dietary flags (gluten_free / vegan / lactose_free) moved to per-product.
  // MEH-766 ch3: is_verified removed — verification is the doc-grant flow, not a form toggle.
  // MEH-18
  is_recommended: false,
  // MEH-2274 (MEH-1494 chunk B, frontend half): the editor's reason for the
  // pick. "" and not null for the same reason as the date fields below — a
  // controlled textarea must never flip to uncontrolled — and the submit path
  // converts "" back to null so an admin can CLEAR a note she wrote.
  recommended_note: "",
  // MEH-530: admin form persists raw value; backend enforces conditional-
  // required guard on category-license pairing.
  producer_license_number: "",
  // MEH-2072: licence expiry read off the document. "" (not null) so the
  // controlled date input never flips to uncontrolled — same idiom as
  // vacation_until below; the submit path converts "" back to null.
  license_expires_at: "",
  // MEH-1287 chunk B: editorial seasonal mark. "" = not marked.
  in_season_until: "",
  admin_notes: "",
  images: [],
  // MEH-213 — location mode
  has_physical_location: true,
  by_arrangement: false, // MEH-2447
  offers_delivery: false,
  delivery_nationwide: false,
  delivery_cities: [],
  // MEH-1255: nationwide exclusion list ("לכל הארץ חוץ מ:").
  delivery_excluded_cities: [],
  // MEH-3977: create only — on the edit page DeliveryCard owns it.
  partner_stores: [],
  sells_at_markets: false, // MEH-4423: «דוכן בשוק»
  market_stands: [], // MEH-4423: the stands, on create only
  // MEH-291 — unified 4-state availability. Backend dual-writes to legacy
  // availability_status during the 7-day overlap; Phase 4 drops the legacy.
  availability_state: "accepting_orders",
  vacation_until: "",
  opening_date: "", // MEH-4571
};

/** @param {any} initial */
function primaryLocationOf(initial) {
  // MEH-1938 chunk 5a (4b-ii, reduced per the Q1 ruling): the pin prefills
  // from the PRIMARY producer_locations row, not from Producer.lat/lng —
  // the row is where the admin's save lands anyway (MEH-2059 routes the
  // lat/lng this form still submits into upsert_primary_branch_location).
  // No fallback to the columns on purpose: they are dropped in chunk 5b.
  return initial.locations?.find((loc) => loc?.is_primary === true) ?? null;
}

/**
 * The page-open values of the fields another editor can change while the form
 * is open (MEH-3333).
 * @param {any} initial
 */
export function seedFromInitial(initial) {
  const primaryLocation = primaryLocationOf(initial);
  // MEH-3333: what the page loaded, so an edit save can tell a field the
  // admin changed from one she never touched (`changedOnly` in ProducerForm.jsx).
  return {
    city: initial.city ?? "",
    lat: primaryLocation?.lat ?? "",
    lng: primaryLocation?.lng ?? "",
    // MEH-3338: the owner edits these in her dashboard too.
    owner_bio: initial.owner_bio ?? "",
    owner_photo_url: initial.owner_photo_url ?? "", logo_url: initial.logo_url ?? "", // MEH-3611
    instagram: initial.instagram ?? "", // MEH-4467
    // MEH-3339: owner-editable in her contact card too.
    secondary_phone: initial.secondary_phone ?? "",
    secondary_phone_label: initial.secondary_phone_label ?? "",
  };
}

/**
 * The form's field state for one business.
 * @param {any} initial
 */
export function formFromInitial(initial) {
  const primaryLocation = primaryLocationOf(initial);
  return {
    ...EMPTY_PRODUCER_FORM,
    ...initial,
    lat: primaryLocation?.lat ?? "",
    lng: primaryLocation?.lng ?? "",
    slug: initial.slug ?? "",
    // MEH-1490: pre-fill the mapping so an unrelated admin save can't wipe it.
    google_place_id: initial.google_place_id ?? "",
    category_ids: initial.categories?.map((c) => c.id) ?? [],
    images: initial.images ?? [],
    // MEH-530: GET /admin/producers/{id} returns ProducerAdminOut, which
    // exposes the raw producer_license_number; null becomes "".
    //
    // MEH-2072: that route did not exist when this comment was written —
    // the edit page called the PUBLIC `/producers/{id}` and got 405 on the
    // admin one. So every admin-only field below hydrated as "" and this
    // form wrote the blanks back on save. The comment described the correct
    // design and the code did something else; the route now exists and the
    // page calls it. Do not point the edit page back at the public shape.
    producer_license_number: initial.producer_license_number ?? "",
    // MEH-2072: same ProducerAdminOut payload, admin-only like the number
    // above. Already an ISO "YYYY-MM-DD" string (the column is DATE), which
    // is exactly what <input type="date"> wants — no formatting needed.
    license_expires_at: initial.license_expires_at ?? "",
    in_season_until: initial.in_season_until ?? "",
    // MEH-2274: read the note back after a save. Before this the admin
    // could write it (the backend accepted it since #3446) and never see
    // it again, which is the half-feature the card exists to close.
    recommended_note: initial.recommended_note ?? "",
    contact_name: initial.contact_name ?? "",
    whatsapp_group: initial.whatsapp_group ?? "",
    // MEH-17
    primary_contact_method: initial.primary_contact_method ?? "whatsapp",
    contact_email: initial.contact_email ?? "",
    // MEH-296 3d
    facebook: initial.facebook ?? "",
    tiktok: initial.tiktok ?? "",
    external_order_form: initial.external_order_form ?? "",
    reservation_url: initial.reservation_url ?? "",
    short_description: initial.short_description ?? "",
    owner_bio: initial.owner_bio ?? "",
    secondary_phone: initial.secondary_phone ?? "",
    secondary_phone_label: initial.secondary_phone_label ?? "",
    owner_photo_url: initial.owner_photo_url ?? null, logo_url: initial.logo_url ?? null, // MEH-3611
    top_product_name: initial.top_product_name ?? "",
    price_range: initial.price_range ?? "",
    // MEH-1541: null → "" so the number input stays controlled + empty.
    established_year: initial.established_year ?? "",
    admin_notes: initial.admin_notes ?? "",
    opening_hours: initial.opening_hours ?? "",
    // MEH-213 — location mode
    has_physical_location: initial.has_physical_location ?? true,
    by_arrangement: initial.by_arrangement ?? false,
    offers_delivery: initial.offers_delivery ?? false,
    delivery_nationwide: initial.delivery_nationwide ?? false,
    // MEH-903 A: the single cities input is populated from the delivery_areas
    // relation (the store), not the legacy delivery_cities column.
    delivery_cities: initial.delivery_areas?.map((d) => d.city).filter(Boolean) ?? [],
    // MEH-1255: nationwide exclusion list.
    delivery_excluded_cities: initial.delivery_excluded_cities ?? [],
    // MEH-291 — unified 4-state availability (with legacy fallback during overlap).
    // MEH-1854 — this chain was the most complete of the four and became
    // the shared helper; it now calls it rather than restating it.
    availability_state: deriveAvailability(initial),
    vacation_until: initial.vacation_until ?? "",
    opening_date: initial.opening_date ?? "", // MEH-4571
   };
}
