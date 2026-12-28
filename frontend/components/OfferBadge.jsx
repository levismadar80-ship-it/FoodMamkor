// @ts-check
/**
 * OfferBadge — MEH-1823 chunk 3.
 *
 * Purpose:  Render a business's single active offer: a `line` under the
 *           status in the business-page header (MEH #2659; it was a `badge`
 *           above the delivery block until then), a short `chip` on
 *           ProducerCard, and the framed `badge` (default).
 * Does NOT: decide whether the offer is live. The server already did — an
 *           offer outside its window is filtered out server-side
 *           (Producer.active_offer, models.py) and never reaches the client.
 *           The window check below is defence in depth for a leaked payload,
 *           not the mechanism. It reads "window", not "expiry", because the
 *           one-sided version of this sentence is what let the start boundary
 *           go missing for a whole ticket while the header still sounded
 *           complete.
 * Related:  frontend/components/DeliveryBlock.jsx:271-280 (the isolated-amount
 *           reasoning this file reuses).
 * History:  MEH-1823 (creation, chunk 3/3).
 *
 * ZERO VISUAL CHANGE when there is no offer: every caller renders nothing at
 * all, rather than an empty wrapper that would still take flow space.
 */
"use client";

import { Gift } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import useIsraelToday from "@/lib/use-israel-today";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

// The typed vocabulary, mirrored from schemas.py OFFER_TYPES / THRESHOLD_UNITS.
// An unknown value renders nothing rather than a raw key — a backend that grows
// a sixth type must not leak "offer.text.new_type" onto a consumer surface.
const OFFER_TYPES = new Set([
  "free_delivery_above",
  "gift_above",
  "first_order",
  "pickup_discount",
  "custom",
]);

// MEH-1898. `custom` is the fifth type and the only one the platform has no
// sentence for: the other four resolve to `offer.text.*` / `offer.text_with.*`,
// which this file owns and can guarantee. For `custom` the owner wrote the
// words herself, so her `headline` IS the offer text — promoted from the
// secondary line it occupies under every other type, not shown twice.
//
// It is therefore deliberately ABSENT from the i18n bundles: there is no
// `offer.text.custom` and there must not be one. A placeholder string there
// would be the failure this whole file guards against — a headline-less custom
// offer would render platform copy the owner never wrote, over a Gift icon,
// asserting a benefit nobody promised. With no key, the empty case has only one
// possible outcome, which is the correct one: render nothing.
const CUSTOM = "custom";
const UNITS = new Set(["ils", "units", "liters", "kg"]);

// Split marker for the {amount} placeholder. The translated sentence puts the
// number mid-phrase in Hebrew, so the amount sits in its own isolated span, in
// the page's direction (not <bdi>: «150 ₪» has no letters, so it would read
// left-to-right). A span rather than U+2066/U+2069, which land in textContent
// invisibly and break getByText and Playwright assertions.
// Written as an explicit \u escape, never as the invisible literal: MEH-1373
// hit exactly this in alerts.py, where ZWJ/VS16 sat unescaped inside a
// character class and copy-paste, linters and merges silently dropped or
// duplicated them. It also must not be "" — an empty separator makes
// split() return every character individually. The marker never reaches
// textContent: the sentence is split ON it, so it is consumed.
const AMOUNT_SLOT = "\u0001";

// MEH-1983: `israelToday` used to live here as a private function. It moved to
// lib/israel-date.js unchanged, because two vacation-date pickers needed the
// same answer and were computing it from the UTC date instead — the exact
// mistake this helper's docstring had been warning against. One owner now.

// MEH-2676: the date-window half of the guard below, shared with
// freeDeliveryThreshold() so ProducerCard cannot show a threshold for an offer
// this component would hide.
// MEH-3861: `today` comes from the caller's useIsraelToday(), so a card in
// cached HTML hydrates with the day it was drawn with.
function isWithinWindow(offer, today) {
  if (offer.expires_at && offer.expires_at < today) return false;
  if (offer.starts_at && offer.starts_at > today) return false;
  return true;
}

