// @ts-check
import { z } from "zod";

// Producer from API — lat/lng can be null in the DB (producers registered
// without geocoding). Marked optional/nullable so the schema doesn't reject
// them outright; callers (marker creation, flyTo) guard against null/NaN
// before use.
//
// MEH-1752: base + extend, mirroring the backend one-to-one. The server
// declares `class ProducerListOut(BaseModel)`
// (backend/app/schemas/schemas.py:1907) and
// `class ProducerDetailOut(ProducerListOut)` (:2128) — literal inheritance,
// with `GET /producers/{producer_id}` and `GET /producers/by-slug/{slug}`
// declaring `response_model=ProducerDetailOut`
// (backend/app/routers/producers.py:286, :247). Re-measured against those two
// classes on 04/08/2026 (MEH-1880 moved `order_window` onto the list contract,
// so the 03/08 reading of 64/81/17 is superseded): ProducerListOut = 65 fields,
// ProducerDetailOut = 81, detail-only = 16, **list-only = 0**. Nothing derives
// these numbers — `tests/test_producer_contract_snapshot.py` owns the field
// sets mechanically; this line is orientation, so treat it as an as-of reading
// and re-measure rather than quote it. That exact subset relation is what
// `.extend()` expresses in Zod, so the two schemas below carry the shared
// fields once instead of twice.
//
// Field placement here is DERIVED, not guessed: every key sits in the schema
// whose Pydantic class declares it. Zod keys declared by NEITHER class: none
// (checked 03/08/2026 — the absence is the finding).
//
// The old name `ProducerSchema` was an alias of the detail schema until
// MEH-4489 moved every importer to `ProducerDetailSchema`.
// MEH-1880: one day's order-acceptance range. Both `open` and `close` are
// nullable/optional on purpose — see the `order_window` declaration below for
// why permissiveness here is load-bearing rather than lazy.
const OrderWindowRange = z.object({
  open: z.string().nullable().optional(),
  close: z.string().nullable().optional(),
});

// MEH-4166: a pickup point's or delivery area's coming dates
// (backend/app/services/next_handover.py), each with the moment it closes.
const UpcomingDatesSchema = z.array(z.object({
  date: z.string(),
  open_until: z.string(),
})).nullable().optional();

