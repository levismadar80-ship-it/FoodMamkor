// @ts-check
"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Truck, Phone, Clock } from "@phosphor-icons/react";
import { WazeGlyph, GoogleMapsGlyph } from "@/components/NavAppGlyphs";
import { useTranslations } from "next-intl";
import { formatPrice } from "@/lib/utils";
import { pointNameParts } from "@/lib/pickup-point-name";
import { telHref } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking"; // MEH-4467
import { groupDeliveryAreas } from "@/lib/delivery-groups";
import { areWeekDays, daysText } from "@/lib/delivery-days";
import { resolveDeliveryFee } from "@/lib/delivery-fee";
import { getSingleOrderCutoff } from "@/lib/order-window-status";
import DeliveryChecker from "@/components/DeliveryChecker";
import NextDeliveryLine from "@/components/NextDeliveryLine";
import PickupSchedule from "@/components/PickupSchedule"; // MEH-3512
import DeliveryTerms from "@/components/DeliveryTerms"; // MEH-3511
import NationwideZones from "@/components/NationwideZones"; // MEH-3511
import AreaTermsRow, { LIST_ROWS } from "@/components/AreaTermsRow"; // MEH-3511
import { cutoffOfRow, daysOfRow, sharedCutoff, upcomingOfRows } from "@/lib/next-delivery";
import { isDeliveryCheckerOnPage, isDeliveryCheckerUsable } from "@/lib/delivery-coverage";
import WhatsAppUpdatesPill, { whatsappUpdatesHref } from "@/components/WhatsAppUpdatesPill";
import HoursText from "@/components/HoursText";
import PickupGroupLink from "@/components/PickupGroupLink"; // MEH-4195
import { coordsNavLinks } from "@/lib/nav-links";
import Pressable from "@/components/ui/Pressable";
import ShowMore from "@/components/ui/ShowMore";
import { foldLimit } from "@/lib/fold-limit"; // MEH-4467: a fold never hides one row
import FactLine from "@/components/ui/FactLine";
import ExternalLink from "@/components/ui/ExternalLink";
import { collator } from "@/lib/intl-cache";
import { useCityLabel, useNamesLocale } from "@/lib/place-names-context";
import { pickupPointsOf } from "@/lib/producer-points";

// MEH-4467: every row list in the block (areas and pickup) is plain rows with a
// line between them (AreaTermsRow's LIST_ROWS), no frame.
// MEH-2592 C: the 44px logo circles (Waze, Google Maps) on each pickup stop.
const NAV_CIRCLE =
  "inline-flex items-center justify-center w-11 h-11 rounded-full border border-border bg-surface transition hover:bg-green-50 focus-visible:ring-2 focus-visible:ring-primary";

// Index-aligned with lib/order-window-status.js ORDER_DAY_KEYS — resolves a cutoff
// dayIndex to the opening_hours.weekdays.* label ("יום רביעי" / "Wednesday").
const WEEKDAY_SHORT_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * MEH-213 / MEH-1146 chunk B: editorial delivery section shown on
 * ProducerDetail when offers_delivery=true.
 *
 * States:
 *   nationwide=true         → "משלוחים לכל הארץ" badge; with an exclusion
 *                             list (MEH-1255) → "משלוחים לכל הארץ (למעט …)"
 *   areas all city-only     → COMPACT list (MEH-1435): flex-wrap, Hebrew a→ז,
 *                             middot-separated; >15 cities → preview 15 + a
 *                             "show more/less" toggle. No min_order/day anywhere.
 *   areas.length > 0        → dispatch-day PIVOT (MEH-1305 A) via
 *                             groupDeliveryAreas: one shared day hoisted to a
 *                             subline, 2+ days grouped under day headers, and a
 *                             "בתיאום מראש" bucket for dayless rows — so the day
 *                             is stated once and the per-city minimum stands out.
 *   nationwide=false, none  → "משלוחים בתיאום מראש"
 *
 * Plus an optional self-pickup line (invention-fix 6, gated on pickup_points).
 * min_order is rendered via formatPrice (MEH-1140 canonical shekel format).
 *
 * MEH-1646: (a) order-cutoff line — ONLY when order_window has exactly one
 * open day (getSingleOrderCutoff; 2+ days → the "until" day is ambiguous, so
 * no cutoff claim renders — Phase 0 decision). In hoist mode it REPLACES the
 * dispatch_days subline ("מקבלים הזמנות עד {day} {time} · משלוח ביום {day}" —
 * the day is still stated exactly once, MEH-1305 discipline); in group mode
 * it renders WITHOUT the day promise. The MEH-1546 OrderWindowStrip (weekly
 * hours near the header) is NOT duplicated — this line is cutoff framing,
 * that one is a weekly schedule. (b) pickup rows carry a "חינם" tag at the
 * min_order hierarchy (pickup is always free; delivery rows show cost info,
 * pickup rows now do too).
 *
 * MEH-1466: the tertiary WhatsApp order CTA was removed. All three
 * producer-detail WhatsApp CTAs opened the same wa.me, so the delivery
 * section's CTA added ~zero value — the contact card + sticky bar own the
 * single primary "שליחת הודעה" CTA.
 */

// MEH-1903: preview cap for the MEH-1305 editorial area rows, which rendered
// every area unbounded in all three modes. Same progressive-disclosure idiom
// already proven twice in this file — CompactCities (CITY_PREVIEW_LIMIT, :125)
// and PickupRows (PICKUP_PREVIEW_LIMIT, :209): slice + a show-more/show_less
// toggle. Nothing is deleted; the rest is one tap away.
//
// 6 and not the compact list's 15 because these rows are ~7x taller: a city
// row here carries min_order and (under MEH-1772 variance) a per-area fee,
// while a compact entry is a bare middot-separated name.
const AREA_PREVIEW_LIMIT = 6;
// Up to this many drawn rows the list stays open even beside the checker.
const LIST_COLLAPSE_FROM = 2;

