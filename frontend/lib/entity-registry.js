// @ts-check
/**
 * Module:   entity-registry
 * Purpose:  One list of the site's public entities (business, organizer,
 *           event, workshop, group buy, recipe, rescue bag) and, per entity,
 *           which shared building blocks its detail page uses — so a page
 *           cannot quietly re-implement one, and a block an entity lacks is
 *           written down with a reason instead of being discovered by a user.
 * Does NOT: render anything or hold copy. Enforcement lives in
 *           __tests__/EntityRegistryGuard.test.js.
 * Related:  lib/business-features.js (the same idea for business tools) ·
 *           docs/audits/2026-08-business-shape-matrix.md.
 * History:  MEH-2993 (creation, after three different contact-button builds
 *           were found for one set of fields — MEH-2990).
 *
 * How to read an entry:
 *   files   — the page's own code, relative to frontend/ (a directory is
 *             scanned recursively). The guard reads the imports in them.
 *   routes  — the app/[locale] route directories that render this entity.
 *   uses    — parts the page MUST import from the shared module.
 *   missing — parts the page should have and does not, with the reason / card.
 *             The guard fails when a "missing" part shows up (the entry is
 *             stale — move it to `uses`), so this list can only shrink.
 *   na      — parts that do not apply, with the reason.
 * Every part in PARTS appears exactly once in uses ∪ missing ∪ na.
 */

/** The shared module(s) that count as "using" each part. */
export const PARTS = {
  share: ["@/components/ShareButton"],
  save: ["@/components/SaveButton", "@/components/FavoriteButton"],
  owner: ["@/components/OwnerRow"],
  cover: ["@/components/EntityCover"],
  contact: ["@/lib/contact-method"],
  // MEH-4821: the one head (title, kind, business) and the card that holds the price.
  // How they are drawn is measured by e2e/_entity-card-check.mjs.
  head: ["@/components/business/EntityHead"],
  ticket: ["@/components/business/EntityTicket"],
};

export const ENTITIES = [
  {
    key: "business",
    routes: ["app/[locale]/producer/[id]", "app/[locale]/[slug]"],
    // Heart and share stand on the photo, in the shared gallery (MEH-4467).
    files: ["app/[locale]/producer/[id]", "components/ImageGallery.jsx"],
    // MEH-3019: «→ חזרה» on a phone, where the breadcrumb no longer shows.
    uses: ["share", "save", "contact"],
    missing: {},
    na: {
      ticket: "a business has no one price",
      head: "the business page is the source of this shape (ProducerHeader), not a user of it",
      owner: "the business is the owner",
      cover: "own header with the photo gallery (ProducerHeader)",
    },
  },
  {
    key: "organizer",
    routes: ["app/[locale]/organizers/[slug]"],
    files: ["app/[locale]/organizers/[slug]"],
    uses: ["contact", "share", "cover", "head"],
    missing: {},
    na: {
      ticket: "an organizer has no price",
      owner: "the organizer is the owner",
      save: "saved items have no organizer type (backend SavedItem)",
    },
  },
  {
    key: "event",
    routes: ["app/[locale]/events/[id]"],
    files: ["app/[locale]/events/[id]"],
    uses: ["share", "save", "cover", "head", "ticket"],
    missing: {},
    na: {
      owner: "inside the head (EntityHead draws OwnerRow)",
      contact: "contact goes through the organizer/business page its row links to",
    },
  },
  {
    key: "experience",
    routes: ["app/[locale]/experiences/[id]"],
    files: ["app/[locale]/experiences/[id]"],
    uses: ["share", "save", "cover", "contact", "head", "ticket"],
    missing: {},
    na: {
      owner: "inside the head (EntityHead draws OwnerRow)",
    },
  },
  {
    key: "group_buy",
    routes: ["app/[locale]/group-buys/[id]"],
    files: ["app/[locale]/group-buys/[id]", "components/group-buy/GroupBuyPhoneTicket.jsx"],
    uses: ["cover", "head", "ticket"],
    missing: {
      share: "own share button (MEH-2827); it runs the shared sequence in lib/share-link.js (MEH-2996) but is not the ShareButton component",
      save: "no save heart — MEH-2993 scan",
    },
    na: {
      owner: "inside the head (EntityHead draws OwnerRow)",
      contact: "joining is the action; contact is via the business row",
    },
  },
  {
    key: "recipe",
    routes: ["app/[locale]/[slug]/recipes/[recipe_id]"],
    files: ["app/[locale]/[slug]/recipes/[recipe_id]", "components/public/RecipeDetail.jsx"],
    uses: ["share", "save", "head"],
    missing: {},
    na: {
      ticket: "a recipe has no price",
      owner: "inside the head (EntityHead draws OwnerRow)",
      cover: "the recipe photo is the content, laid out by RecipeDetail",
      contact: "contact is on the business page the business row opens",
    },
  },
  {
    key: "rescue_bag",
    // MEH-3586: the bag's own page.
    routes: ["app/[locale]/rescue/[offerId]"],
    files: ["app/[locale]/rescue/[offerId]"],
    uses: ["share", "cover", "head", "ticket"],
    missing: {},
    na: {
      owner: "inside the head (EntityHead draws OwnerRow)",
      save: "a bag lasts one day; saving the business is on its page",
      contact: "reserving is the action; contact is on the business page the business row opens",
    },
  },
];