export const ProducerListSchema = z.object({
  id: z.union([z.string(), z.number()]),
  name: z.string(),
  // MEH-3611 / MEH-3894: the logo, shown on a card with no photo.
  // Declared because z.object strips.
  logo_url: z.string().nullable().optional(),
  lat: z.number().finite().nullable().optional(),
  lng: z.number().finite().nullable().optional(),
  // MEH-1269: server-computed great-circle distance (km) attached in geo
  // mode only (ProducerListOut.distance_km, backend producer_listing.py:353,
  // ORDER BY distance ASC). Declared so z.object stops stripping it; null in
  // non-geo listings. Cards still derive the on-screen label client-side from
  // the sessionStorage GPS fix (ProducerCard.jsx:179) — this preserves the
  // server value for any future distance-aware consumer.
  distance_km: z.number().nullable().optional(),
  // MEH-4074: set only on a list asked for one date (lib/date-match.js).
  date_match: z.enum(["day", "arrangement"]).nullable().optional().catch(null),
  phone: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  // MEH-766 ch5: is_verified dropped from the backend contract (ADR-022) —
  // seals read verification_tier below; the legacy boolean is gone.
  // MEH-766 ch1: public doc-verification tier (computed backend, ProducerListOut).
  // Declared so z.object stops stripping it.
  verification_tier: z.enum(["verified", "declared"]).nullable().optional(),
  // MEH-766 ch5 (auto-review on #1578 + sibling grep): the OTHER two ADR-022
  // surface fields were silently stripped on the Zod-parsed map feed (same
  // MEH-901 class) — BadgeRow reads both (verified_at:84 date tooltip,
  // verification_doc_type:86 tooltip variant). verified_at is a date-only
  // string (backend _verified_at_date_only collapses to YYYY-MM-DD).
  verified_at: z.string().nullable().optional(),
  verification_doc_type: z.enum(["license", "exemption", "cosmetics"]).nullable().optional(),
  plan: z.string().optional(),
  // MEH-2459: 'producer' | 'organizer'. Public business feeds never carry an
  // organizer (is_business() filters it server-side); the dashboard and the
  // admin queue read it. Optional so pre-migration payloads still parse.
  kind: z.enum(["producer", "organizer"]).optional(),
  images: z.array(z.string()).optional().default([]),
  // MEH-826: weekly hours string ("Sun-Thu 09:00-18:00, …") — without this the
  // z.object strip would drop it before MapProducerCard's open/closed line.
  opening_hours: z.string().nullable().optional(),
  // MEH-901: 12 fields below were silently stripped by z.object's default
  // unknown-key behavior — same mechanism as the opening_hours precedent —
  // breaking the MEH-798 category chip + the contact-method router on /map.
  // All permissive (.optional() / .nullable() where the API observably
  // returns null) so the all-or-nothing array parse at useProducersFeed.js:41
  // can never newly drop a producer.
  //   - categories.name is .nullable().optional() (NOT strict z.string()):
  //     consumers (chip, useMapFilters) already guard `category?.name`, and
  //     a strict requirement would kill the entire feed on a single null.
  //   - categories.id is union(string|number): defensive against a future
  //     int→uuid migration on the category PK (mirrors producer.id pattern).
  // MEH-902: delivery_areas is now declared (was excluded in MEH-901 because
  // the API serializer dropped it — fixed at backend ProducerListOut:744).
  // The old flat `delivery_cities` left the response with MEH-903.
  categories: z.array(z.object({
    id: z.union([z.string(), z.number()]).optional(),
    name: z.string().nullable().optional(),
    // MEH-3198 hotfix (27/11): nullable like the backend's CategoryOut
    // (`emoji: str | None`). An admin-created category with no emoji
    // («עוגות וקינוחים», id 1523) failed the whole /map list in production.
    emoji: z.string().nullish(),
    // MEH-1456 chunk A: seeded-row ownership flag, read-only on every
    // surface. Declared so the nested-parity guard does not strip it;
    // chunk 2b's admin UI gates rename/delete on it.
    is_system: z.boolean().optional(),
    // MEH-3255 (D10): served on every nested category; declared so the
    // nested-parity guard does not strip it.
    requires_license: z.boolean().optional(),
    // MEH-3076: stable key for the /en category name (lib/category-label.js).
    slug: z.string().nullable().optional(),
  })).optional().default([]),
  slug: z.string().nullable().optional(),
  price_range: z.string().nullable().optional(),
  avg_rating: z.number().nullable().optional(),
  reviews_count: z.number().int().nullable().optional(),
  // Public website fields: the discovery card distinguishes an on-site order form.
  website: z.string().nullable().optional(),
  external_order_form: z.string().nullable().optional(),
  primary_contact_method: z.string().nullable().optional(),
  contact_email: z.string().nullable().optional(),
  // Sapir 21/12 (MEH-4622): the /map picked card's contact column is the
  // business's main channel, any of them; declared because z.object strips.
  instagram: z.string().nullable().optional(),
  facebook: z.string().nullable().optional(),
  reservation_url: z.string().nullable().optional(),
  // MEH-902: delivery relation — array of {city, delivery_day, ...} that
  // MapProducerCard.jsx:44-46 reads to render the "delivers to your city"
  // pill. Permissive on every field (incl. city/delivery_day) so the
  // all-or-nothing parse never drops a producer with a partial row.
  // MEH-1942: `delivery_fee` is declared here because `.loose()` at the detail
  // call site (useProducerData.js:26) is TOP-LEVEL ONLY — it does not reach
  // inside this array, so the nested z.object went on stripping the key while
  // the parse looked permissive. DeliveryBlock.jsx:429 reads it per area and
  // schemas.py:911 serializes it per area WITHOUT coalescing, on purpose;
  // stripping it fired the `?? producerFee` fallback on every row, so a city
  // with FREE delivery (fee === 0, a value and not an absence) displayed a
  // charge. `.nullable()` matches `int | None` and keeps "not stated"
  // distinguishable from 0 — collapsing them would invert the bug.
  delivery_areas: z.array(z.object({
    id: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    min_order: z.number().nullable().optional(),
    delivery_day: z.string().nullable().optional(),
    delivery_fee: z.number().nullable().optional(),
    // MEH-3484: several days per city, the zone, the zone's threshold.
    delivery_days: z.array(z.string()).nullable().optional(),
    zone_name: z.string().nullable().optional(),
    free_delivery_above: z.number().nullable().optional(),
    // MEH-3511: the zone's delivery time and own order cutoff (copied onto
    // the city row). Undeclared, the parse strips them (MEH-2142 shape).
    delivery_days_min: z.number().nullable().optional(),
    delivery_days_max: z.number().nullable().optional(),
    order_cutoff_day: z.string().nullable().optional(),
    order_cutoff_time: z.string().nullable().optional(),
    // MEH-4166: the coming dates from the server — undeclared, the parse
    // strips them (the MEH-2142 shape again) and the page falls back to its
    // own date, which knows no festivals.
    upcoming: UpcomingDatesSchema,
  })).optional().default([]),
  // MEH-1412 (MEH-1388 chunk 3): physical presence points from chunk 2's
  // serializer (backend ProducerLocationOut) — {kind, label, city, lat, lng,
  // is_primary, precision}. Declared so z.object stops stripping it (same
  // MEH-901/MEH-826/MEH-902 mechanism as delivery_areas above); permissive on
  // every field so the all-or-nothing parse (useProducersFeed) never drops a
  // producer with a partial row. MapComponent fans these into per-location
  // markers (branch/primary = standard pin, pickup/market_stand = secondary).
  locations: z.array(z.object({
    kind: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    is_primary: z.boolean().nullable().optional(),
    precision: z.string().nullable().optional(),
    // MEH-2142: `opening_hours` + `phone` — the SIXTH instance of the exact
    // mechanism the comment above enumerates five times, and the first one
    // found by a QA harness rather than by a bug report.
    //
    // The backend has served both on the public `ProducerLocationOut` since
    // MEH-1509 (schemas.py:1049-1050), added so the business page could render
    // a pickup point's "where and when" and its click-to-call. Undeclared
    // here, `z.object` STRIPPED them from every parsed payload — including the
    // producer detail page, whose `.loose()` (useProducerData.js:26) permits
    // unknown keys only at the TOP level and does not reach inside this
    // nested object.
    //
    // Two consequences, one new and one pre-existing:
    //   * `resolveStoreHours` (lib/hours.js) could never see a location's
    //     hours, so the primary-over-legacy preference this ticket ships
    //     silently degraded to "always the legacy column". Unit tests passed —
    //     they call the resolver with unparsed objects. The dual-state
    //     screenshot harness is what caught it.
    //   * DeliveryBlock.jsx:242 renders `{loc.opening_hours && …}` for pickup
    //     points and market stands. That has been dead on this page since
    //     MEH-1509 shipped. Reported, not silently absorbed.
    //
    // The two fields are NOT symmetric, and the difference was measured rather
    // than assumed: `opening_hours` had a live public renderer (above), while
    // `phone` has NONE — grepped, the only consumer anywhere is
    // LocationsEditor.jsx:112, the owner's form, which reads
    // ProducerLocationOwnerOut and already declared it. MEH-1509's backend
    // comment describes a public click-to-call that was never built. `phone`
    // is declared here anyway because the backend serves it publicly and a
    // served field the parse silently drops is the same trap either way — but
    // it is a LATENT gap, not a repaired feature. Stated so nobody inherits
    // "we fixed click-to-call" from this comment.
    // MEH-2477 (28/10): now built — DeliveryBlock.jsx PickupRow renders it as a
    // tel: link. The paragraph above is the history of why it was missing.
    //
    // Permissive per field, like every sibling above: a partial row must never
    // drop a whole producer from the all-or-nothing parse.
    opening_hours: z.string().nullable().optional(),
    phone: z.string().nullable().optional(),
    // MEH-4478: what a visitor finds at the place (closed list).
    place_features: z.array(z.string()).nullable().optional(),
    // MEH-3512: a pickup point's days and own order cutoff. The seventh
    // instance of the strip above — caught by the QA screenshots, not by the
    // unit tests, which render PickupSchedule with unparsed objects.
    pickup_days: z.array(z.string()).nullable().optional(),
    order_cutoff_day: z.string().nullable().optional(),
    order_cutoff_time: z.string().nullable().optional(),
    // MEH-3593: «הוראות איסוף» — declared so the parse does not strip it.
    pickup_note: z.string().nullable().optional(),
    // MEH-4195: the point's WhatsApp group, also for an approximate point.
    pickup_group_url: z.string().nullable().optional(),
    // MEH-4166: see delivery_areas[].upcoming above.
    upcoming: UpcomingDatesSchema,
  })).optional().default([]),
  // MEH-1823: the single active offer, or null. Declared for the same reason
  // as locations/delivery_areas above — an undeclared key is STRIPPED by
  // z.object, so the chip would silently never render on the two Zod-parsed
  // feeds (home grid + /map) while working fine on the unparsed ones. That is
  // the MEH-826 / MEH-901 / MEH-902 / MEH-1704 mechanism, five times over.
  // Permissive per field: the all-or-nothing parse must not drop a whole
  // producer because one offer field arrived in an unexpected shape, and
  // OfferBadge already refuses to render an unknown offer_type.
  active_offer: z.object({
    id: z.union([z.string(), z.number()]).nullable().optional(),
    offer_type: z.string().nullable().optional(),
    threshold_value: z.number().nullable().optional(),
    threshold_unit: z.string().nullable().optional(),
    headline: z.string().nullable().optional(),
    starts_at: z.string().nullable().optional(),
    expires_at: z.string().nullable().optional(),
  }).nullable().optional(),
  // MEH-1704: the 13 remaining badge inputs. `lib/badges.js::earnsBadge` reads
  // 14 producer fields; only `verification_tier` (:25) was declared, so on both
  // Zod-parsed feeds — home grid (use-home-page.js:326/:360/:430) and /map
  // (app/[locale]/map/state/useProducersFeed.js:49) — z.object stripped the
  // other 13 and 11 of the 12 badges in BADGE_PRIORITY could never light.
  // Same mechanism as MEH-826 / MEH-901 / MEH-902 / MEH-766 ch5 / MEH-1412
  // above; this is its fifth recurrence, which is why it now ships with a
  // structural guard (__tests__/ProducerSchemaBadgeParity.test.js) rather than
  // a sixth declaration and a hope.
  //
  // Permissive by construction — the feed parses all-or-nothing
  // (useProducersFeed.js:41), so a required badge field would drop an entire
  // producer from the grid rather than merely lose it a badge. Losing a badge
  // is the bug being fixed; losing a business would be a worse one. The guard
  // asserts this property directly, not just the declarations.
  //
  // NOT declared here, deliberately: `organic_certified` (badges.js:189) and
  // the free-text `kosher` (:206, :209) appear ONLY in comments — MEH-1259
  // removed the organic badge and MEH-986 ch2 made kosher render exclusively
  // from admin-stamped `kashrut_verified_at`. Neither is read by executable
  // code, so neither is a badge input.
  has_producer_license: z.boolean().nullable().optional(),   // → license
  is_recommended: z.boolean().nullable().optional(),         // → recommended (בחירת העורכות)
  days_since_created: z.number().nullable().optional(),      // → new (חדש)
  updated_at: z.string().nullable().optional(),              // → sitemap <lastmod> (app/sitemap.js)
  grass_fed: z.boolean().nullable().optional(),              // → grass_fed
  reservist_owned: z.boolean().nullable().optional(),        // → reservist_owned («עסק של מילואימניקים»)
  rescued_recently: z.boolean().nullable().optional(),       // → rescue_saving («מצילים מזון», MEH-2716)
  cert_badges: z.array(z.string()).nullable().optional(),    // → cert_* (MEH-4159, live certificate codes)
  in_season: z.string().nullable().optional(),               // → in_season_* (MEH-4159, category slug)
  // MEH-3824: today's next bag (a row in its card on the map).
  // `.catch(null)`: a malformed bag costs the badge, never the business — the
  // feed parses all-or-nothing, like the badge inputs above.
  rescue_today: z
    .object({
      offer_id: z.string().min(1),
      location_id: z.string().nullable().optional(),
      price_agorot: z.number(),
      value_min_agorot: z.number().nullable().optional(),
      pickup_start: z.string(),
      pickup_end: z.string(),
      qty_left: z.number().nullable().optional(),
      item_name: z.string().nullable().optional(), // MEH-4421: a single item
    })
    .nullable()
    .optional()
    .catch(null),
  has_gluten_free_products: z.boolean().nullable().optional(),   // → gluten_free
  has_vegetarian_products: z.boolean().nullable().optional(),    // → vegetarian
  has_vegan_products: z.boolean().nullable().optional(),         // → vegan
  has_lactose_free_products: z.boolean().nullable().optional(),  // → lactose_free
  // MEH-1508 chunk 3ב-2: the owner's whole-business declaration (unknown |
  // some | all), served by ProducerListOut since chunk 2. Undeclared, z.object
  // strips it on the two parsed feeds and the «טבעוני/צמחוני» badge plus
  // the chip data gate never see a value. `z.string()`, not an enum — a new
  // backend value must cost a badge, never a producer (all-or-nothing parse).
  vegan_scope: z.string().nullable().optional(),             // → vegan_all
  vegetarian_scope: z.string().nullable().optional(),        // → vegetarian_all
  // MEH-1934: the contract-parity test is what surfaced these — the backend
  // schema gained them in chunk 2, and an undeclared field is stripped by the
  // strict parse, so the badges would never light no matter what the API sent.
  has_no_added_sugar_products: z.boolean().nullable().optional(),  // → no_added_sugar
  has_low_carb_products: z.boolean().nullable().optional(),        // → low_carb
  // kosher pair — verified-only (MEH-986 ch2) + expiry (MEH-1260). Both are
  // date-ish strings from the backend; `z.string()` not `z.date()` because the
  // payload is JSON and badges.js:216 does its own `new Date(...)` comparison.
  kashrut_verified_at: z.string().nullable().optional(),     // → kosher
  kashrut_expires_at: z.string().nullable().optional(),      // → kosher (expiry)
  kashrut_dairy: z.string().nullable().optional(),           // MEH-4372: חלבי · בשרי · פרווה
  cuisine_styles: z.array(z.string()).nullable().optional(), // MEH-4368: סגנון מטבח (codes)
  // MEH-4467: «מי משגיח» (services/kashrut_supervision.py).
  kashrut_supervision: z
    .object({ bodies: z.array(z.object({ code: z.string(), name: z.string() })), kosher_shown: z.boolean() })
    .nullable()
    .optional(),
  has_delivery: z.boolean().nullable().optional(),           // → delivery (legacy; no longer read by earnsBadge)
  delivery_count: z.number().nullable().optional(),          // → delivery (legacy; no longer read by earnsBadge)
  // MEH-2046: the eighth recurrence of the note at :182 — server-computed
  // fulfillment booleans, each equal to its listing predicate. Undeclared here
  // they are stripped by the strict parse and the delivery badge goes dark on
  // /map and the home grid no matter what the API sends. `has_delivery` and
  // `delivery_count` above are KEPT declared: other consumers still read them,
  // and stripping a field the payload carries is how this list rots.
  delivers: z.boolean().nullable().optional(),               // → delivery badge + card fulfillment tag
  offers_pickup: z.boolean().nullable().optional(),          // → card fulfillment tag (PR-3)
  sells_on_site: z.boolean().nullable().optional(),          // → card «קנייה במקום» tag (MEH-2598)
  by_arrangement: z.boolean().nullable().optional(),         // → card «בתיאום מראש» tag (MEH-2447)
  // MEH-3824: gate the map's offer switches (one business with one ⇒ the switch shows).
  has_open_group_buy: z.boolean().nullable().optional(),
  has_upcoming_event: z.boolean().nullable().optional(),
  has_listed_experience: z.boolean().nullable().optional(),
  // Topaz 16/12: the quantity price from an open group buy (GET /producers only).
  bulk_offer: z
    .object({
      group_buy_id: z.string(),
      product_name: z.string().nullable().optional(),
      unit: z.string().nullable().optional(),
      min_units: z.number(),
      price_per_unit: z.union([z.string(), z.number()]),
    })
    .nullable()
    .optional(),
  // MEH-3216 stage 5b: whether the page offers «הוספה» (the route folds in
  // the site flag and the business's switch). MEH-4000: the list carries it
  // too, to gate the «הזמנה במהמקור» chip. Optional: older payloads lack it.
  takes_site_orders: z.boolean().optional(),
  // Read by resolveDeliveryMinimum (lib/delivery-fee.js); undeclared, it is stripped.
  site_order_minimum_agorot: z.number().nullable().optional(),
  // MEH-4475: gates the «פתוח בשבת» chip (services/open_saturday.py).
  open_saturday: z.boolean().optional(),
  // MEH-4476: gates the «בלי תעודת כשרות» chip (services/kashrut_status.py).
  no_kashrut_certificate: z.boolean().optional(),
  // MEH-2572: gates the «כשרות מאומתת» chip (the same server file).
  has_current_kashrut: z.boolean().optional(),
  products_count: z.number().nullable().optional(),          // → products
  // MEH-1719: the SEVENTH recurrence, and the first one that is not about
  // badges at all. MEH-1704 declared what `badges.js::earnsBadge` reads and
  // its guard derives the field list from that function — so these nine,
  // which `ProducerCard` reads DIRECTLY, sat outside the guard's proof by
  // construction. Every one is serialized by ProducerListOut
  // (backend/app/schemas/schemas.py:1649-1738); each was stripped in silence
  // on the two parsed feeds, home grid + /map.
  //
  // Checked before declaring, per MEH-1719 §2ד: schemas.js documents exactly
  // ONE deliberate omission, the comment-only `organic_certified` / free-text
  // `kosher` (:111-116), and it covers no field below. **No documented rationale was found for any of
  // these nine**, and they look exactly like the six prior recurrences, so
  // they are declared rather than preserved.
  //
  // Permissive for the same reason as the badge block above: the /map feed
  // parses all-or-nothing (app/[locale]/map/state/useProducersFeed.js:41), so
  // one strict declaration drops a whole business from the feed. Deliberately
  // `z.string()` and not `z.enum()` on the two availability fields — a new
  // backend state value must cost a dot, never a producer.
  trust_tier: z.number().nullable().optional(),              // → TrustBadge ("מובילת קהילה"; tier 5 retired MEH-2509), ProducerCard.jsx:353-354 gate `>= 4`
  favorites_count: z.number().nullable().optional(),         // no card shows it since 26/12/2026 (Sapir: it helps no visitor); kept for the row contract
  short_description: z.string().nullable().optional(),       // → card description line, ProducerCard.jsx:202
  // MEH-2137: the featured-product vote by IDENTITY. Declared even though no
  // card reads it yet — z.object strips undeclared keys silently, so a field
  // that arrives before its consumer would vanish and the chunk-3 component
  // would debug a backend that is in fact serving it correctly (MEH-901 class).
  top_product_id: z.string().nullable().optional(),          // → ProductsSection badge, chunk 3
  top_product_name: z.string().nullable().optional(),        // → card description fallback, ProducerCard.jsx:202
  // MEH-2271: availability_state is the only availability field — every
  // surface goes through lib/availability.js. MEH-2272 removed the legacy
  // is_available_today / availability_status pair from the API (chunks 1–2)
  // and from here (chunk 3); LegacyAvailabilityFieldsGone.test.js pins it.
  availability_state: z.string().nullable().optional(),      // → availability dot, ProducerCard.jsx:64
  vacation_until: z.string().nullable().optional(),          // → the visit route's return date, VisitStopHours.jsx (MEH-4784)
  // MEH-2697: when the OWNER last confirmed her availability (ISO, tz-aware
  // UTC); null = never. Declared now so z.object does not strip it before the
  // «אושר ע״י בית העסק» tag that reads it ships.
  availability_confirmed_at: z.string().nullable().optional(),
  // MEH-4571: «נפתח בקרוב» date (YYYY-MM-DD) → the card's status line.
  // Declared so z.object does not strip it before ProducerCard reads it.
  opening_date: z.string().nullable().optional(),
  has_physical_location: z.boolean().nullable().optional(),  // → "משלוחים בלבד" pill, ProducerCard.jsx:356
  // MEH-3968: the card reads it to leave a nationwide business's zones out of
  // its fee, as DeliveryBlock's top line does (MEH-3511). Undeclared, it was
  // stripped and a free zone read as «משלוח חינם» for the whole country.
  delivery_nationwide: z.boolean().nullable().optional(),
  // 22/12/2026: the home «היכרות» line says «לכל הארץ» only with none of these.
  delivery_excluded_cities: z.array(z.string()).nullable().optional(),
  offers_delivery: z.boolean().nullable().optional(),        // → "משלוחים בלבד" pill, ProducerCard.jsx:356
  partner_stores: z.array(z.string()).nullable().optional(), // → MEH-3977 «נמכר בחנויות» tag, MapProducerCard.jsx
  sells_at_markets: z.boolean().nullable().optional(),       // → MEH-4423 «דוכן בשוק»; the stands are producer_locations rows
  // NOT read by ProducerCard today, so the card-derived guard below cannot
  // reach it — declared on the backend contract instead (ProducerListOut,
  // schemas.py:1725). MEH-1711's card kashrut label resolves from this array
  // and CANNOT fire while z.object strips it; that ticket is blocked on this
  // line. Covered by the round-trip assertion in the guard, not by extraction.
  kashrut_badges: z.array(z.string()).nullable().optional(), // → MEH-1711 card kashrut label (certification name)
  // MEH-1880: the weekly order-acceptance window, newly served by
  // ProducerListOut and read by ProducerCard.jsx to derive the "פתוח להזמנות ·
  // עד HH:MM" line. Declared for the same reason as `locations` /
  // `delivery_areas` / `offer` above — an undeclared key is STRIPPED by
  // z.object, so the line would silently never render on the two Zod-parsed
  // feeds (home grid + /map) while working fine on the unparsed ones. That is
  // the MEH-826 / 901 / 902 / 1704 / 1719 / 1823 mechanism, and it was
  // MEASURED here before the fix rather than assumed: with the field added to
  // ProducerListOut but not to this schema, the pre-existing card-read guard
  // (__tests__/ProducerSchemaBadgeParity.test.js:371) reds with
  // `undeclared in ProducerDetailSchema … order_window`.
  //
  // Both stored shapes are accepted: the canonical per-day LIST of ranges and
  // the pre-MEH-1869 single dict. Every row has passed
  // `_order_window_validator` (backend/app/schemas/schemas.py:87), which
  // rejects anything else on write, so the record's value union cannot be the
  // thing that fails a parse. Inner fields stay permissive anyway, because the
  // /map feed parses all-or-nothing (useProducersFeed.js:41) and one odd range
  // must never cost a whole business — `normalizeDayEntries`
  // (lib/order-window-status.js:93) already drops any range that is not valid HH:MM.
  order_window: z
    .record(z.string(), z.union([OrderWindowRange, z.array(OrderWindowRange)]).nullable())
    .nullable()
    .optional(),
  // MEH-1889 chunk B (MEH-2264): per-date overrides ABOVE `order_window`,
  // order-axis authoritative — `{"YYYY-MM-DD": {ranges: [...], note?}}`, and
  // `ranges: []` means closed on that date. Declared on the LIST schema for the
  // MEH-1880 reason: ProducerCard's "open for orders" line and the open-now
  // chip evaluator (lib/producer-filters.js) read the order axis from the two
  // Zod-parsed list feeds, and an undeclared key is stripped by z.object. Inner
  // shape stays permissive (same all-or-nothing-feed argument as order_window
  // above); `normalizeDayEntries` drops any malformed range at read time.
  // The per-date entry is `.nullable()` ON PURPOSE even though the backend
  // validator never writes a null entry: this literal guards two all-or-nothing
  // feeds, and a hand-edited or imported row with one null entry must cost that
  // one date (the readers skip it — order-window-status.js `overrideFor`), never the
  // whole business. Tightening it here would turn a data blemish into a
  // vanished producer, which is the exact failure the permissive inner shape
  // above exists to prevent.
  special_hours: z
    .record(
      z.string(),
      z
        .object({
          ranges: z.array(OrderWindowRange),
          note: z.string().nullable().optional(),
          as_usual: z.boolean().optional(), // MEH-4568
        })
        .nullable(),
    )
    .nullable()
    .optional(),
  // MEH-4563: «שעות נוספות» — the search card reads it for «המקרר פתוח עכשיו»,
  // so it is declared here (z.object strips undeclared keys). Permissive for the
  // same all-or-nothing-feed reason as order_window: lib/extra-hours.js skips an
  // entry it cannot read, never the whole business.
  extra_hours: z
    .array(
      z.object({
        kind: z.string(),
        always_open: z.boolean().nullable().optional(),
        hours: z
          .record(z.string(), z.union([OrderWindowRange, z.array(OrderWindowRange)]).nullable())
          .nullable()
          .optional(),
      }),
    )
    .nullable()
    .optional(),
  // MEH-1678: the producer-level pair from ProducerListOut
  // (backend/app/schemas/schemas.py:2125-2135) — DISTINCT from
  // `delivery_areas[].delivery_fee` above, which is a per-area OVERRIDE of
  // this value (MEH-1772). Declared here for the same reason as every field
  // in this recurring block (MEH-826/901/902/1704/1719/1823/1880): an
  // undeclared key is stripped by z.object, so ProducerCard would never see
  // it on the two Zod-parsed feeds (home grid + /map) though the backend
  // already serializes it at LIST level specifically so the card could
  // (schemas.py:2126-2128, "ProducerCard would render a fee from a field the
  // list response never carried").
  //
  // `.nullable()`, not a truthiness-friendly default: delivery_fee=0 is a
  // VALUE ("משלוח חינם"), not an absence — same distinction DeliveryBlock.jsx
  // and MEH-1942 already pin for the per-area field. Both declared even
  // though at first ProducerCard rendered only delivery_fee (since 26/12 it
  // also states free_delivery_above, «חינם מעל») — declaring is what
  // stops the strip; a field can be declared without being rendered here.
  delivery_fee: z.number().nullable().optional(),
  free_delivery_above: z.number().nullable().optional(),
  // MEH-3511: the business-wide delivery minimum and time (business days).
  delivery_min_order: z.number().nullable().optional(),
  delivery_days_min: z.number().nullable().optional(),
  delivery_days_max: z.number().nullable().optional(),
});

