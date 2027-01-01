// @ts-check
/**
 * Analytics beacons for any /producer surface.
 *
 * MEH-2159: the module is no longer contact-only. It also carries
 * trackProducerView, the PAGE-VIEW beacon — see call pattern 4 below. The
 * name `contact-tracking.js` is kept because every import site would
 * otherwise churn for no behavioural gain; this paragraph is the pointer.
 *
 * Originally introduced under app/producer/[id]/lib/contact-tracking.js
 * during MEH-407 Phase 2 PR2 (ProducerDetail split). Promoted to the
 * shared frontend/lib/ in MEH-407 Phase 2 PR3 so the /map surface can
 * call pingWhatsAppBeacon from DesktopMiniPopup + the mobile-sheet
 * pinned-card without a route-cross-route import.
 *
 * Three call patterns currently consume this module:
 *
 *   1. trackContactClick(producerId, method) — POST to /api/.../contact-click
 *      with optional bearer token. Used by the ContactCard circles
 *      (phone / instagram / website / email).
 *
 *   2. pingWhatsAppBeacon(producerId) — POST to .../whatsapp-click. When a
 *      bearer token is present it uses fetch(keepalive:true) with the
 *      Authorization header so the click is attributed to the logged-in user
 *      (MEH-1426); with no token it falls back to sendBeacon (anonymous click,
 *      user_id=NULL). Called from the primary-CTA sites: ProducerDetail inline
 *      + sidebar (ContactCard) and the mobile sticky bar. (The /map
 *      DesktopMiniPopup was retired in MEH-1010 — no map WhatsApp CTA exists.)
 *
 *   3. markWhatsAppClickedLocal(producerId) — localStorage write that
 *      unlocks the review form. Called from ProducerDetail's inline +
 *      sidebar primary CTA, and (MEH-1886) from every WhatsApp deep-link in
 *      WhatsAppQuestionChips — a chat opened from a question chip is a real
 *      conversation, and a composed question is a stronger signal than a bare
 *      click. The in-page ANSWER disclosures in that component fire neither
 *      helper: nothing was opened. The mobile sticky bar AND the /map WhatsApp
 *      sites still deliberately omit this — see StickyContactBar.jsx and
 *      DesktopMiniPopup.jsx for the matching TODOs.
 *
 *   4. trackProducerView(producerId, referrer) — POST to .../view, one per
 *      page load, fired from useProducerData. MEH-2159 moved view counting
 *      off GET /producers/{id}: as a side effect of a read it depended on
 *      which endpoint happened to be called, so /{slug} counted nothing,
 *      /producer/{uuid} counted twice (SSR + client), and the SSR row
 *      carried no Authorization header so the owner's own visit slipped
 *      past is_internal_viewer. A browser beacon is one event per load, on
 *      both routes, always carrying the token when there is one.
 *
 * All helpers are fail-soft — every external surface is wrapped so a
 * failed beacon, fetch, or storage write cannot break the user flow.
 */

import { recordContact } from "@/lib/contact-history";
import { trackEvent } from "@/lib/analytics";
import { isCountedVisit } from "@/lib/counted-visit"; // MEH-4467
import { externalSourceTag } from "@/lib/traffic-source";
import { ifVisitor } from "@/lib/viewer"; // MEH-4467

/**
 * MEH-4613: the site search that led here — ProducerCard adds `?st=` to a
 * card link on a search's results. Sent back with the view and the contact
 * clicks so the owner sees which searches turned into visits and contacts.
 * The server only adds to a term a real search already stored, and drops
 * anything with a digit, «@» or «/».
 */
export function searchTermTag() {
  try {
    const raw = new URLSearchParams(globalThis.location?.search || "").get("st");
    const term = raw ? raw.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    return term.length >= 2 ? term : null;
  } catch {
    // no readable query string: the click goes out without a search term
    return null;
  }
}

export function trackContactClick(producerId, method) {
  if (!producerId) return;
  // MEH-2999: any contact channel opens the first-review gate server-side
  // (reviews.py, MEH-2204), so it unlocks the review form here too.
  markContactedLocal(producerId, method);
  postContactClick(producerId, method);
}

/**
 * MEH-4094: re-send a contact click the visitor already made (ReviewsSection,
 * when the review form opens, MEH-2999) — the server row only. Not a new
 * contact: no `contact_clicked` event, no new time in contact-history.
 */
export function resendContactClick(producerId, method) {
  if (!producerId || !method) return;
  postContactClick(producerId, method);
}

function withSearchTerm() {
  const term = searchTermTag();
  return term ? { search_term: term } : {};
}

function postContactClick(producerId, method) {
  if (!isCountedVisit()) return;
  // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  try {
    fetch(`/api/producers/${producerId}/contact-click`, {
      method: "POST",
      headers,
      body: JSON.stringify({ method, ...withSearchTerm() }),
      keepalive: true,
    }).catch(() => { /* a lost click count is not worth a message or a retry; keepalive already tries past unload */ });
  } catch {
    // tracking is best-effort
  }
}