// MEH-1903: the area section's show-more/less control. Anatomy is copied from
// CompactCities' toggle verbatim — same Phosphor carets, same aria-expanded and
// text-primary — so the third disclosure surface in this file is
// indistinguishable from the two that predate it.
// REUSES: frontend/components/DeliveryBlock.jsx:147-161 (CompactCities toggle)
//
// MEH-1908: the show-more key is the ONE part that is deliberately NOT shared.
// The three toggles previously read a single `show_all` = "הצג עוד {count} ערים",
// which was wrong twice over: no ICU `plural`, so count=1 rendered "הצג עוד 1
// ערים"; and "ערים" is the wrong noun for pickup points at EVERY count. Each
// consumer now owns a pluralised key naming its own entity.
function AreaToggle({ expanded, onToggle, hiddenCount, t }) {
  return (
    // MEH-3052: the shared ShowMore (inline); min-h-touch replaces mt-2.
    <ShowMore
      size="inline"
      onClick={onToggle}
      expanded={expanded}
      label={expanded ? t("show_less") : t("show_all_areas", { count: hiddenCount })}
    />
  );
}

// MEH-4016: a nationwide business may exclude dozens of cities (Ariel Power:
// 74 on 29/11 — a full phone screen of names). The badge names the first
// EXCLUDED_PREVIEW_LIMIT and the rest sit behind the same show-more toggle the
// compact city list uses; the «יש משלוח אליי?» checker beside it answers for
// one city. Up to EXCLUDED_COLLAPSE_FROM - 1 cities the badge stays whole.
const EXCLUDED_PREVIEW_LIMIT = 6;
const EXCLUDED_COLLAPSE_FROM = 9;
const NATIONWIDE_BADGE_CLASS =
  "inline-flex items-center gap-1.5 bg-green-50 text-text border border-border rounded-md text-sm px-3 py-1.5 font-medium";

function NationwideExcept({ excluded, t }) {
  const [expanded, setExpanded] = useState(false);
  const cityLabel = useCityLabel();
  const collapsible = excluded.length >= EXCLUDED_COLLAPSE_FROM;
  const shown = collapsible && !expanded ? excluded.slice(0, EXCLUDED_PREVIEW_LIMIT) : excluded;
  const cities = shown.map(cityLabel).join(", ") + (shown.length < excluded.length ? "…" : "");
  return (
    <div className="mb-4 flex flex-col items-start gap-1" data-testid="nationwide-except">
      <span className={NATIONWIDE_BADGE_CLASS}>
        {t("nationwide_except", { cities })}
      </span>
      {collapsible && (
        // REUSES: CompactCities' toggle below — same ShowMore, same keys.
        <ShowMore
          size="inline"
          onClick={() => setExpanded((v) => !v)}
          expanded={expanded}
          label={
            expanded
              ? t("show_less")
              : t("show_all_cities", { count: excluded.length - EXCLUDED_PREVIEW_LIMIT })
          }
        />
      )}
    </div>
  );
}

// MEH-1903: apply the cap ACROSS a list of day groups rather than within each
// one — the criterion is the total number of visible rows, so a single toggle
// can honestly name how many rows remain.
//
// Walks in the order given (day groups first, "arranged" bucket last) and stops
// once the budget is spent. A group whose rows all fall past the cap drops out
// ENTIRELY, header included — rendering a day heading over zero rows would state
// a dispatch day the reader cannot act on, which is the opposite of the
// MEH-1305 day-once discipline this preserves.
//
// Every section returned here has at least one visible row, which takes BOTH
// conditions: the `budget <= 0` break guarantees `budget > 0` at the slice, and
// the caller contract guarantees the section's own rows are non-empty. Neither
// alone is sufficient — a caller that passed an empty section would put an
// empty one straight through.
/**
 * Rows that share the same terms, in first-seen order — each is ONE drawn row
 * (AreaTermsRow). Sapir 20/11: towns with the same terms are one row.
 * @param {any[]} rows @param {(da: any) => string} keyOf @returns {any[][]}
 */
function bucketRows(rows, keyOf) {
  /** @type {Map<string, any[]>} */
  const buckets = new Map();
  for (const da of rows) {
    const key = keyOf(da);
    buckets.set(key, [...(buckets.get(key) || []), da]);
  }
  return [...buckets.values()];
}

/** @param {any[]} sections @param {number} limit @param {(da: any) => string} keyOf */
function capSections(sections, limit, keyOf) {
  let budget = limit;
  const visible = [];
  for (const section of sections) {
    if (budget <= 0) break;
    // A drawn row is a bucket of towns, never cut in half.
    const buckets = bucketRows(section.rows, keyOf).slice(0, budget);
    visible.push({ ...section, rows: buckets.flat() });
    budget -= buckets.length;
  }
  return visible;
}

// A day-headed group (2+ distinct days) or the trailing "arranged" bucket.
// MEH-1772 chunk 3: `feeOf` resolves a row's effective fee (or null when fees
// don't vary) — threaded through rather than recomputed here so the variance
// decision is made exactly once, in the component below.
/**
 * @param {{
 *   label: import("react").ReactNode,
 *   rows: object[],
 *   t: (key: string, values?: Record<string, string | number>) => string,
 *   feeOf?: (da: object) => number | null,
 *   days?: string[] | null,
 *   producer?: object | null,
 *   keyOf: (da: object) => string,
 * }} props
 */