// MEH-1752: the detail contract — `GET /producers/{producer_id}` and
// `GET /producers/by-slug/{slug}`. Mirrors
// `class ProducerDetailOut(ProducerListOut)`
// (backend/app/schemas/schemas.py:2128) with `.extend()`, which is the Zod
// spelling of that inheritance: the shared fields are declared once, on
// ProducerListSchema, and only the delta appears here.
//
// The four fields below are the detail-only keys the hand-written schema
// already declared. `docs/audits/producer-detail-page-validation.md` §3 ruled
// them NOT-to-delete after measuring that all four are read by
// `ContactCard.jsx` (`instagram`:105, `website`:114, `facebook`:120,
// `external_order_form`:121) and that `website` is additionally read
// server-side by `lib/seo.js`. They were inert only because they were
// declared on a schema that five list feeds parse; this gives them the
// contract they actually belong to instead of removing them.
//
// The other 11 detail-only fields ProducerDetailOut serves — `contact_name`,
// `created_at`, `custom_questions`, `established_year`, `google_place_id`,
// `owner_bio`, `owner_photo_url`, `products`, `report_count`,
// `story_card_url`, `whatsapp_group` — are still undeclared (`updated_at` moved
// to ProducerListSchema with the sitemap lastmod fix),
// exactly as they were before this split (audit D2). Declaring them would
// change what the parse sites receive, which this structural PR deliberately
// does not do.
export const ProducerDetailSchema = ProducerListSchema.extend({
  // MEH-2952 chunk 3: true only for a seeded test business — the page then
  // carries robots noindex and no JSON-LD. Declared because z.object strips.
  noindex: z.boolean().optional(),
  // MEH-3339: the optional second number + label (one text line; no CTA).
  secondary_phone: z.string().nullable().optional(),
  secondary_phone_label: z.string().nullable().optional(),
  instagram: z.string().nullable().optional(),
  facebook: z.string().nullable().optional(),
  tiktok: z.string().nullable().optional(), // MEH-4564
  // MEH-4564: the table-booking link (contact channel "reservation").
  reservation_url: z.string().nullable().optional(),
  // MEH-1677: the business's opt-out for the coverage-request CTA. Declared
  // here rather than baselined in KNOWN_UNDECLARED because z.object STRIPS
  // undeclared keys -- an omission would delete the flag from every parsed
  // payload and silently re-enable the CTA for a business that opted out,
  // which is the exact failure the opt-out exists to prevent.
  // `.optional()` (no default) so an older payload without the field stays
  // `undefined`, which CoverageRequestCta reads as "not opted out" via its
  // `=== false` comparison. A `.default(true)` here would be equivalent today
  // but would hide a genuine null from a future reader.
  // DELIBERATE DIVERGENCE from lib/generated/api.zod.js, which renders this
  // as `_default(boolean(), true)` (absent -> true) because the OpenAPI schema
  // carries a default. Here it is `.optional()` (absent -> undefined). Both
  // behave identically for the only consumer today, which compares
  // `=== false` — but they differ for `!x` and for `x ?? false`, so the
  // divergence is written down rather than left for a reader to trip over.
  // Kept as optional on purpose: `undefined` says "this payload did not carry
  // the field", which a default would erase.
  coverage_cta_enabled: z.boolean().optional(),
  // MEH-4590: a live business no account owns: «אודות» ends with «לניהול החנות».
  // Declared because z.object strips undeclared keys.
  can_request_ownership: z.boolean().optional(),
  // MEH-3035: «איך משלמים?» — served as `dict | None`; the closed lists live in
  // lib/payment-info.js and are applied by paymentAnswer(), not here, so a
  // method the backend adds before this bundle deploys is dropped there, not
  // turned into a parse failure. Declared because z.object strips undeclared
  // keys (backend-contract-parity.test.js).
  payment_info: z
    .object({
      methods: z.array(z.string()).optional(),
      timing: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
    })
    .loose()
    .nullable()
    .optional(),
  // MEH-4390: days ahead a custom request needs; null = the business takes
  // none. Declared because z.object strips undeclared keys: without it the
  // «לבקשת הזמנה אישית» row never shows.
  custom_request_lead_days: z.number().int().nullable().optional(),
  // MEH-4467: «עד מתי אפשר לבטל הזמנה?» on the business page; null = takes no orders
  // on the site, 0 = until the handover starts. Declared because z.object strips.
  order_cancel_cutoff_hours: z.number().int().nullable().optional(),
  // MEH-4145: «מזמינים לפחות X ימים מראש» in the page header. null = not stated.
  order_lead_days: z.number().int().nullable().optional(),
  // MEH-4572: «הכי מוזמנים» — product ids, most ordered first (business page
  // route only). Declared because z.object strips.
  popular_product_ids: z.array(z.string()).optional(),
  // MEH-3055: the owner's product groups, in her order — the public page turns
  // them into filter chips. Declared because z.object strips undeclared keys:
  // without it, any strict parse of this payload drops every chip.
  product_groups: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        // MEH-4572 chunk D: {start, end} HH:MM on the Israel clock; null =
        // served whenever the business takes orders.
        hours: z.object({ start: z.string(), end: z.string() }).nullable().optional(),
        // lib/product-group-icons.js: null = matched by name, "none" = no icon.
        icon: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
  // MEH-4271: admin-approved praise screenshots (URLs only). Declared for the
  // same reason: an undeclared key is stripped and the block would never show.
  testimonial_images: z.array(z.string()).nullable().optional(),
  // MEH-339: the approved video (ProducerDetailOut.video, VideoOut). Declared
  // because z.object strips undeclared keys: without it the «סרטון» chip
  // never reaches the page.
  video: z
    .object({
      provider: z.string(),
      id: z.string(),
      url: z.string(),
      plays_in_page: z.boolean(),
    })
    .nullable()
    .optional(),
  // MEH-4569: the live updates the business wrote (ProducerDetailOut.posts,
  // newest first). Declared because z.object strips undeclared keys: without
  // it the «עדכונים מבית העסק» card never reaches the page.
  posts: z
    .array(
      z.object({
        id: z.string(),
        body: z.string(),
        image_url: z.string().nullable().optional(),
        created_at: z.string(),
        expires_at: z.string(),
      }),
    )
    .optional(),
  // MEH-3506: the questions the business answered itself
  // (ProducerDetailOut.faqs, in the order it wrote them). Declared for the
  // same reason as `posts`: an undeclared key never reaches «שאלות נפוצות».
  faqs: z
    .array(z.object({ id: z.string(), question: z.string(), answer: z.string() }))
    .optional(),
});