/** Dynamic public routes that are NOT an entity page, and why. */
export const NON_ENTITY_ROUTES = {
  // MEH-3994. A story is editorial copy from lib/stories.js, not a backend
  // entity; the business it is about keeps its own page.
  "app/[locale]/stories/[slug]": "editorial story (lib/stories.js), not a backend entity",
  "app/[locale]/claim/[token]": "one-time claim link",
  // MEH-4407 v2. A shared presence-check score: the check itself plus a
  // preview image of the number, noindex. No backend row behind it.
  "app/[locale]/join/for/[type]": "one page per kind of food business (lib/join-types.js), not a backend entity",
  "app/[locale]/join/check/s/[score]": "shared presence-check score (noindex), not a backend entity",
  "app/[locale]/registration/[token]": "one-time registration-management link",
  // MEH-2974. Same shape as the claim link above: a credential in the path,
  // not an entity id. The segment is swapped out of the address on first
  // load, so the route never settles on a URL anyone could share or index.
  "app/[locale]/owner-invite/[token]": "one-time owner-invite link",
  // MEH-3526. The order-staff invite, swapped out of the address on load.
  "app/[locale]/staff-invite/[token]": "one-time order-staff invite link",
  // MEH-3377. A signed, expiring read of a draft that is not public yet; the
  // entity it shows gets its own page (/[slug]) only once it is published.
  "app/[locale]/draft-preview/[token]": "read-only preview link for an unpublished draft",
  // MEH-3896. The short forms of the two links above, a random code in the
  // path instead of a JWT.
  "app/[locale]/v/[token]": "short read-only preview link for an unpublished draft",
  "app/[locale]/c/[token]": "short one-time claim link",
  // MEH-4783. The list behind a shared favourites link (noindex).
  "app/[locale]/favorites/shared/[token]": "a user's shared list of saved businesses, not one entity",
  // MEH-3216 stage 5a. One buyer's private order (noindex), opened by the
  // token in the link; not a public entity page.
  "app/[locale]/order/[id]": "private order status page for one buyer",
  "app/[locale]/p/[slug]": "redirect stub to /[slug] (MEH-2099)",
  "app/[locale]/producers/[category]/[region]": "listing page, not one entity",
  "app/[locale]/producers/[category]": "listing page, not one entity",
  "app/[locale]/producers/region/[region]": "listing page, not one entity",
  "app/[locale]/producers/diet/[dietSlug]": "listing page, not one entity",
  "app/[locale]/producers/holiday/[holidaySlug]": "listing page, not one entity",
};