function AreaGroup({ label, rows, t, feeOf = () => null, days = null, producer = null, keyOf }) {
  return (
    <div>
      {/* MEH-2592 C: the day reads as a small gold heading. MEH-3028: text
          only — the truck now leads the fee line once, instead of repeating
          on every day (Sapir, option א, 13/11). */}
      {/* MEH-3485: the date of the next run. Sapir 20/11 («עמוס»): on the
          heading's row, at its far end, instead of a line of its own. */}
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-bold text-gold-deep">{label}</p>
        {groupNext(rows, days, producer, "", "text-xs text-fg-muted")}
      </div>
      <AreaList rows={rows} feeOf={feeOf} days={days} producer={producer} keyOf={keyOf} />
    </div>
  );
}

/**
 * The rows of one day set (a group, or the hoisted single day).
 * @param {{ rows: any[], feeOf: (da: any) => number | null,
 *   days: string[] | null, producer: any, allRows?: any[],
 *   keyOf: (da: any) => string }} props
 */
function AreaList({ rows, feeOf, days, producer, allRows = rows, keyOf }) {
  const shared = sharedCutoff(allRows);
  return (
    <ul className={LIST_ROWS}>
      {bucketRows(rows, keyOf).map((bucket) => (
        <AreaTermsRow
          key={bucket[0].id ?? bucket[0].city}
          rows={bucket}
          fee={feeOf(bucket[0])}
          next={
            !shared && cutoffOfRow(bucket[0]) ? (
              <NextDeliveryLine days={days} producer={producer} cutoff={cutoffOfRow(bucket[0])} upcoming={upcomingOfRows(bucket)} textClass="text-xs text-fg-muted" />
            ) : null
          }
        />
      ))}
    </ul>
  );
}

/**
 * The group's «המשלוח הבא» line: the shared cutoff when the rows share one;
 * else the business window, shown only while some row has no cutoff of its
 * own (those rows then state their own date).
 * @param {any[]} rows @param {string[] | null} days @param {any} producer
 * @param {string} [className]
 */
function groupNext(rows, days, producer, className = "-mt-1 mb-1.5", textClass = undefined) {
  const shared = sharedCutoff(rows);
  if (!shared && rows.every((da) => cutoffOfRow(da))) return null;
  return <NextDeliveryLine days={days} producer={producer} cutoff={shared} upcoming={upcomingOfRows(rows)} className={className} textClass={textClass} />;
}

// MEH-1435: when every area carries a city name ONLY (no min_order, no
// delivery_day) the editorial rows waste vertical space — replace them with a
// compact flex-wrap list, sorted Hebrew a→ז, middot-separated. Over 15 cities
// a preview of 15 + a "show more/less" toggle keeps the block short (progressive
// disclosure — never hides cities behind search/accordion).
const CITY_PREVIEW_LIMIT = 15;

function CompactCities({ areas, t }) {
  const [expanded, setExpanded] = useState(false);
  const cityLabel = useCityLabel();
  // Sorted by the name on the screen; the Hebrew collator orders English too (MEH-4467).
  const byCity = collator("he").compare;
  const sorted = [...areas].sort((a, b) => byCity(cityLabel(a.city), cityLabel(b.city)));
  const limit = foldLimit(sorted.length, CITY_PREVIEW_LIMIT);
  const overLimit = sorted.length > limit;
  const visible = expanded || !overLimit ? sorted : sorted.slice(0, limit);
  const hiddenCount = sorted.length - limit;
  // MEH-3473: every city carries its own leading «·» in a fixed 1rem slot
  // (w-2 + gap-x-2), and the list is pulled 1rem past the inline-start edge of
  // an overflow-hidden wrapper. The first city of EVERY visual line — not only
  // of the list — therefore starts inside the clipped 1rem, so no line opens
  // with «·» and none ends with one (separators only ever precede a city).
  // DO NOT go back to `i > 0 && "·"`: flex-wrap breaks between items, so each
  // new line opened with the separator of its first item (Sapir 19/11, 48
  // cities). DO NOT drop the separator from the first item either — it would
  // then start inside the clipped slot and lose its first letter.
  return (
    <div className="mb-4">
      <div className="overflow-hidden" data-testid="delivery-cities-clip">
        <ul
          className="-ms-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text"
          data-testid="delivery-cities"
        >
          {visible.map((da) => (
            <li key={da.id ?? da.city} className="flex items-center gap-x-2">
              <span
                aria-hidden="true"
                className="inline-block w-2 shrink-0 text-center text-fg-muted"
                data-testid="delivery-city-sep"
              >
                ·
              </span>
              <span>{cityLabel(da.city)}</span>
            </li>
          ))}
        </ul>
      </div>
      {overLimit && (
        <ShowMore
          size="inline"
          onClick={() => setExpanded((v) => !v)}
          expanded={expanded}
          label={expanded ? t("show_less") : t("show_all_cities", { count: hiddenCount })}
        />
      )}
    </div>
  );
}