/**
 * MEH-2676 — the free-delivery threshold a card should fold into its delivery
 * row, or null. Returns { value, unit } only for a live `free_delivery_above`
 * offer that carries a valid threshold. A threshold-less free-delivery offer
 * returns null: its chip («משלוח חינם») is short and never truncates.
 *
 * @param {any} offer
 * @param {string} today `YYYY-MM-DD` in Israel, from useIsraelToday().
 */
export function freeDeliveryThreshold(offer, today) {
  if (!offer || offer.offer_type !== "free_delivery_above") return null;
  if (offer.threshold_value == null || !UNITS.has(offer.threshold_unit)) return null;
  if (!isWithinWindow(offer, today)) return null;
  return { value: offer.threshold_value, unit: offer.threshold_unit };
}

/**
 * Whether the business card's photo shows this offer. Not a free-delivery total
 * (the delivery line says it) and not a first-order promo (business page only).
 * @param {any} offer
 * @param {string} today `YYYY-MM-DD` in Israel, from useIsraelToday().
 */
export function isPhotoOffer(offer, today) {
  if (!offer || !OFFER_TYPES.has(offer.offer_type) || offer.offer_type === "first_order") return false;
  if (offer.offer_type === CUSTOM && !(offer.headline ?? "").trim()) return false;
  return isWithinWindow(offer, today) && !freeDeliveryThreshold(offer, today);
}

