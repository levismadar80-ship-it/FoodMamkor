// @ts-check
/**
 * Module:   owner-pages
 * Purpose:  The dashboard paths the owner assistant may link to, which screen
 *           a dashboard URL belongs to, and the function that splits an answer
 *           into text and links to exactly those paths.
 * Touches:  nothing — pure data + pure functions.
 * Does NOT: hold the screens' descriptions for the model
 *           (backend/app/owner_sections.py) or the link labels (messages
 *           `owner_assistant.pages.<key>`, or another screen's own heading:
 *           OwnerAssistantText SHARED_PAGES; a card's is in OWNER_ANCHORS).
 * Related:  backend/app/owner_sections.py (the same paths; the pytest
 *           tests/test_owner_assistant.py fails when the two differ) ·
 *           lib/site-pages.js (the site chat's list, also linked here) ·
 *           lib/business-features.js DASHBOARD_SUBPAGES (sub-page → screen).
 * History:  owner assistant (26/11).
 *
 * A path the model made up is in neither list, so it stays plain text: the
 * assistant never renders a link that can 404.
 */

import { SITE_PAGES } from "./site-pages.js";
import { DASHBOARD_SUBPAGES } from "./business-features.js";
import { dashboardGuideRows } from "./owner-guides.js";

/** @type {Readonly<Record<string, string>>} path → label key */
const OWNER_PAGES = Object.freeze({
  "/producer/dashboard": "overview",
  "/producer/dashboard/edit": "edit",
  "/producer/dashboard/insights": "insights",
  "/producer/dashboard/tools": "tools",
  "/producer/dashboard/orders": "orders",
  "/producer/dashboard/events": "events",
  "/producer/dashboard/experiences": "experiences",
  "/producer/dashboard/group-buys": "group_buys",
  "/producer/dashboard/recipes": "recipes",
  "/producer/dashboard/rescue": "rescue",
  "/producer/dashboard/reviews": "reviews",
  "/producer/dashboard/google-profile": "google_profile",
  "/producer/dashboard/share": "share",
  "/producer/dashboard/offer": "offer",
  "/producer/dashboard/punch-card": "punch_card",
  "/producer/dashboard/followers": "followers",
  "/producer/dashboard/whats-new": "whats_new",
});

/**
 * Edit-page cards, linked as /producer/dashboard/edit#<anchor>: anchor → the
 * full message key of the card's words. The only list on this side (MEH-4821).
 * @type {Readonly<Record<string, string>>}
 */
export const OWNER_ANCHORS = Object.freeze({
  "images": "dashboard.producer.images.heading",
  "bio": "dashboard.producer.description_card.heading",
  "tags": "dashboard.producer.tags.heading",
  "owner-story": "dashboard.producer.owner_story.heading",
  "locations": "settings.locations.section_heading",
  "products": "settings.products.section_heading",
  "license": "admin.producers.verified.doc_license",
  "kashrut": "admin.producers.review.evidence.kashrut",
  "hours": "producer.detail.hours.heading",
  "delivery": "group_buys.delivery.heading",
  "payment-info": "dashboard.producer.payment_info.heading",
  "questions": "diet_pages.faq_heading",
  "faq": "dashboard.producer.faq.heading",
  "categories": "admin.producers.table.columns.categories",
  "contact-channels": "chat.pages.contact",
  "business-name": "dashboard.producer.name_change.heading",
  "pricing": "dashboard.producer.pricing.heading",
  "certificates": "dashboard.producer.certificates.heading",
  "supervisors": "dashboard.producer.supervisors.heading",
});

/** The owner guides the assistant answers from (read_guide): path → guide key. */
/** @type {Readonly<Record<string, string>>} */
const GUIDE_PAGES = Object.freeze(Object.fromEntries(dashboardGuideRows().map((g) => [g.href, g.key])));

const UUID_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi;

/**
 * The screen a dashboard URL belongs to: a sub-page («אירוע חדש», a print
 * view) answers its parent, so the assistant hears one of OWNER_PAGES.
 * @param {string} pathname locale-stripped
 * @returns {string | null}
 */
export function ownerSectionFor(pathname) {
  const path = String(pathname || "").replace(UUID_SEGMENT, "/[id]").replace(/\/$/, "");
  if (OWNER_PAGES[path]) return path;
  const parent = /** @type {Record<string, string>} */ (DASHBOARD_SUBPAGES)[path];
  return parent && OWNER_PAGES[parent] ? parent : null;
}

// A path (same shape as site-pages.js PATH_RE); an #anchor right after it is
// read separately with ANCHOR_RE, so neither pattern nests a quantifier.
const PATH_RE = /(?<![A-Za-z0-9/:.])\/[a-z][a-z0-9/-]*/g;
const ANCHOR_RE = /#[a-z-]+/y;

/**
 * @typedef {{ type: "text", value: string }
 *   | { type: "link", href: string, ns: "owner" | "anchor" | "site" | "guide", key: string }} OwnerPart
 */

/** @param {string} raw @returns {Omit<Extract<OwnerPart, { type: "link" }>, "type"> | null} */
function resolve(raw) {
  const [path, anchor] = raw.split("#");
  if (anchor !== undefined) {
    if (path !== "/producer/dashboard/edit" || !OWNER_ANCHORS[anchor]) return null;
    return { href: raw, ns: "anchor", key: OWNER_ANCHORS[anchor] };
  }
  if (OWNER_PAGES[path]) return { href: path, ns: "owner", key: OWNER_PAGES[path] };
  // Before the site's list, which holds the guides too (MEH-4821): here a guide keeps its own name.
  if (GUIDE_PAGES[path]) return { href: path, ns: "guide", key: GUIDE_PAGES[path] };
  if (SITE_PAGES[path]) return { href: path, ns: "site", key: SITE_PAGES[path] };
  return null;
}

/**
 * @param {string} text
 * @returns {OwnerPart[]}
 */
export function splitOwnerLinks(text) {
  const src = String(text ?? "");
  /** @type {OwnerPart[]} */
  const parts = [];
  let last = 0;
  for (const match of src.matchAll(PATH_RE)) {
    let raw = match[0];
    ANCHOR_RE.lastIndex = (match.index ?? 0) + raw.length;
    const anchor = ANCHOR_RE.exec(src);
    if (anchor) raw += anchor[0];
    else while (raw.endsWith("/") || raw.endsWith("-")) raw = raw.slice(0, -1);
    const link = resolve(raw);
    if (!link) continue;
    const start = match.index ?? 0;
    if (start > last) parts.push({ type: "text", value: src.slice(last, start) });
    parts.push({ type: "link", ...link });
    last = start + raw.length;
  }
  if (last < src.length) parts.push({ type: "text", value: src.slice(last) });
  return parts;
}

/**
 * Open an edit card on the screen she is already on. Next's router changes
 * the hash with pushState, which fires no `hashchange`, so the edit hub would
 * not open the card; setting location.hash does fire it.
 * The same card twice leaves the hash as it is, so the event is sent by hand.
 * @param {string} anchor
 */
export function openEditCard(anchor) {
  if (typeof globalThis.location === "undefined") return;
  if (globalThis.location.hash === `#${anchor}`) globalThis.dispatchEvent(new Event("hashchange"));
  else globalThis.location.hash = anchor;
}