// MEH-779: response shape of GET /producers — an array of producers.
// Rule-19 belt-and-braces on the *response* side (the request side is
// GeoSearchSchema below). z.object strips unknown keys by default, so the
// backend can add fields without breaking this; only a structural mismatch
// (e.g. name missing/non-string, or the whole payload not an array) fails
// the parse. On failure the feed falls back to its existing error state
// (empty list + toast) rather than crashing the map — see useProducersFeed.
export const ProducersResponseSchema = z.array(ProducerDetailSchema);

// MEH-3198 (27/11 prod incident): the RUNTIME feed schema. One business whose
// row fails ProducerDetailSchema (a category with emoji null emptied /map and the
// home grid in production) is dropped and reported; the rest still render.
// /favorites already parses per row (FavoritesClient.jsx). Still a failure:
// a payload that is not an array, or a non-empty array where NO row parses
// (that is a contract break, not one bad record, and must show the error
// state rather than "no businesses"). ProducersResponseSchema above stays
// strict: e2e fixtures and tests validate against it, and a tolerant schema
// there would silently drop a broken fixture row.
export const ProducersFeedSchema = z.array(z.unknown()).transform((rows, ctx) => {
  /** @type {z.infer<typeof ProducerDetailSchema>[]} */
  const kept = [];
  /** @type {{ id: unknown, issues: unknown }[]} */
  const dropped = [];
  for (const row of rows) {
    const parsed = ProducerDetailSchema.safeParse(row);
    if (parsed.success) {
      kept.push(parsed.data);
    } else {
      const id = row && typeof row === "object" ? /** @type {any} */ (row).id : undefined;
      dropped.push({ id, issues: parsed.error.issues });
    }
  }
  // One line per payload, not per row, so a persistent bad record does not
  // flood the console on every filter change.
  if (dropped.length > 0) {
    console.error(`[producers feed] dropped ${dropped.length} of ${rows.length} businesses that failed the schema:`, dropped);
  }
  if (rows.length > 0 && kept.length === 0) {
    ctx.addIssue({ code: "custom", message: "no row of the producers payload matches ProducerDetailSchema" });
    return z.NEVER;
  }
  return kept;
});

