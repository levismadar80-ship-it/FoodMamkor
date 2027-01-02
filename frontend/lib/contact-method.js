// @ts-check
/**
 * Primary contact method helpers (MEH-17). Pure functions — no React.
 *
 * Producers pick one of whatsapp | phone | website | email | instagram |
 * facebook | external_order | reservation as the CTA channel (MEH-296 added
 * instagram / facebook / external_order, MEH-4564 the booking link). ProducerDetail renders it as the big primary button;
 * ProducerCard highlights the matching icon.
 */

import { normalizePhone, getWhatsAppHref } from "@/lib/utils";
import { instagramUrl } from "@/lib/social-links";
import { isMehamakorLink } from "@/lib/own-page-link";
import SHARED from "@/lib/server-constants.json";

// MEH-2753: keys only. The labels that used to sit here had no reader; the
// words a person sees are `contact_cta.<key>` in messages/{he,en}.json.
// The keys and their fallback order are the server's
// (app.constants.CONTACT_METHODS, via the generated server-constants.json).
export const CONTACT_METHODS = SHARED.contact_methods.map((key) => ({ key }));

/** The DECLARED method — "whatsapp" for old rows (NULL column). Internal. */
function declaredMethod(producer) {
  const m = producer?.primary_contact_method;
  return CONTACT_METHODS.some((c) => c.key === m) ? m : "whatsapp";
}

/**
 * MEH-4147 (Sapir 02/12, ארץ גשור): the host of a stored URL field, lower-case,
 * without `www.` — "Shop.Site.co.il/order" → "shop.site.co.il". "" → null.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function urlHost(raw) {
  const v = (raw || "").trim().toLowerCase();
  if (!v) return null;
  return v.replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0] || null;
}

/**
 * MEH-4147: the order form lives on the business's own website (same host).
 * Then «אתר» and «טופס הזמנות» are one place: the page shows it once, and an
 * order-form button wears the website's globe, which is what its label
 * («להזמנה באתר של העסק») already says.
 * @param {any} producer
 */
export function orderFormOnWebsite(producer) {
  const form = urlHost(producer?.external_order_form);
  return Boolean(form) && form === urlHost(producer?.website);
}

const SITE_PAIR = new Set(["website", "external_order"]);

/**
 * MEH-4147: a secondary channel that opens the same site as the main button
 * (website ↔ an order form on that website) — drawing it again showed «אתר»
 * twice. Callers drop it from the channel row.
 * @param {string} channelKey
 * @param {any} producer
 */
export function duplicatesPrimary(channelKey, producer) {
  const primary = getPrimaryMethod(producer);
  return (
    channelKey !== primary &&
    SITE_PAIR.has(channelKey) &&
    SITE_PAIR.has(primary) &&
    orderFormOnWebsite(producer)
  );
}

/** Coerce a bare / protocol-less URL field into a safe https href; "" → null.
 *  (A stored value without a scheme must never become an in-site relative path.) */
export function httpUrl(raw) {
  const v = (raw || "").trim();
  if (!v) return null;
  return v.startsWith("http") ? v : `https://${v}`;
}

/**
 * MEH-3461: the ONE `tel:` builder. Separators (spaces, dashes, brackets) are
 * dropped, so a dialler gets the digits and a leading `+`, whatever way the
 * number was typed. Five files used to build their own, three ways.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function telHref(raw) {
  const digits = String(raw ?? "").replace(/[^\d+]/g, "");
  return digits ? `tel:${digits}` : null;
}

/**
 * MEH-2991: the ONE table of contact hrefs, for every entity that carries the
 * business contact fields (a business, an organizer — both Producer rows).
 * The href for one channel, or null when the entity lacks the field that
 * channel needs. Pure; the channel is given, not read from the entity.
 * Before this the business page (ContactCard), the organizer page and this
 * file each held their own copy of these rules.
 *
 * `whatsapp_group` (the «עדכונים» link) is a channel but never a PRIMARY
 * method — it is not in CONTACT_METHODS.
 *
 * DO NOT build `tel:` / `mailto:` / wa.me hrefs in a page — call this
 * (guarded by __tests__/ContactChannelsOneOwner.test.js).
 */
export function contactHref(method, producer, waMessage = "") {
  switch (method) {
    case "whatsapp": {
      const digits = normalizePhone(producer.phone);
      if (!digits) return null;
      // MEH-1559 converged the referral prefill on "הגעתי דרך מהמקור"
      // (MEH-1535). MEH-2753 did the i18n follow-up: the text is
      // `contact_cta.wa_greeting`, passed in by the caller.
      return getWhatsAppHref(digits, waMessage);
    }
    case "phone":
      return telHref(producer.phone);
    // MEH-4147: a website or order form that points back at Mehamakor is a
    // loop (the button reopens the same page). MEH-3999 refuses a NEW one on
    // save; a row stored before it (or by an admin) is dropped here, so no
    // surface can render it.
    case "website":
      return isMehamakorLink(producer.website) ? null : httpUrl(producer.website);
    case "email": {
      const email = (producer.contact_email || "").trim();
      if (!email) return null;
      return `mailto:${email}`;
    }
    case "instagram":
      // MEH-296 stripped the leading "@" here; MEH-2174 moved that rule into
      // lib/social-links.js so this surface, ContactCard and the outreach
      // table cannot drift apart. Returns null when there is no handle.
      return instagramUrl(producer.instagram);
    case "facebook":
      return httpUrl(producer.facebook);
    // MEH-4564: a link only, not in CONTACT_METHODS (never the main button).
    case "tiktok":
      return httpUrl(producer.tiktok);
    case "external_order":
      return isMehamakorLink(producer.external_order_form) ? null : httpUrl(producer.external_order_form);
    // MEH-4564: the table-booking link; same loop guard as the order form.
    case "reservation":
      return isMehamakorLink(producer.reservation_url) ? null : httpUrl(producer.reservation_url);
    case "whatsapp_group":
      return httpUrl(producer.whatsapp_group);
    default:
      return null;
  }
}
const hrefFor = contactHref;

