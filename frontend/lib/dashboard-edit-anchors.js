// @ts-check
/**
 * Module:   dashboard-edit-anchors
 * Purpose:  The deep-link registry for the producer dashboard's edit page —
 *           which card a URL hash means, where to scroll, and which accordion
 *           group to open.
 * Does NOT: render anything, and does not own the hub's completion count —
 *           GROUP_MEMBERS stays in page.js, because membership drives
 *           "{done}/{total}" and not every registered card is a step.
 * Related:  app/[locale]/producer/dashboard/edit/page.js (sole consumer),
 *           __tests__/DashboardEditAnchorRegistry.test.js (the guard)
 * History:  MEH-2262 (extracted from page.js so the registry can be asserted);
 *           MEH-3790 (the «שעות» card; orderWindow + specialHours open it)
 *
 * THE INVARIANT, because it is not visible from any single map:
 *   the resolver reads the hash through ANCHOR_TO_KEY, looks the key up in
 *   KEY_TO_GROUP, and RETURNS EARLY when there is no group. A card missing
 *   from either map is unreachable by deep link — silently, with the card
 *   present in the DOM but `hidden` and the hub still on screen.
 *
 * Three cards each shipped missing from a DIFFERENT one of the three maps
 * (businessName, offer, specialHours), which is why this is a guarded
 * registry now and not three hand-edited object literals inside a 1200-line
 * client component.
 */

// MEH-1116: stable English anchor id per card → the page-local open-state key.
// The anchor ids are a public deep-link contract (#contact-channels …).
// Do not rename.
export const ANCHOR_TO_KEY = {
  // MEH-1872: business-name change-request card. Registered in BOTH maps —
  // this file's own note says a card added to the JSX without an entry renders
  // but is unreachable by anchor.
  "business-name": "businessName",
  bio: "bio",
  questions: "questions",
  "contact-channels": "contact",
  categories: "categories",
  // MEH-1258: license editor card (deep-linked from the "נשאר להשלים" banner).
  license: "license",
  // MEH-1167: kashrut-request card (badge request + cert photo + status).
  kashrut: "kashrut",
  supervisors: "supervisors", // MEH-4467 «מי משגיח»
  // MEH-4159: organic and olive-oil certificates, under the kashrut request.
  certificates: "certificates",
  images: "images",
  // MEH-2058: LocationsEditor's own anchorId — was unregistered while the
  // now-deleted LocationCard (anchor "location", singular) sat beside it as
  // the checklist deep-link target. Registering it keeps
  // ProfileCompletenessCard's "location" step CTA working.
  locations: "locations",
  products: "products",
  pricing: "pricing",
  delivery: "delivery",
  // MEH-3790: `hours` is back — the one «שעות» card (HoursCard.jsx), holding
  // each location's opening hours, the order window and special hours. MEH-2142
  // had removed it when store hours moved into the location form.
  hours: "hours",
  "order-window": "orderWindow",
  // MEH-1335 chunk 3: owner-story editor (bio + photo behind the public
  // OwnerCard).
  "owner-story": "ownerStory",
  // MEH-1106 (PR #1621) alias anchors — ProfileCompletenessCard's checklist
  // steps deep-link #profile-* (it merged in parallel with wrapper-div ids);
  // under the accordion they resolve to the same cards, auto-expanded.
  "profile-contact": "contact",
  "profile-categories": "categories",
  "profile-images": "images",
  "profile-products": "products",
  // MEH-4467: the products card with its list of products without a photo open.
  "product-photos": "products",
  // MEH-2262: `special-hours` (MEH-2264) was registered in KEY_TO_ANCHOR and
  // KEY_TO_GROUP but not here, so its deep link resolved no key at all and the
  // hub stayed on screen. (`offer` had the same gap; MEH-3785 moved the offer
  // out of the edit page to /producer/dashboard/offer.)
  "special-hours": "specialHours",
  // MEH-2433: dietary scope + grass-fed were sub-sections of the trust card
  // with no deep link of their own; in the five-group hub each is its own
  // card in the products group, so each gets an entry in all three maps.
  // MEH-2729: both became sub-sections of one «תגים» card. The old anchors
  // stay as aliases so an existing #dietary-scope / #grass-fed link still
  // opens the card that now holds them.
  tags: "tags",
  "dietary-scope": "tags",
  "grass-fed": "tags",
  // MEH-2693 → MEH-2699: «עסק של מילואימניקים» is now a switch INSIDE the
  // owner-story card, so the old #reservist-owned link opens that card (an
  // alias — the canonical scroll target is "owner-story").
  "reservist-owned": "ownerStory",
  // MEH-2475: an organizer's city (she has no locations editor).
  "organizer-city": "organizerCity",
  // MEH-3035: «איך משלמים לעסק?» — in all three maps from birth (MEH-2262).
  "payment-info": "paymentInfo",
  "faq": "faq", // MEH-3506
};

/** The link that opens the photo list (weekly email, insights page). */
export const PRODUCT_PHOTOS_HASH = "#product-photos";