// MEH-1885: minimal SSR-metadata schemas for the three non-producer detail
// routes. These exist ONLY so the four server-side `getX()` helpers can tell
// the operator when a payload stopped matching its contract — they are never
// used to build what the page renders (each helper returns the raw payload
// either way; see the "returns raw, never parsed.data" comment at each site).
//
// Deliberately minimal per the ticket: each declares only the fields the
// route's `generateMetadata` + JSON-LD actually read, not the whole entity.
// Required-vs-optional MIRRORS THE PYDANTIC CONTRACT for that read subset —
// a field the backend declares required is required here, because "the
// contract was not honoured" is exactly the signal these schemas exist to
// emit. Consumer-side guards (`event.price != null`) are not a reason to
// relax the declaration; they are what keeps the page rendering while the
// report goes out.
//
// Field sets derived from the live Pydantic classes on 03/08/2026, not from a
// ticket: EventOut (backend/app/schemas/schemas.py:1742),
// GroupBuyOut, ExperienceDetailOut (:2783, inherits ExperienceListOut :2754).

// Read by app/[locale]/events/[id]/page.js generateMetadata (title,
// description, image_url) + lib/seo.js buildEventJsonLd (:458-529 — id,
// event_date, event_time, end_time, location, city, lat, lng, producer_name,
// producer_id, price, registration_url, owner_kind, owner_slug).
// MEH-4568: GET /producers/me/holiday-hours — the dashboard row's question
// (null when there is nothing to ask; the row parses and shows nothing then).
export const HolidayHoursQuestion = z.object({
  season: z.enum(["tishrei", "pesach", "shavuot"]),
  days: z.array(z.object({ date: z.string(), holiday: z.string() })),
});