/**
 * MEH-2836: the ONE resolver for "which channel does the contact button use".
 * The declared method if the business has the data it needs; else the first
 * method in CONTACT_METHODS order that has data; else null (no contact detail
 * at all). Before this, a business with no WhatsApp number (the default for
 * old rows) got NO button at all, even with a website, email or Instagram —
 * «מעדניית בן שמן» on staging showed a sticky bar with only its rating.
 * @returns {string|null}
 */
export function getResolvedMethod(producer) {
  if (!producer) return null;
  const declared = declaredMethod(producer);
  if (hrefFor(declared, producer)) return declared;
  const fallback = CONTACT_METHODS.find((c) => hrefFor(c.key, producer));
  return fallback ? fallback.key : null;
}

// A website, an order form or a booking page is not a place to write to, so it
// is skipped. With one of those as the main channel the number may be a
// landline: a call before WhatsApp.
const TALK = ["phone", "whatsapp", "email", "instagram", "facebook"];

/**
 * The channel that reaches a person: the business's own choice when it is one,
 * else the first it has. For a question or a problem, never for ordering.
 * @param {any} producer @returns {string | undefined}
 */
export function talkMethod(producer) {
  const main = getResolvedMethod(producer);
  return main && TALK.includes(main) ? main : TALK.find((method) => producer && hrefFor(method, producer));
}

/**
 * One channel's link with `message` already written in it, where the channel
 * can carry one: WhatsApp and a mail.
 * @param {string} method @param {any} producer @param {string} message @returns {string | null}
 */
export function messageHref(method, producer, message) {
  const href = hrefFor(method, producer, message);
  return href && method === "email" ? `${href}?body=${encodeURIComponent(message)}` : href;
}

/**
 * The channel the contact button uses — the RESOLVED method (MEH-2836), so the
 * label, href, CTA variant, external flag and the WhatsApp beacon/unlock all
 * agree. With no contact detail at all it falls back to the declared method
 * (whatsapp for old rows); the href is null then, and callers hide the button.
 */
export function getPrimaryMethod(producer) {
  return getResolvedMethod(producer) ?? declaredMethod(producer);
}

/**
 * Build the href for the primary CTA (the resolved method). Returns null when
 * the producer has no contact detail at all — caller hides the button.
 *
 * MEH-2753: `waMessage` is the WhatsApp prefill, already translated by the
 * caller — `t("contact_cta.wa_greeting", { name })`. This helper stays pure
 * (no React, no i18n). Callers that only test whether a CTA exists may omit it.
 */
export function getPrimaryContactHref(producer, waMessage = "") {
  const method = getResolvedMethod(producer);
  return method ? hrefFor(method, producer, waMessage) : null;
}

/**
 * CTA label for the primary contact button. `t` is a ROOT-namespace
 * translator; the words are `contact_cta.<method>` (MEH-2753). Copy history,
 * kept with the strings' owners: MEH-2634 named the WhatsApp channel;
 * MEH-76 chunk 2 made website read «להזמנה באתר»; MEH-296 locked the
 * instagram / facebook / external_order lines.
 */
export function getPrimaryContactLabel(producer, t) {
  const method = getPrimaryMethod(producer);
  // MEH-4147 (Sapir 02/12): an order form that is NOT on the business's own
  // website (mypips, Google Forms…) is «להזמנה בטופס העסק»; «באתר של העסק»
  // stays for a form on the website.
  if (method === "external_order" && !orderFormOnWebsite(producer)) {
    return t("contact_cta.external_order_form");
  }
  return t(`contact_cta.${method}`);
}

/**
 * True when WhatsApp is the channel the contact button uses (MEH-2154). Since
 * MEH-2836 that is the RESOLVED method: a business that declared WhatsApp but
 * has no number gets no WhatsApp chips (they could not have worked anyway).
 *
 * Lives here, beside getPrimaryMethod / isPrimaryExternal, because it is a
 * statement about the contact channel and this module is the single owner of
 * that fact — a second copy in a component is the "two parallel mechanisms"
 * smell (workflow.md § Smell #1).
 *
 * DO NOT reimplement as `producer.primary_contact_method === "whatsapp"`. That
 * strict form answers a different question: `primary_contact_method` is
 * `Column(String(20), default="whatsapp")` (backend models.py:71), a
 * Python-side default, so a row that predates the column or was written around
 * the ORM reads NULL — and NULL has always BEHAVED as WhatsApp everywhere,
 * because every consumer goes through getPrimaryMethod's fallback above. The
 * strict comparison would silently strip the WhatsApp chips from those rows.
 */
export function isWhatsAppPrimary(producer) {
  return getPrimaryMethod(producer) === "whatsapp";
}

/** True when the primary CTA will open in a new tab (not wa.me/tel/mailto). MEH-2988: by method. */
export function isExternalMethod(method) {
  // MEH-296: instagram/facebook/external_order also open in a new tab.
  return ["website", "instagram", "facebook", "external_order", "reservation"].includes(method);
}

export function isPrimaryExternal(producer) {
  return isExternalMethod(getPrimaryMethod(producer));
}