// MEH-1512 (MEH-1509 chunk 2): one pickup / market_stand location row from the
// producer's locations[] — label (falls back to city) · city · opening_hours ·
// phone as tel: (MEH-2477) · an outbound Waze nav link built from lat/lng (lib/nav-links.js coordsNavLinks; no
// second in-page map — NN/g scroll-trap). Street address stays off (MEH-829).
function PickupRow({ loc, t, tMap, producer = null }) {
  // MEH-2592 C: Google Maps beside Waze. MEH-2994: both from lib/nav-links.js,
  // the builder MiniMap uses — null when the point is missing.
  // MEH-4423: an «משוער» point's pin is a ~1 km area, not a door — no
  // turn-by-turn link to it (MapPickupPointPanel.jsx does the same).
  const nav = (loc.precision ?? "exact") === "exact" ? coordsNavLinks(loc.lat, loc.lng) : null;
  const cityLabel = useCityLabel();
  const wazeUrl = nav?.waze ?? null;
  const gmapsUrl = nav?.google ?? null;
  // MEH-4467: what PickupSchedule and the city line say is left out of the name.
  const { name, city } = pointNameParts(loc, { days: loc.pickup_days });
  const phone = (loc.phone || "").trim();
  const telLink = telHref(phone); // MEH-3461: the one tel: builder
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
      <div className="min-w-0 flex-1 basis-28">
        {/* Sapir 20/11 («עמוס»): the city joins the name's line, muted, only
            when a distinct label owns it. MEH-4016: not when the label already
            names the city («באר שבע · איסוף בתיאום מראש · באר שבע»). */}
        <p className="font-medium text-text">
          {cityLabel(name)}
          {city && (
            <span className="font-normal text-fg-muted" data-testid="pickup-city">
              {" · "}
              {cityLabel(city)}
            </span>
          )}
        </p>
        {/* MEH-3512: hours, pickup days and own cutoff on one line, then the
            next pickup. MEH-2604: the hours stay isolated LTR (HoursText). */}
        <PickupSchedule
          loc={loc}
          producer={producer}
          hours={loc.opening_hours ? <HoursText text={loc.opening_hours} /> : null}
          hoursText={loc.opening_hours || ""}
        />
        {/* MEH-2477: the stand's own number (LocationsEditor), tap-to-call —
            the click-to-call MEH-1509 served the field for. The number is its
            own label (as on a Google Maps place card); dir=ltr keeps
            «052-123 4567» from reordering inside the RTL row. */}
        {telLink && (
          <ExternalLink
            href={telLink}
            onClick={() => trackPrimaryCtaClick(producer?.id, "phone")}
            dir="ltr"
            className="inline-flex items-center gap-1 min-h-touch text-sm font-medium text-primary hover:underline focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <Phone size={14} aria-hidden="true" />
            {phone}
          </ExternalLink>
        )}
        {/* MEH-4195: the point's own WhatsApp group (one per point at Petel
            Israeli), beside its phone. */}
        <PickupGroupLink href={loc.pickup_group_url} producerId={producer?.id} />
      </div>
      <div className="flex-shrink-0 flex items-center gap-2">
        {/* MEH-2592 C: two 44px logo circles, Waze and Google Maps. Both
            fit on one 375px row beside the stop's name; the logos name the
            apps, and the aria-labels carry the full "open in …" purpose. */}
        {wazeUrl && (
          <ExternalLink
            href={wazeUrl}
            newTab
            aria-label={tMap("open_in_waze_aria")}
            title={tMap("open_in_waze")}
            data-testid="pickup-nav-waze"
            className={NAV_CIRCLE}
          >
            <WazeGlyph />
          </ExternalLink>
        )}
        {gmapsUrl && (
          <ExternalLink
            href={gmapsUrl}
            newTab
            aria-label={tMap("open_in_google_aria")}
            title={tMap("open_in_google")}
            data-testid="pickup-nav-google"
            className={NAV_CIRCLE}
          >
            <GoogleMapsGlyph />
          </ExternalLink>
        )}
      </div>
    </li>
  );
}

// MEH-1512: the pickup-rows list. Mirrors the MEH-1435 CompactCities
// progressive-disclosure structure above (DeliveryBlock.jsx:75-112) — useState
// + slice + a show-more/show_less toggle — so a long market-stand list
// stays short (preview PICKUP_PREVIEW_LIMIT + "הצג עוד"). Sorted city→label,
// stable. Heading reuses the MEH-1461-locked "איסוף עצמי" string (t("pickup")).
//
// MEH-1903: 5 → 3. Pickup rows are the tallest rows in the block (heading +
// up to two sublines + a Waze link each), so five of them push the section
// below the fold on 375px before the reader has seen the delivery answer.
// Only the number changes — the component below is untouched.
const PICKUP_PREVIEW_LIMIT = 3;

function PickupRows({ locations, t, tMap, producer = null }) {
  const [expanded, setExpanded] = useState(false);
  const compare = collator("he").compare;
  const sorted = [...locations].sort(
    (a, b) => compare(a.city || "", b.city || "") || compare(a.label || "", b.label || ""),
  );
  const limit = foldLimit(sorted.length, PICKUP_PREVIEW_LIMIT);
  const overLimit = sorted.length > limit;
  const visible = expanded || !overLimit ? sorted : sorted.slice(0, limit);
  const hiddenCount = sorted.length - limit;
  return (
    <div>
      <ul className={LIST_ROWS}>
        {visible.map((loc, i) => (
          <PickupRow key={`${loc.city ?? ""}-${loc.label ?? ""}-${i}`} loc={loc} t={t} tMap={tMap} producer={producer} />
        ))}
      </ul>
      {overLimit && (
        <ShowMore
          size="inline"
          onClick={() => setExpanded((v) => !v)}
          expanded={expanded}
          label={expanded ? t("show_less") : t("show_all_pickup", { count: hiddenCount })}
        />
      )}
    </div>
  );
}