export const EventMetadataSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  event_date: z.string(),
  price: z.number(),
  producer_id: z.union([z.string(), z.number()]),
  description: z.string().nullable().optional(),
  image_url: z.string().nullable().optional(),
  event_time: z.string().nullable().optional(),
  end_time: z.string().nullable().optional(), // MEH-2469
  location: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
  producer_name: z.string().nullable().optional(),
  registration_url: z.string().nullable().optional(),
  // MEH-2461: buildEventJsonLd picks the owner URL from these two.
  owner_kind: z.string().optional(),
  owner_slug: z.string().nullable().optional(),
  // MEH-2546: parity with EventOut — the list rows' owner-photo fallback.
  // (Probe only: the page renders the raw payload, never `parsed.data`.)
  owner_image_url: z.string().nullable().optional(),
  // MEH-4423: buildEventJsonLd leaves the price out for «מחיר בפנייה».
  price_on_request: z.boolean().optional(),
});

// MEH-2461: read by app/[locale]/organizers/[slug]/page.js (render + metadata).
// Mirrors OrganizerPublicOut (backend/app/schemas/schemas.py) for the fields
// the page reads; a probe, like EventMetadataSchema — the page renders the raw
// payload either way.
export const OrganizerPageSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable().optional(),
  short_description: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  images: z.array(z.string()).optional(),
  phone: z.string().nullable().optional(),
  instagram: z.string().nullable().optional(),
  website: z.string().nullable().optional(),
  facebook: z.string().nullable().optional(),
  // MEH-2475: the dashboard's profile + contact fields.
  owner_bio: z.string().nullable().optional(),
  owner_photo_url: z.string().nullable().optional(),
  contact_name: z.string().nullable().optional(),
  established_year: z.number().int().nullable().optional(),
  primary_contact_method: z.string().nullable().optional(),
  contact_email: z.string().nullable().optional(),
  tiktok: z.string().nullable().optional(), // MEH-4564
  whatsapp_group: z.string().nullable().optional(),
  external_order_form: z.string().nullable().optional(),
  upcoming_events: z
    .array(
      z.object({
        id: z.union([z.string(), z.number()]),
        title: z.string(),
        event_date: z.string(),
        event_time: z.string().nullable().optional(), // MEH-2469
        end_time: z.string().nullable().optional(), // MEH-2469
        city: z.string().nullable().optional(),
        image_url: z.string().nullable().optional(), // MEH-2468
      }),
    )
    .optional(),
});