// Canonical section id per open-state key — hash aliases above scroll to the
// section that actually carries the id attribute.
export const KEY_TO_ANCHOR = {
  businessName: "business-name",
  bio: "bio",
  // MEH-2262 — the FOURTH instance of this class, in the third distinct
  // direction. "owner-story" is in ANCHOR_TO_KEY
  // and ownerStory is in KEY_TO_GROUP, so the deep link DID open the profile
  // group and the card — and then scrolled nowhere, because the resolver's
  // `getElementById(KEY_TO_ANCHOR[key])` (page.js:313) was
  // `getElementById(undefined)` and the optional chain swallowed the null.
  // Half-working is why nobody filed it. The element carries the id:
  // EditAccordionCard renders `id={anchorId}` (:143), mounted with
  // "owner-story" (page.js:855).
  ownerStory: "owner-story",
  questions: "questions",
  // MEH-3506: the «שאלות ותשובות» section inside the questions card.
  faq: "faq",
  contact: "contact-channels",
  categories: "categories",
  license: "license",
  kashrut: "kashrut",
  supervisors: "supervisors",
  certificates: "certificates",
  images: "images",
  locations: "locations",
  products: "products",
  pricing: "pricing",
  delivery: "delivery",
  hours: "hours",
  // MEH-3790: a section of the «שעות» card now; the section carries this id,
  // so the link scrolls to it inside the open card (OPEN_KEY_FOR).
  orderWindow: "order-window",
  // MEH-2264: sits directly under the order window it overrides.
  specialHours: "special-hours",
  // These three maps are a guarded registry — a card added to the JSX without
  // an entry renders but is unreachable by anchor, which is the silent-gap
  // class .claude/rules/testing.md documents for path registries.
  tags: "tags",
  organizerCity: "organizer-city",
  paymentInfo: "payment-info",
};

// Card key → its group. Drives anchor→group deep-link resolution and the hub
// status/next-step aggregation. license/kashrut both live in the trust group
// (rendered as one card — see OPEN_KEY_FOR). Group keys are URL values
// (?group=…); MEH-2433 added "products" and kept the other four as they were,
// so existing links still land.
export const KEY_TO_GROUP = {
  images: "profile",
  categories: "profile",
  bio: "profile",
  ownerStory: "profile",
  // MEH-2433: products + pricing left the profile group for their own
  // «מוצרים ומחירים» group (owner-dashboard audit 27/10, finding 12 — the most
  // edited, required card sat fourth inside «הפרופיל שלך»). The offer and the
  // two owner-declared catalog claims moved in beside them.
  products: "products",
  pricing: "products",
  tags: "products",
  // MEH-2262: the MEH-1872 business-name card had an ANCHOR_TO_KEY entry but
  // no group, so the resolver returned early and #business-name never opened
  // it. Deliberately NOT a GROUP_MEMBERS entry — a rename request is not a
  // profile completion step, the same reasoning orderWindow and offer carry.
  businessName: "profile",
  license: "trust",
  kashrut: "trust",
  // MEH-4159: not a GROUP_MEMBERS entry: a certificate is an extra, so its
  // absence never counts against the group's "{done}/{total}".
  certificates: "trust",
  supervisors: "trust",
  // MEH-2058: not a GROUP_MEMBERS entry (LocationsEditor was never part of
  // the hub's "{done}/{total}" count, before or after this chunk) — only
  // registered here so a #locations deep link resolves to the right group.
  locations: "location",
  delivery: "location",
  // MEH-3790: opt-in like orderWindow, so not a GROUP_MEMBERS entry either.
  hours: "location",
  orderWindow: "location",
  // MEH-2264: same group as the order window it overrides; NOT a
  // GROUP_MEMBERS entry, for exactly orderWindow's reason above.
  specialHours: "location",
  // MEH-3785: the offer left the edit page (MEH-1823 location → MEH-2433
  // products → its own page under «כלים»).
  contact: "contact",
  questions: "contact",
  // MEH-3506: a section of the questions card, not a card of its own.
  faq: "contact",
  // MEH-2475: organizer-only card in the contact group (the only group she
  // shares with a business besides «profile»). Not a GROUP_MEMBERS entry —
  // her city was set at registration, so it is never an open step.
  organizerCity: "contact",
  // MEH-3035: opt-in, so not a GROUP_MEMBERS entry (orderWindow's reason).
  paymentInfo: "contact",
};

// The accordion open-state key a card key maps to. The trust group renders ONE
// accordion card (anchorId "trust") composing the license + kashrut bodies, so
// both card keys open that single card; scroll still targets the inner
// #license / #kashrut sub-section (KEY_TO_ANCHOR unchanged). MEH-3790: the
// order window and special hours are sections of the one «שעות» card, the
// same shape.
export const OPEN_KEY_FOR = (key) => {
  if (["license", "kashrut", "supervisors", "certificates"].includes(key)) return "trust";
  if (key === "faq") return "questions";
  if (key === "orderWindow" || key === "specialHours") return "hours";
  return key;
};