export default function OfferBadge({ offer, variant = "badge", className = "" }) {
  const t = useTranslations("producer.offer");
  const today = useIsraelToday();
  if (!offer || !OFFER_TYPES.has(offer.offer_type)) return null;

  // Defence in depth only — see "Does NOT" above. Date-only comparison against
  // the *Israel* date, so the viewer's own timezone cannot shave a day off a
  // live offer, nor extend a dead one past its last Israel day.
  //
  // BOTH ends of the window, not one. This guard used to check `expires_at`
  // alone while calling itself defence in depth, so a leaked not-yet-started
  // offer would have rendered as live — the server-side half of exactly this
  // omission was already fixed once, in Producer.active_offer (models.py:395).
  // The leak is not reachable today (the server filters both ends), but a
  // comment promising a two-sided check over a one-sided one is what makes the
  // next reader trust a guarantee that is not there.
  if (!isWithinWindow(offer, today)) return null;

  // MEH-1898 — the `custom` branch, and the empty case it exists to catch.
  //
  // `.trim()`, because a headline of "   " is not words. The backend accepts it
  // as a non-empty string (schemas.py `_validate_headline` strips and returns
  // None for an empty result, but a caller bypassing that layer — a seed, an
  // import, a psql session — is exactly what the DB CHECKs exist for and the
  // CHECKs say nothing about headlines). Rendering whitespace would produce a
  // Gift icon next to a blank line, which reads as a broken offer rather than
  // as no offer.
  //
  // The backend accepts a headline-less `custom` row on purpose (uniform
  // validation — see ProducerOfferCreate's docstring), so this is not a
  // can't-happen guard: it is the surface that makes that permissiveness safe.
  // The dashboard requires the headline client-side, so an owner cannot reach
  // this state through the UI; a row that reaches it any other way disappears
  // instead of misrepresenting the business.
  const isCustom = offer.offer_type === CUSTOM;
  const customText = isCustom ? (offer.headline ?? "").trim() : "";
  if (isCustom && !customText) return null;

  // `!= null` and not truthiness: threshold_value is a positive integer or
  // null, and a truthiness test would be one refactor away from swallowing a
  // legitimate value. The pair is both-or-neither by DB CHECK, so testing one
  // of the two is enough — but the unit is validated before use anyway.
  //
  // Not consulted for `custom`: the backend permits a threshold on every type
  // (Sapir, 02/08) and the dashboard hides the fields rather than clearing a
  // stored one, so a `custom` row CAN carry a threshold. There is no sentence
  // to interpolate it into, so it is not rendered — the owner's words are the
  // whole text, exactly as she wrote them.
  const hasThreshold =
    !isCustom && offer.threshold_value != null && UNITS.has(offer.threshold_unit);

  let content;
  if (isCustom) {
    content = keepNumbersWhole(customText);
  } else if (hasThreshold) {
    // The whole "number + unit" is ONE message, not a JS-side concatenation, so
    // the count can select a form: threshold_value is a positive integer, so 1
    // is reachable and «1 יחידות» must not be renderable. `units.*` stays the
    // bare label for the dashboard's unit <select>, which has no count.
    const amount = t(`unit_amount.${offer.threshold_unit}`, {
      count: offer.threshold_value,
    });
    const [before, after] = t(`text_with.${offer.offer_type}`, {
      amount: AMOUNT_SLOT,
    }).split(AMOUNT_SLOT);
    content = (
      <>
        {before}
        <span className="[unicode-bidi:isolate]">{amount}</span>
        {after}
      </>
    );
  } else {
    content = t(`text.${offer.offer_type}`);
  }

  // First in the line of badges on the business card's photo: a long offer takes
  // two lines and then «…» (Sapir 28/12); the business page has it whole.
  if (variant === "photo") {
    return (
      <span
        data-testid="offer-chip"
        className={`inline-flex min-w-0 items-start gap-1 rounded-xl border border-primary/30 bg-surface-card px-2 py-0.5 text-xs font-semibold text-primary-dark ${className}`}
      >
        <Gift size={12} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
        <span className="min-w-0 line-clamp-2 [overflow-wrap:anywhere]" data-photo-lead="">{content}</span>
      </span>
    );
  }

  if (variant === "chip") {
    // MEH-2602: max-w-full + the text's min-w-0 keep the chip inside the card.
    // An owner's own offer is often longer than a narrow card, and one line cut
    // the part that says what you get. Two lines say it; the whole offer is on
    // the business page (MEH-4467, Sapir 28/12: four lines were too long).
    return (
      <span
        data-testid="offer-chip"
        className={`inline-flex w-fit max-w-full items-start gap-1 rounded-lg bg-primary/10 border border-primary/30 text-primary-dark px-2 py-0.5 text-xs font-semibold ${className}`}
      >
        <Gift size={12} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
        <span className="min-w-0 break-words line-clamp-2">{content}</span>
      </span>
    );
  }

  // MEH #2659: `line` — the business page shows the offer in its header, right
  // under the status line (Sapir, 04/11: Wolt / Uber Eats / Etsy put a store's
  // offer by its name, where the visitor decides). No frame and no fill, so it
  // reads as a fact of the business and not as an ad (ADR-027).
  if (variant === "line") {
    return (
      <p
        data-testid="offer-line"
        className={`flex items-start gap-1.5 text-sm text-primary ${className}`}
      >
        <Gift size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-0.5" />
        <span>
          <span className="font-semibold">{content}</span>
          {!isCustom && offer.headline ? (
            <span className="block text-fg-muted text-xs mt-0.5" data-testid="offer-headline">
              {offer.headline}
            </span>
          ) : null}
        </span>
      </p>
    );
  }

  return (
    <div
      data-testid="offer-badge"
      className={`inline-flex items-start gap-2 rounded-md bg-primary/10 border border-primary/30 px-3 py-2 text-sm text-primary-dark ${className}`}
    >
      <Gift size={18} weight="fill" aria-hidden="true" className="shrink-0 mt-0.5" />
      <span>
        <span className="font-semibold">{content}</span>
        {/* The owner's free-text line, when she wrote one. Secondary to the
            typed sentence above it, never a replacement for it — the typed
            string is the part the platform can guarantee.

            MEH-1898: skipped for `custom`, which has no typed sentence, so the
            headline was already promoted INTO `content` above. Without the
            `!isCustom` guard the same string renders twice — once bold, once
            muted underneath it. */}
        {!isCustom && offer.headline ? (
          <span className="block text-fg-muted text-xs mt-0.5" data-testid="offer-headline">
            {offer.headline}
          </span>
        ) : null}
      </span>
    </div>
  );
}