// Read by app/[locale]/group-buys/[id]/page.js generateMetadata. No JSON-LD on
// this route.
//
// Reported, not fixed (MEH-1885 is a validation ticket): `:31` reads
// `groupBuy?.name` and `:57` reads `groupBuy?.image_url`, and GroupBuyOut
// declares NEITHER. Both reads are dead against the live contract. They are
// left undeclared here rather than modelled, so the schema keeps describing
// the contract instead of describing the mistake.
export const GroupBuyMetadataSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  description: z.string().nullable().optional(),
  producer_image_url: z.string().nullable().optional(), // MEH-2544: og:image
});

// Read by app/[locale]/experiences/[id]/page.js generateMetadata.
//
// Same reported-not-fixed note: `:33` reads `experience?.name`, which
// ExperienceDetailOut does not declare. `image_url` DOES exist on that
// contract, so it is declared.
export const ExperienceMetadataSchema = z.object({
  id: z.union([z.string(), z.number()]),
  title: z.string(),
  description: z.string(),
  image_url: z.string().nullable().optional(),
  // MEH-3894: the host business's photo — the share image when the
  // experience has none (generateMetadata, as events).
  owner_image_url: z.string().nullable().optional(),
});

// Geo search params sent to GET /producers.
// radius_km is capped at 50 to prevent Haversine full-table scans that
// 500 on the backend for very zoomed-out viewports (≥70 km observed).
// boundsToCenterRadius() already clamps at the source; this schema is a
// belt-and-braces safety net in case a future caller bypasses it.
// MEH-2765: the messages are keys under map.errors in messages/{he,en}.json
// (useMapSync resolves them); no reader copy lives here.
const GEO_RADIUS_TOO_SMALL = "radius_too_small";
const GEO_RADIUS_TOO_LARGE = "radius_too_large";
export const GEO_SEARCH_ERROR_KEYS = Object.freeze([GEO_RADIUS_TOO_SMALL, GEO_RADIUS_TOO_LARGE]);
export const GeoSearchSchema = z.object({
  lat: z.number().finite(),
  lng: z.number().finite(),
  radius_km: z
    .number()
    .min(1, GEO_RADIUS_TOO_SMALL)
    .max(50, GEO_RADIUS_TOO_LARGE),
});