// MEH-1577: the structured delivery-cost line. Producer-level (not per area —
// delivery_areas.min_order owns the per-city dimension).
//
// Six inputs, because `0` is a VALUE here and not an absence: delivery_fee=0
// means "delivery is free" and is distinct from NULL ("owner hasn't stated a
// cost"). Every gate below is an explicit `!= null` — a truthiness check would
// silently turn the free case into the not-stated case, which is the single
// most likely way this line breaks.
//
//   fee > 0, no threshold   → "משלוח: 35₪"
//   fee > 0, threshold      → "משלוח: 35₪ · מעל 250₪ — חינם"
//   fee === 0               → "משלוח חינם"  (threshold SUPPRESSED — see below)
//   no fee, threshold       → "מעל 250₪ — חינם"   (legal state; renders alone)
//   neither                 → null → no line in the DOM at all
//
// fee===0 suppresses the threshold on purpose. Both can be set (the validators
// allow it: fee >= 0, threshold > 0), but "delivery is free · free above 250₪"
// states a condition on something already unconditional. The free fact wins.
//
// Returns an array of {before, amount, after} segments rather than a string, so
// each ₪ amount sits in its own isolated span. The span inherits the page's
// direction, so ₪ is on the same side as in every price (24/12). Not <bdi>:
// «35 ₪» has no letters, so <bdi> resolves to left-to-right.
//
// Not the Unicode isolate characters (U+2066/U+2069): those work, but they land
// in textContent, where they are invisible and silently break any getByText /
// Playwright assertion written against the rendered copy. A span leaves the text
// clean. The sentinel split is what lets a translated string carry an element in
// the middle without next-intl rich-text plumbing for a two-word line.
// Written as the ESCAPE "\u0000", never a literal NUL byte in the source: a
// raw NUL makes grep classify this file as binary, so the repo's documented
// navigation recipe (code-execution.md §15, `grep -rE "// MEH-[0-9]+:"`)
// prints "binary file matches" instead of this file's sentinel anchors and
// silently drops it from every such sweep. Same runtime value, ASCII source.
const AMOUNT_SENTINEL = "\u0000";

function splitAroundAmount(text) {
  const [before, after = ""] = text.split(AMOUNT_SENTINEL);
  return { before, after };
}

// MEH-1772 chunk 3: `from` switches the fee half to "משלוח מ-{amount}" — used
// when per-area fees VARY, where a single number would misstate the cost for
// every area that isn't the cheapest.
//
// It also suppresses the fee===0 → "משלוח חינם" shortcut, deliberately. With
// variance, a minimum of 0 means "some areas are free, others are not", which
// is the opposite of what "משלוח חינם" claims; "משלוח מ-0₪" is literal and
// true. Guarding this is the difference between the free case and the
// cheapest-area case, which look identical to a truthiness test.
function buildFeeSegments(fee, threshold, t, { from = false } = {}) {
  const hasFee = fee != null;
  const hasThreshold = threshold != null;
  if (!hasFee && !hasThreshold) return null;
  // fee===0 suppresses the threshold on purpose. Both can be set (the
  // validators allow fee >= 0 with threshold > 0), but "delivery is free ·
  // free above 250₪" puts a condition on something already unconditional.
  if (hasFee && fee === 0 && !from)
    return [{ before: t("fee_free"), amount: null, after: "" }];
  const segments = [];
  if (hasFee) {
    segments.push({
      ...splitAroundAmount(t(from ? "fee_from" : "fee", { amount: AMOUNT_SENTINEL })),
      amount: formatPrice(fee),
    });
  }
  if (hasThreshold) {
    segments.push({
      ...splitAroundAmount(t("free_above", { amount: AMOUNT_SENTINEL })),
      amount: formatPrice(threshold),
    });
  }
  return segments;
}