export function pingWhatsAppBeacon(producerId, city = null) {
  if (!producerId || !isCountedVisit()) return;
  // MEH-1677: `city` is sent ONLY by CoverageRequestCta. When present the call
  // must carry a JSON body, and navigator.sendBeacon cannot set
  // Content-Type: application/json (it sends text/plain, which FastAPI rejects
  // with 422) -- so a city forces the fetch(keepalive) path even when there is
  // no token. Ordinary WhatsApp clicks pass no city and keep their existing
  // behaviour byte for byte, which is why the parameter defaults to null
  // rather than to "".
  const coverageCity = typeof city === "string" && city.trim() ? city.trim() : null;
  // MEH-4613: a search term is a JSON body too, so it takes the same path.
  const term = searchTermTag();
  const body = {
    ...(coverageCity ? { city: coverageCity } : {}),
    ...(term ? { search_term: term } : {}),
  };
  const hasBody = Object.keys(body).length > 0;
  // MEH-1426: sendBeacon cannot attach an Authorization header, so a logged-in
  // click landed with user_id=NULL and could never satisfy the reviews WA-gate
  // (reviews.py guard 3). When a token is present, POST via fetch(keepalive:true)
  // — same pattern as trackContactClick above — so the click is attributed to the
  // user AND survives the wa.me navigation.
  //
  // MEH-1677 CORRECTED the last line of this note. It used to read: "The
  // whatsapp-click endpoint takes no body (producer_id is the path param), so
  // none is sent." That was true until the coverage CTA needed to send a city.
  // What holds NOW: the body is CONDITIONAL — absent when there is no city
  // (so the token-only path is byte-identical to before), and
  // JSON.stringify({city}) when there is one. The endpoint still accepts no
  // body at all, which is what keeps the anonymous sendBeacon path below
  // working; only a city forces fetch(keepalive) even without a token,
  // because sendBeacon cannot set Content-Type: application/json.
  // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  if (token || hasBody) {
    /** @type {Record<string, string>} */
    const headers = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    if (hasBody) headers["Content-Type"] = "application/json";
    try {
      fetch(`/api/producers/${producerId}/whatsapp-click`, {
        method: "POST",
        headers,
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
        keepalive: true,
      }).catch(() => { /* a lost count is not worth a message or a retry; keepalive already tries past unload */ });
    } catch {
      // tracking is best-effort
    }
    return;
  }
  // Anonymous fallback — no token to attach, so sendBeacon is fine (user_id stays
  // NULL, a legitimate anonymous click).
  if (typeof navigator !== "undefined" && navigator.sendBeacon) {
    try {
      navigator.sendBeacon(`/api/producers/${producerId}/whatsapp-click`);
    } catch {
      // tracking is best-effort
    }
  }
}

export function markWhatsAppClickedLocal(producerId) {
  try {
    localStorage.setItem(`wa_clicked_${producerId}`, "1");
  } catch {
    // private mode / quota — review-form unlock is best-effort
  }
  announceContacted(producerId, "whatsapp");
}

/**
 * A real tap on a contact channel: stamp it for the home review card
 * (MEH-4092) and send `contact_clicked` (MEH-4094, consent-gated in
 * lib/analytics.js; the channel only, never the business or the user).
 */
function noteContact(producerId, channel) {
  recordContact(producerId);
  ifVisitor(producerId, () => trackEvent("contact_clicked", { channel: channel || "unknown" }));
}

// MEH-4092: every contact (WhatsApp here, other channels in markContactedLocal)
// is also stamped in lib/contact-history.js for the home review card.
// MEH-2999: tell an already-mounted ReviewsSection on THIS page. A tel: /
// mailto: tap does not leave the page, so the unlock must not wait for a
// reload (localStorage `storage` events only reach OTHER tabs).
export const CONTACTED_EVENT = "mehamakor:contacted";
function announceContacted(producerId, channel) {
  noteContact(producerId, channel);
  try {
    window.dispatchEvent(new CustomEvent(CONTACTED_EVENT, { detail: { producerId } }));
  } catch {
    // no window (SSR) — nothing is mounted to tell
  }
}

// MEH-2999: the browser half of the first-review gate. The server accepts a
// review after a click on ANY contact channel (reviews.py, MEH-2204), but the
// form used to unlock on the WhatsApp flag alone, so a customer who phoned or
// emailed never saw it. `contacted_<id>` holds the channel, so the form-open
// repair in ReviewsSection can re-send THAT click with the user's token.
// DO NOT unlock the form from a channel the server's gate does not accept.
// The unlock is a hint, not a promise: the server can still drop the click
// (owner / admin viewer, bot UA, rate limit), and then the POST /reviews 403
// is the real answer — same as it has always been for WhatsApp.
function markContactedLocal(producerId, method) {
  if (!producerId || !method) return;
  try {
    localStorage.setItem(`contacted_${producerId}`, method);
  } catch {
    // private mode / quota — review-form unlock is best-effort
  }
  announceContacted(producerId, method);
}

/**
 * How this browser contacted the business: "whatsapp", another channel key,
 * or null. WhatsApp wins when both are set (its re-ping is the older path).
 */