// Validated coords before any Leaflet flyTo / marker creation call.
export const CoordSchema = z.object({
  lat: z.number().finite(),
  lng: z.number().finite(),
});

// MEH-1421 (MEH-1388 chunk 4a): owner location-editor payload. safeParse'd in
// LocationsEditor before every POST/PUT to /producers/me/locations (Rule 19).
// Bounds mirror the backend ProducerLocationCreate (schemas.py); the
// single-primary + same-city-label rules are cross-row and stay server-side
// (surfaced as a 422 toast). lat/lng are nullable — the owner may save a point
// before she has exact coordinates (manual entry, no geocoding this chunk).
// The three hand-written messages are keys under settings.locations.form.errors
// (LOCATION_INPUT_ERROR_KEYS); LocationsEditor translates them. Zod's own
// messages (max length) pass through as before.
export const LOCATION_INPUT_ERROR_KEYS = Object.freeze(["kind_required", "lat_invalid", "lng_invalid"]);

export const LocationInputSchema = z.object({
  kind: z.enum(["branch", "pickup", "market_stand"], {
    error: "kind_required",
  }),
  label: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  lat: z
    .number({ error: "lat_invalid" })
    .min(-90, "lat_invalid")
    .max(90, "lat_invalid")
    .nullable()
    .optional(),
  lng: z
    .number({ error: "lng_invalid" })
    .min(-180, "lng_invalid")
    .max(180, "lng_invalid")
    .nullable()
    .optional(),
  opening_hours: z.string().trim().max(2000).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  is_primary: z.boolean().optional(),
  location_precision: z.enum(["exact", "approximate"]).optional(),
  // MEH-3512: the server whitelists the days and the HH:MM (Hebrew 422).
  pickup_days: z.array(z.string()).max(14).optional(),
  order_cutoff_day: z.string().nullable().optional(),
  order_cutoff_time: z.string().nullable().optional(),
  // MEH-3593: the server enforces ≥ 3 letters and one line (Hebrew 422).
  pickup_note: z.string().trim().max(200).nullable().optional(),
  // MEH-4478: the server keeps only keys of its closed list (Hebrew 422).
  place_features: z.array(z.string()).max(8).optional(),
});