export default function DeliveryBlock({
  nationwide,
  excluded = [],
  areas = [],
  part,
  producer = null,
}) {
  const t = useTranslations("group_buys.delivery");
  const tMap = useTranslations("map.mini");
  // MEH-1646 (a): weekday labels for the cutoff day ("יום רביעי").
  const tWeekdays = useTranslations("opening_hours.weekdays");
  const locale = useNamesLocale();
  // MEH-1903: one expansion state for the whole area section — the cap is on
  // the TOTAL row count across modes, so a per-group state would be a different
  // feature (and is explicitly out of scope).
  const [areasExpanded, setAreasExpanded] = useState(false);
  // Sapir 20/11 («מרגיש שיש מלא מידע»): when the checker can answer «מגיעים
  // אליי?», the per-town list is detail on demand — summary first, the list
  // behind one button (Shopify's pickup pattern: one summary, details in a
  // drawer). Not a search box: every town is one tap away (MEH-1435).
  const [listOpen, setListOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false); // gate 4: a short list opens the checker on demand
  const askRef = useRef(null);
  // The pressed line is gone once the check opens, so focus moves to its field,
  // inside the press itself: iOS opens the keyboard only then.
  const openAsk = () => {
    flushSync(() => setAskOpen(true));
    askRef.current?.querySelector("input")?.focus();
  };
  const hasAreas = areas.length > 0;
  // MEH-1646 (a): non-null ONLY when order_window has exactly one open day —
  // the one unambiguous "מקבלים הזמנות עד" case. Clock-free → SSR-safe.
  const cutoff = getSingleOrderCutoff(producer?.order_window);
  const cutoffDayLabel = cutoff ? tWeekdays(WEEKDAY_SHORT_KEYS[cutoff.dayIndex]) : null;
  // MEH-1772 chunk 3: per-area fee override with producer-level fallback.
  //
  // The API serializes delivery_fee per area WITHOUT coalescing it (schemas.py:
  // 849-855) precisely so the fallback resolves here — a pre-coalesced value
  // cannot distinguish "this area overrides with the same number" from "this
  // area inherits", and that distinction is what the variance test needs.
  //
  // `??` and not `||` throughout: an area fee of 0 is a real override
  // ("משלוח חינם" for that city) and `||` would fall through to the producer
  // rate, silently charging for a free area. An area with no effective fee at
  // all (no override, no producer-level rate) is its OWN value here, never 0 —
  // "not stated" is not "free". MEH-3968: it used to be dropped, so one free
  // area among unstated ones read as "uniform 0" and no row carried the fee
  // while the top line said «משלוח חינם» for everyone. Now a stated fee beside
  // an unstated one is variance: rows show their own fee (or none).
  const producerFee = producer?.delivery_fee ?? null;
  const resolvedFees = areas.map((da) => da.delivery_fee ?? producerFee);
  const feeVaries =
    resolvedFees.some((f) => f != null) && new Set(resolvedFees).size > 1;
  // Resolved from the ORIGINAL `areas`, keyed the same way the rows are keyed
  // — NOT from the row object handed back by groupDeliveryAreas.
  //
  // That helper rebuilds each row with an explicit four-field literal
  // (delivery-groups.js:30-35: id, city, min_order, delivery_day), so any field
  // added to delivery_areas is dropped on the way through. Reading
  // `row.delivery_fee` therefore yields undefined and every row silently falls
  // back to the producer rate — rows still render, with the wrong number, and
  // only the top line looks right. Going back to the source makes the fee
  // independent of what that helper happens to preserve.
  const feeByKey = new Map(
    areas.map((da) => [da.id ?? da.city, da.delivery_fee ?? producerFee]),
  );
  // null unless fees vary → AreaTermsRow renders exactly as it did pre-ticket.
  // `?? null` (not `||`) so a resolved 0 survives as "משלוח חינם".
  const feeOf = (da) => (feeVaries ? (feeByKey.get(da.id ?? da.city) ?? null) : null);
  // Sapir 20/11: towns whose terms are identical are drawn as ONE row.
  const keyOf = (da) =>
    JSON.stringify([
      feeOf(da),
      da.min_order || null,
      typeof da.free_delivery_above === "number" ? da.free_delivery_above : null,
      da.delivery_days_min ?? null,
      da.delivery_days_max ?? null,
      da.order_cutoff_day ?? null,
      da.order_cutoff_time ?? null,
      da.zone_name ?? null,
    ]);
  // MEH-1577: null when the owner stated neither value → no line renders.
  // MEH-2602: the top line reads the shared resolver, so the card and this
  // block can never state two different prices. (It also fixes the uniform
  // case: every area overriding to the same 20₪ used to print the producer's
  // 25₪ here.)
  // MEH-3511: a nationwide business's only rows are zones on other terms —
  // the top line states «כל הארץ», so the zones never turn it into «מ-X».
  const topFee = resolveDeliveryFee(producerFee, nationwide ? [] : areas);
  const feeSegments = buildFeeSegments(topFee.fee, producer?.free_delivery_above, t, {
    from: topFee.from,
  });
  // MEH-1512 (MEH-1509 chunk 2): real pickup / market_stand rows from
  // locations[]. Branch-kind is out of scope (sibling ticket) → filtered out.
  const pickupLocations = pickupPointsOf(producer);
  const hasPickupRows = pickupLocations.length > 0;
  // MEH-1435: city-only areas (no minimum, no dispatch day) render as a compact
  // list; anything info-bearing keeps the MEH-1305 editorial rows unchanged.
  // MEH-1772 chunk 3: `!feeVaries` guards the collapse. CompactCities renders
  // city NAMES only, so a producer whose areas carry differing fees but no
  // min_order/day would show "משלוח מ-20₪" on the top line and then no
  // per-area fee anywhere — the variance stated and then hidden. Under
  // variance the editorial rows are required to carry it. Fees are uniform or
  // absent for every producer that reaches compact mode today, so this cannot
  // change an existing render (MEH-1435 lock intact).
  // MEH-3484: a row repeats a zone threshold only when it is not the
  // business's own one, which the top line already states — and such a row
  // keeps the editorial rows (the compact list would hide it).
  const businessFreeAbove = producer?.free_delivery_above ?? null;
  const ownFree = (da) =>
    typeof da.free_delivery_above === "number" && da.free_delivery_above !== businessFreeAbove;
  const bare =
    hasAreas &&
    !feeVaries &&
    areas.every((da) => !da.min_order && !da.delivery_day && !ownFree(da));
  const grouped =
    hasAreas && !bare
      ? groupDeliveryAreas(
          areas.map((da) => ({
            ...da,
            free_delivery_above: ownFree(da) ? da.free_delivery_above : null,
          })),
        )
      : null;
  // MEH-1903: the editorial rows, flattened to ONE shape the cap can reason
  // about regardless of mode. Group mode is a list of labelled sections;
  // hoist/flat are a single unlabelled section, so they share the same walk and
  // the same total. `arranged` goes last, matching the render order below.
  /** @param {string[]} days */
  const dayGroupLabel = (days) => {
    const day = daysText(days, locale);
    return areWeekDays(days) ? t("delivery_day_group", { day }) : day;
  };
  /** The line all the rows share: the order cutoff, when there is one, and the days. @param {string[]} days */
  const sharedDaysLine = (days) => {
    const day = daysText(days, locale);
    const named = areWeekDays(days);
    const leaves = t(named ? "dispatch_days" : "dispatch_text", { day });
    if (!cutoff) return leaves;
    const close = { day: cutoffDayLabel, time: cutoff.close };
    return named ? t("order_cutoff_with_day", { ...close, delivery_day: day }) : `${t("order_cutoff", close)} · ${leaves}`;
  };
  const areaSections =
    grouped == null
      ? []
      : grouped.mode === "group"
        ? [
            // Keys are namespaced (`day:` / `bucket:`) so a delivery_day whose
            // literal text happened to match a sentinel cannot collide with the
            // arranged bucket — delivery_day is owner-entered text, not an enum.
            ...grouped.groups.map((g) => ({
              key: `day:${g.day}`,
              label: dayGroupLabel(daysOfRow(g.rows[0])),
              rows: g.rows,
              // MEH-3485: every row of a group shares its day set.
              days: daysOfRow(g.rows[0]),
            })),
            ...(grouped.arranged.length > 0
              ? [{ key: "bucket:arranged", label: t("arranged_group"), rows: grouped.arranged }]
              : []),
          ]
        : [{ key: "bucket:rows", label: null, rows: grouped.rows }];
  const areaRowCount = areaSections.reduce((n, s) => n + bucketRows(s.rows, keyOf).length, 0);
  const areaLimit = foldLimit(areaRowCount, AREA_PREVIEW_LIMIT);
  const areasOverLimit = areaRowCount > areaLimit;
  // At or under the cap this is the identity, so the markup is byte-identical
  // to the pre-ticket render — the "≤6 rows changes nothing" criterion is
  // enforced here, by the pass-through, not by a separate branch below.
  const checkerShown = isDeliveryCheckerOnPage({
    offersDelivery: !!producer?.offers_delivery,
    nationwide,
    excluded,
    areas,
  });
  const listCollapsible = !!grouped && !nationwide && areaRowCount > LIST_COLLAPSE_FROM && checkerShown;
  const askable =
    !nationwide &&
    !checkerShown &&
    isDeliveryCheckerUsable({ offersDelivery: !!producer?.offers_delivery, nationwide, excluded, areas });
  const showAllAreas = areasExpanded || !areasOverLimit || listCollapsible;
  const visibleSections = showAllAreas
    ? areaSections
    : capSections(areaSections, areaLimit, keyOf);
  // Towns, not drawn rows: «הצגת עוד N אזורי משלוח» counts the towns it hides.
  const townCount = (list) => list.reduce((n, s) => n + s.rows.length, 0);
  const areasHiddenCount = townCount(areaSections) - townCount(capSections(areaSections, areaLimit, keyOf));
  // hoist/flat read the single section's rows back out. Explicitly empty in
  // group mode: `visibleSections[0]` is the first DAY GROUP there, so an
  // unguarded read would hand a group's rows to a branch that renders them
  // ungrouped. The three mode branches below are mutually exclusive, so this
  // cannot fire today — the guard is here so that stays true if one moves.
  const visibleAreaRows =
    grouped?.mode === "group" ? [] : (visibleSections[0]?.rows ?? []);
  const areaToggle = areasOverLimit && !listCollapsible ? (
    <AreaToggle
      expanded={areasExpanded}
      onToggle={() => setAreasExpanded((v) => !v)}
      hiddenCount={areasHiddenCount}
      t={t}
    />
  ) : null;
  // MEH-1255: nationwide delivery with an exclusion list.
  const hasExclusions = nationwide && excluded.length > 0;
  // Sapir 23/12: pickup is its own row. A business that names no point has
  // no details to open: the row's one line says it.
  if (part === "pickup") {
    return hasPickupRows ? <PickupRows locations={pickupLocations} t={t} tMap={tMap} producer={producer} /> : null;
  }
  return (
    <div data-testid="delivery-details" className="[&>*:last-child]:mb-0">
      {/* MEH-1536: "מגיעים אלייך?" checker — ADDITIVE, at the top of the block.
          Self-gates (offers_delivery, and hides when the answer is trivially
          yes or uniformly no — see DeliveryChecker.jsx:70-83). Everything
          below it — grouped rows, CompactCities, pickup — is untouched
          (MEH-1435 lock: cities are never hidden behind a search box). */}
      {checkerShown && (
        <DeliveryChecker
          offersDelivery={!!producer?.offers_delivery}
          nationwide={nationwide}
          excluded={excluded}
          areas={areas}
          producer={producer}
        />
      )}

      {/* MEH-1577: cost before geography — the reader's first question is
          "what does delivery cost", not "where do they go" (Baymard: surprise
          costs are the #1 abandonment driver). Absent from the DOM entirely
          when the owner has stated neither value. */}
      {feeSegments && (
        <FactLine icon={Truck} className="text-sm text-text mb-4" data-testid="delivery-fee-line">
          <span>
            {feeSegments.map((seg, i) => (
              <span key={seg.before || i}>
                {i > 0 && " · "}
                {seg.before}
                {seg.amount != null && <span className="[unicode-bidi:isolate]">{seg.amount}</span>}
                {seg.after}
              </span>
            ))}
          </span>
        </FactLine>
      )}
      {/* MEH-3511: business-wide delivery time and order minimum. */}
      <DeliveryTerms
        daysMin={producer?.delivery_days_min}
        daysMax={producer?.delivery_days_max}
        minOrder={producer?.delivery_min_order}
        // One «·» line, not a stack (Sapir 20/11).
        className={`${feeSegments ? "-mt-2 " : ""}mb-4 flex flex-wrap gap-x-1.5 text-sm text-fg-muted [&>*:not(:last-child)]:after:ms-1.5 [&>*:not(:last-child)]:after:content-['·']`}
        testid="delivery-business-terms"
      />

      {nationwide ? (
        <>
          {hasExclusions ? (
            <NationwideExcept excluded={excluded} t={t} />
          ) : (
            <span className={`${NATIONWIDE_BADGE_CLASS} mb-4`}>{t("nationwide")}</span>
          )}
          {/* MEH-2626: with no checker on the page there is no positive
              answer to carry the WhatsApp updates pill, so it sits directly
              under the nationwide badge instead. When the checker DOES render
              (nationwide + exclusions), the pill lives in its "yes" answer
              only — the same gate function decides both, so never two. */}
          {whatsappUpdatesHref(producer) && !checkerShown && (
              <div className="mb-4">
                <WhatsAppUpdatesPill producer={producer} />
              </div>
            )}
          {/* MEH-3511: areas on other terms («גוש דן, אקספרס»). */}
          <NationwideZones areas={areas} producer={producer} />
        </>
      ) : bare ? (
        <CompactCities areas={areas} t={t} />
      ) : listCollapsible && !listOpen ? (
        <ShowMore
          size="inline"
          onClick={() => setListOpen(true)}
          expanded={false}
          data-testid="delivery-list-toggle"
          label={t("show_area_list", { count: areas.length })}
        />
      ) : hasAreas ? (
        <div className={listCollapsible ? undefined : "mb-4"}>
          {/* MEH-1305 A — dispatch-day pivot. hoist: one shared day stated once
              in a subline; group: a header per distinct day; flat: no day data. */}
          {grouped.mode === "hoist" && (
            <>
              <FactLine
                // MEH-3028: a clock only for the order cutoff; the bare
                // «יוצאים בימי X» is the one-day form of the day labels,
                // which carry no icon.
                icon={cutoff ? Clock : null}
                className="text-sm text-fg-muted mb-2"
                data-testid="delivery-order-cutoff"
              >
                {/* MEH-1646 (a): with a single-day order window the cutoff line
                    REPLACES dispatch_days — day still stated exactly once. */}
                {sharedDaysLine(daysOfRow(grouped.rows[0]))}
              </FactLine>
              {/* MEH-3485: one shared day set → one next-run date. */}
              {groupNext(grouped.rows, daysOfRow(grouped.rows[0]), producer, "-mt-1 mb-2")}
              {/* MEH-1903: first AREA_PREVIEW_LIMIT rows until expanded. */}
              <AreaList
                rows={visibleAreaRows}
                allRows={grouped.rows}
                feeOf={feeOf}
                days={daysOfRow(grouped.rows[0])}
                producer={producer}
                keyOf={keyOf}
              />
              {areaToggle}
            </>
          )}

          {grouped.mode === "flat" && (
            <>
              <AreaList
                rows={visibleAreaRows}
                allRows={grouped.rows}
                feeOf={feeOf}
                days={null}
                producer={producer}
                keyOf={keyOf}
              />
              {areaToggle}
            </>
          )}

          {grouped.mode === "group" && (
            <div className="flex flex-col gap-4">
              {/* MEH-1646 (a): 2+ distinct delivery days → no single day to
                  promise, so the cutoff renders WITHOUT the delivery half. */}
              {cutoff && (
                <FactLine
                  icon={Clock}
                  className="text-sm text-fg-muted -mb-2"
                  data-testid="delivery-order-cutoff"
                >
                  {t("order_cutoff", { day: cutoffDayLabel, time: cutoff.close })}
                </FactLine>
              )}
              {/* MEH-1903: day groups then the "arranged" bucket, capped on the
                  TOTAL visible rows — a group entirely past the cap is absent
                  header and all while collapsed. One toggle for the section. */}
              {visibleSections.map((s) => (
                <AreaGroup
                  key={s.key}
                  label={s.label}
                  rows={s.rows}
                  t={t}
                  feeOf={feeOf}
                  days={s.days ?? null}
                  producer={producer}
                  keyOf={keyOf}
                />
              ))}
              {areaToggle}
            </div>
          )}
          {listCollapsible && (
            <ShowMore
              size="inline"
              onClick={() => setListOpen(false)}
              expanded
              data-testid="delivery-list-toggle"
              label={t("show_less")}
            />
          )}
        </div>
      ) : producer?.offers_delivery === false ? null : (
        // MEH-2438: the section also mounts for pickup_points alone, so this
        // no-areas fallback must not promise delivery to a business that has
        // none. `=== false`, not falsy: callers without a producer keep it.
        <p className="text-sm text-fg-muted mb-4">{t("arranged")}</p>
      )}
      {/* Gate 4 (31/12): a short town list has no checker on show. A visitor
          whose town is missing opens it here, and its «no» answer brings the
          waitlist and «לבקש משלוח» (MEH-2618, MEH-1675), as on a long list.
          An underlined line with no caret, and it gives its place to the check:
          a caret above the pill's arrow looked untidy (Sapir 31/12). */}
      {askable && !askOpen && (
        <div className="mb-2">
          <Pressable
            onClick={openAsk}
            data-testid="delivery-ask"
            className="inline-flex min-h-touch items-center rounded text-start text-sm text-fg-muted underline underline-offset-4 hover:text-primary transition focus-ring"
          >
            {t("not_in_list")}
          </Pressable>
        </div>
      )}
      {askable && askOpen && (
        <div ref={askRef}>
          <DeliveryChecker offersDelivery nationwide={false} excluded={excluded} areas={areas} producer={producer} />
        </div>
      )}
      {/* The WhatsApp updates pill sits under the list, as under the nationwide
          badge (MEH-2626); once the checker is open its «yes» carries it. */}
      {!nationwide && hasAreas && !checkerShown && !askOpen && whatsappUpdatesHref(producer) && (
        <div className="mb-4">
          <WhatsAppUpdatesPill producer={producer} />
        </div>
      )}
    </div>
  );
}