export function contactedMethodLocal(producerId) {
  if (!producerId) return null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- measured with a returning visitor in e2e/flows/50-returning-visitor-no-shift.spec.ts (MEH-3858)
    if (localStorage.getItem(`wa_clicked_${producerId}`) === "1") return "whatsapp";
    // eslint-disable-next-line no-restricted-syntax -- measured with a returning visitor in e2e/flows/50-returning-visitor-no-shift.spec.ts (MEH-3858)
    return localStorage.getItem(`contacted_${producerId}`) || null;
  } catch {
    // cannot read: no earlier contact shown on the card
    return null;
  }
}

/**
 * MEH-2999: one handler for every primary-CTA site (contact card, sticky bar,
 * product sheet). WhatsApp keeps its own endpoint + flag (MEH-1426); every
 * other channel is a contact click — before this, a non-WhatsApp primary CTA
 * recorded nothing at all, so its customers could never pass the review gate.
 */
export function trackPrimaryCtaClick(producerId, method) {
  if (!producerId || !method) return;
  if (method === "whatsapp") {
    pingWhatsAppBeacon(producerId);
    markWhatsAppClickedLocal(producerId);
    return;
  }
  trackContactClick(producerId, method);
}

export function trackProducerView(producerId, referrer) {
  if (!producerId || !isCountedVisit()) return;
  // MEH-4094: the same one-per-load view, to PostHog (consent-gated). Only the
  // `?from=` tag and where the visit came from, never a URL or the business.
  // MEH-4467: an owner on her own page, or an admin, is not counted; with a
  // session the event waits until it is read.
  const props = { from: fromTag(referrer), entry: entrySource() };
  ifVisitor(producerId, () => trackEvent("business_page_viewed", props));
  // Always fetch(keepalive) rather than sendBeacon, even anonymously — unlike
  // whatsapp-click this endpoint takes a JSON body, and sendBeacon cannot set
  // Content-Type: application/json (it sends text/plain, which FastAPI rejects
  // with 422). keepalive gives the same survives-navigation guarantee.
  // eslint-disable-next-line no-restricted-syntax -- the session token, read to send a request or pick a code path; it is never painted
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("token") : null;
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  try {
    fetch(`/api/producers/${producerId}/view`, {
      method: "POST",
      headers,
      // MEH-4609: with no `?from=` tag, send where the visit came from outside
      // the site (google, ai, whatsapp…), one word of a fixed set.
      body: JSON.stringify({ referrer: referrer || externalSourceTag(), ...withSearchTerm() }),
      keepalive: true,
    }).catch(() => { /* a lost visit count is not worth a message or a retry; keepalive already tries past unload */ });
  } catch {
    // tracking is best-effort — a failed view beacon is invisible to the
    // visitor and must not reach Sentry as an error.
  }
}

// The site writes short slugs into `?from=` (ProducerCard.jsx: home, map,
// similar, nearby…). Anyone can hand-craft the link, so anything else is
// "other": no free text reaches PostHog (MEH-4094 review).
const FROM_TAG = /^[a-z][a-z0-9-]{0,31}$/;
export function fromTag(referrer) {
  if (!referrer) return "none";
  return FROM_TAG.test(referrer) ? referrer : "other";
}

/** Refs MEH-4069: an order left the order form. Only the page's `?from=` tag:
 * no order, business or sum of its own (PostHog adds the page's address). */
export function trackOrderSent() {
  trackEvent("order_sent", { from: fromTag(new URLSearchParams(globalThis.location.search).get("from")) });
}

/**
 * "internal" (came from another page of this site), "external" (another
 * site) or "none" (typed, bookmarked, an app). A client-side route change
 * leaves document.referrer at the tab's first load, so when this URL is not
 * the one the tab loaded, the visitor got here inside the site.
 */
export function entrySource() {
  try {
    const [nav] = globalThis.performance?.getEntriesByType?.("navigation") ?? [];
    if (nav?.name && new URL(nav.name).pathname !== globalThis.location.pathname) return "internal";
    if (!document.referrer) return "none";
    return new URL(document.referrer).origin === globalThis.location.origin ? "internal" : "external";
  } catch {
    // no navigation entry or a referrer that is not a URL: the source counts as none
    return "none";
  }
}

/**
 * MEH-2991: count a tap on a contact channel of ANY entity page that shows a
 * business's / organizer's contact details (the organizer page, a workshop's
 * host). WhatsApp → the WhatsApp click beacon; every other channel → the
 * contact-click ping. Before this only the business page counted its clicks,
 * so an organizer's or a host's insights read 0 whatever people did.
 *
 * Review unlock: a WhatsApp tap here does not set the WhatsApp flag; any
 * other channel does, through trackContactClick (MEH-2999) — the server's
 * first-review gate accepts that contact click (reviews.py, MEH-2204).
 */
export function trackChannelClick(producerId, channel) {
  if (!producerId) return;
  if (channel === "whatsapp") {
    pingWhatsAppBeacon(producerId);
    // MEH-4092: a WhatsApp tap here is a contact for the home review card,
    // though it still does not unlock the review form (see above).
    noteContact(producerId, channel);
  } else trackContactClick(producerId, channel);
}
