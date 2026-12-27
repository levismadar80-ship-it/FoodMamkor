// @ts-check
"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CheckCircle, XCircle } from "@phosphor-icons/react";
import { LocateMeIcon } from "@/lib/location-icons";
import { useTranslations } from "next-intl";
import NextDeliveryLine, { useDayNamedByNext } from "@/components/NextDeliveryLine";
import { INERT_PRESENT } from "@/lib/inert-attr";
import { daysText } from "@/lib/delivery-days";
import { daysOfRow, cutoffOfRow, upcomingOfRows } from "@/lib/next-delivery";
import DeliveryTerms from "@/components/DeliveryTerms"; // MEH-3511
import { formatPrice } from "@/lib/utils";
import { isDeliveryCheckerUsable } from "@/lib/delivery-coverage";
import { findByTown, townKey, townKeys } from "@/lib/town-key";
import CitySearch from "@/components/CitySearch";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { locateCity, useCanLocate } from "@/lib/locate-city";
// eslint-disable-next-line structural/saved-city-render -- the offer sits in a row whose height is already held, so nothing below it moves
import { readUserCity, useUserCity, useUserCityInRender } from "@/lib/use-user-city";
import CoverageRequestCta from "@/components/CoverageRequestCta";
import DeliveryWaitlistForm from "@/components/DeliveryWaitlistForm";
import WhatsAppUpdatesPill, { whatsappUpdatesHref } from "@/components/WhatsAppUpdatesPill";
import { useCityLabel, useNamesLocale } from "@/lib/place-names-context";

/**
 * Module:   DeliveryChecker
 * Purpose:  "מגיעים אלייך?" — the visitor types her city and gets an immediate
 *           yes/no instead of scanning a long grouped delivery list. Standard
 *           industry delivery-checker pattern (Wolt / CSA / postcode checkers).
 * Touches:  nothing — 100% client-side over the delivery data already rendered
 *           on the producer page. No API call, no analytics. A visitor with
 *           no saved city gets the one she checked saved (lib/use-user-city.js),
 *           so the next page can offer it (MEH-3080).
 * Does NOT: own the delivery list itself — the grouped day-rows, CompactCities
 *           and pickup rows all stay in `DeliveryBlock.jsx` and are untouched.
 *           This checker is ADDITIVE (MEH-1435 lock: never hide cities behind
 *           a search box). Regional fallback is MEH-1487's, radius/polygon is
 *           MEH-1257's — exact-city matching only here.
 * Related:  frontend/components/DeliveryBlock.jsx:216 (mount point);
 *           frontend/components/CitySearch.jsx:35 (canonical city input,
 *           MEH-1455 — reused as-is, no modification);
 *           backend/app/services/delivery_validation.py (exclusion invariant).
 * History:  MEH-1536 (creation); MEH-2626 (WhatsApp updates pill inside a
 *           positive verdict; visibility gate in lib/delivery-coverage.js, isDeliveryCheckerUsable).
 *           MEH-4017: «המיקום שלי» fills the city from the device location
 *           (lib/locate-city.js, shared with LocationModal) — Sapir 29/11
 *           lifts MEH-1536's «no geolocation» guard for this one button.
 *           MEH-3080: the city of an earlier visit is one tap away («חיפה?»,
 *           beside «המיקום שלי»); offered, never checked by itself (MEH-3857).
 */

// MEH-1536: exact-city matching only — trimmed + case-insensitive. NO fuzzy
// matching, no region fallback (over-engineering guard). Geolocation is the
// one exception, and only to FILL the field (MEH-4017, «המיקום שלי»); the
// match is still exact.
//
// MEH-2797 folds ONE more thing in, and only one: a known alias of a city
// («בנימינה» → «בנימינה-גבעת עדה») now compares equal to its official name.
// That is still exact matching — the comparison is on a canonical key, not a
// similarity score — so the MEH-1536 guard stands. The alias table is the
// backend's, mirrored under test (data/cities.js, CityAliasParity.test.js).
//
// WHY IT IS NEEDED even though every write path canonicalises since MEH-2602:
// rows written BEFORE that validator keep their old spelling. `city_variants`
// in backend/app/data/cities.py says so in its own docstring, and the
// backend's city filter already folds aliases for the same reason
// (producer_listing.py:436). The checker was the one surface that did not, so
// a business holding a pre-MEH-2602 «בנימינה» told a visitor who picked the
// only spelling the autocomplete offers that it does not deliver there.
// The comparison itself: lib/town-key.js, shared with the order form.

/**
 * Pure match logic, exported for unit coverage. Returns null while the field is
 * empty (nothing to answer yet), otherwise one of:
 *   { status: "yes_nationwide", city }        — nationwide, city not excluded
 *   { status: "yes", city, day, minOrder }    — an explicit delivery_areas row
 *   { status: "no", city }                    — excluded, or no matching row
 *
 * `city` is the CANONICAL spelling when a row/exclusion matched, so the answer
 * echoes the producer's own spelling rather than the visitor's casing.
 */
export function matchDeliveryCity({ city, nationwide, excluded = [], areas = [] }) {
  if (townKeys(city).length === 0) return null;
  const typed = (city || "").trim();

  // MEH-1255: nationwide is an EXCLUSION model — everywhere except the list.
  if (nationwide) {
    // Her own town first, then the town it is part of.
    for (const key of townKeys(city)) {
      const hit = excluded.find((name) => townKey(name) === key);
      if (hit) return { status: "no", city: hit };
      // MEH-3511: a zone city gets its zone's terms; any other city «כל הארץ».
      if (areas.some((a) => a?.zone_name && townKey(a.city) === key)) break;
    }
    if (!findByTown(areas.filter((a) => a?.zone_name), (a) => a.city, city)) return { status: "yes_nationwide", city: typed };
  }

  const area = findByTown(areas, (a) => a?.city, city);
  if (!area) return { status: "no", city: typed };
  return {
    status: "yes",
    city: area.city,
    // MEH-3485: every day of the city, for «המשלוח הבא ל…».
    days: daysOfRow(area),
    minOrder: area.min_order ?? null,
    // MEH-3511: the city's zone row — its delivery time and own cutoff.
    area,
  };
}

// status → i18n key, so the verdict line stays a flat lookup rather than a
// nested ternary. Every status a match can return must appear here.
const VERDICT_KEY = {
  yes_nationwide: "checker.yes_nationwide",
  yes: "checker.yes",
  no: "checker.no",
};

/**
 * Secondary line: «{day} · מינימום {min}», each half only when the row carries
 * it. The ₪ amount takes the page's direction, like every price. Truthiness,
 * not != null, so a 0 minimum reads as "no minimum" here exactly as it does in
 * the list row (DeliveryBlock.jsx), never «מינימום 0₪». A single day the date
 * under it names is left out (Sapir 27/12).
 * @param {{ minOrder?: number | null, next: Parameters<typeof useDayNamedByNext>[0] }} props
 */
function DayAndMinimum({ minOrder = null, next }) {
  const t = useTranslations("group_buys.delivery");
  const locale = useNamesLocale();
  const day = useDayNamedByNext(next) ? null : daysText(next.days, locale) || null;
  const price = minOrder ? formatPrice(minOrder) : null;
  if (!day && !price) return null;
  return (
    <p className="mt-0.5 text-sm text-fg-muted ms-6" data-testid="checker-day-min">
      {day}
      {day && price ? <span aria-hidden="true"> · </span> : null}
      {price && (
        <>
          {t("min_order")} <span>{price}</span>
        </>
      )}
    </p>
  );
}

export default function DeliveryChecker({
  offersDelivery = false,
  nationwide = false,
  excluded = [],
  areas = [],
  // MEH-1675: only for the coverage CTA below the negative verdict (phone +
  // id). The checker's own answer stays 100% client-side over the props above.
  producer = null,
  // Told each answer's status (null once the field is edited), so the lines
  // around the check don't contradict a «no» (Sapir 31/12).
  onAnswer = undefined,
}) {
  const t = useTranslations("group_buys.delivery");
  const cityLabel = useCityLabel();
  // Two states on purpose. `city` is what the field shows; `checked` is the
  // city the verdict below describes, and it is only set when the visitor
  // COMMITS one (picks a suggestion, or hits Enter) — never per keystroke:
  //   1. CitySearch's suggestion dropdown is absolutely positioned over the
  //      area right below the field, so a live verdict renders underneath it
  //      and is unreadable until the list closes (caught in MEH-1536 self-QA).
  //   2. Mid-word input is a prefix of the real city ("חיפ"), and exact
  //      matching would flash "לצערנו לא מגיעים" at someone who IS covered.
  // Editing the field clears the stale verdict rather than leaving an answer
  // that no longer matches what the field says.
  const [city, setCity] = useState("");
  const [checked, setCheckedCity] = useState("");
  const setChecked = (/** @type {string} */ next) => {
    setCheckedCity(next);
    onAnswer?.(matchDeliveryCity({ city: next, nationwide, excluded, areas })?.status ?? null);
  };
  // MEH-2709: the no-verdict chips don't repeat the city on screen; they point
  // at the verdict line with aria-describedby so a screen reader jumping
  // between buttons still hears which city they are about.
  const verdictId = useId();

  // MEH-4017 (Sapir 29/11, «כפתור מיקום + הקלדה»): «המיקום שלי» fills the
  // field from the device location and commits it like a picked suggestion;
  // typing another city still works. Rendered only where the browser can be
  // asked, and only after hydration (false on the server).
  const tGeo = useTranslations("modals.location");
  const geoAvailable = useCanLocate();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  // Each locate and each edit bumps this; a location answer that arrives after
  // the visitor typed or picked a city (or after unmount) is dropped.
  const requestRef = useRef(0);
  // A city she already saved stays: checking a friend's town here must not
  // move her own. Free text off the list is an answer, not a place to keep.
  const { setCity: saveCity } = useUserCity();
  const knownRef = useRef(false);
  const rememberFirstCity = (picked) => {
    if (!readUserCity()) saveCity(picked);
  };
  const savedCity = useUserCityInRender();
  const resultRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const checkSavedCity = () => {
    requestRef.current += 1; // a location answer on its way must not replace this one
    // Drawn before the lines below: they need the answer's real height.
    flushSync(() => {
      setLocating(false);
      setGeoError("");
      setCity(savedCity ?? "");
      setChecked(savedCity ?? "");
    });
    // The button leaves with the tap; keep the keyboard's place on the answer,
    // and lift it out from under the phone's fixed bottom bar (the page's
    // scroll-padding knows that bar). No scroll when it is already in view.
    resultRef.current?.focus({ preventScroll: true });
    resultRef.current?.scrollIntoView({ block: "nearest" });
  };
  const locateMe = async () => {
    const request = ++requestRef.current;
    setGeoError("");
    setLocating(true);
    const found = await locateCity();
    if (request !== requestRef.current) return;
    setLocating(false);
    if ("city" in found) {
      flushSync(() => {
        setCity(found.city);
        setChecked(found.city);
      });
      // The button leaves with the answer; keep the keyboard's place on it.
      if (document.activeElement === document.body) resultRef.current?.focus({ preventScroll: true });
      rememberFirstCity(found.city);
    } else {
      setGeoError(found.error === "denied" ? tGeo("geo_denied") : tGeo("geo_failure"));
    }
  };

  // Gates documented on isDeliveryCheckerUsable (lib/delivery-coverage.js).
  if (!isDeliveryCheckerUsable({ offersDelivery, nationwide, excluded, areas })) return null;

  const result = matchDeliveryCity({ city: checked, nationwide, excluded, areas });
  const positive = result?.status === "yes" || result?.status === "yes_nationwide";
  // The one set of inputs for the date under the verdict and for the day line,
  // so the two agree on what is said.
  const nextArgs = result?.status === "yes"
    ? { days: result.days, producer, cutoff: cutoffOfRow(result.area), upcoming: upcomingOfRows([result.area]) }
    : null;

  return (
    // MEH-2592 C: a round field (CitySearch's `pill`) under its label. No green
    // band: it was a box inside the delivery row (MEH-4467).
    <div className={result || geoError || (savedCity && !city) ? "mb-4" : undefined} data-testid="delivery-checker">
      <div
        data-testid="delivery-checker-input"
        className="[&_label]:text-base [&_label]:font-bold [&_label]:mb-2"
      >
        <CitySearch
          id="delivery-checker-city"
          value={city}
          onChange={(next, { known }) => {
            knownRef.current = known;
            requestRef.current += 1;
            setLocating(false);
            setGeoError("");
            setCity(next);
            setChecked("");
          }}
          onSubmit={(picked) => {
            setGeoError("");
            setChecked(picked);
            if (knownRef.current) rememberFirstCity(picked);
          }}
          label={t("checker.label")}
          labelVisible
          pill
          placeholder={t("checker.placeholder")}
          suggestSavedCity
        />
        {/* MEH-4452: the server cannot know whether the browser can locate, so
            the button's place is held, unseen, until it can tell. Mounted only
            after hydration, it pushed the rest of the business page down 48px. */}
        {/* It leaves while an answer is on show, so the answer stands right
            under the city it is about (Sapir 31/12). */}
        {!result && <div className="mt-1 flex items-center gap-2">
          {geoAvailable ? (
            <Button
              variant="text"
              size="sm"
              onClick={locateMe}
              loading={locating} loadingText={tGeo("geo_loading")}
              leadingIcon={<LocateMeIcon size={16} weight="bold" />}
              className="shrink-0 -ms-3"
              data-testid="delivery-checker-locate"
            >
              {t("checker.my_location")}
            </Button>
          ) : (
            <div className="invisible" aria-hidden="true" inert={INERT_PRESENT} data-testid="delivery-checker-locate-slot">
              <Button variant="text" size="sm" className="shrink-0 -ms-3" tabIndex={-1}>
                {t("checker.my_location")}
              </Button>
            </div>
          )}
          {savedCity && !city && (
            <Button
              variant="outlined"
              size="sm"
              onClick={checkSavedCity}
              aria-label={tGeo("use_saved_city", { city: cityLabel(savedCity) })}
              className="min-w-0"
              data-testid="delivery-checker-saved-city"
            >
              <span className="flex min-w-0">
                <span className="truncate">{cityLabel(savedCity)}</span>
                <span className="shrink-0">?</span>
              </span>
            </Button>
          )}
        </div>}
        {geoError && <InlineMessage tone="error" className="mt-1">{geoError}</InlineMessage>}
      </div>

      {/* aria-live so a screen-reader hears the verdict without moving focus.
          Always mounted (an element that appears cannot be announced reliably). */}
      <div
        ref={resultRef}
        tabIndex={-1}
        aria-live="polite"
        className="mt-4 empty:mt-0 rounded-lg outline-none focus-ring"
        data-testid="delivery-checker-result"
        data-result={result?.status ?? "none"}
      >
        {result && (
          <>
            <p
              id={verdictId}
              className={`flex items-center gap-1.5 text-sm font-medium ${
                positive ? "text-primary" : "text-text"
              }`}
            >
              {positive ? (
                <CheckCircle size={18} weight="fill" className="text-primary" aria-hidden="true" />
              ) : (
                <XCircle size={18} className="text-fg-muted" aria-hidden="true" />
              )}
              {t(VERDICT_KEY[result.status], { city: cityLabel(result.city) })}
            </p>
            {nextArgs && <DayAndMinimum minOrder={result.minOrder} next={nextArgs} />}
            {result.status === "yes" && (
              <DeliveryTerms
                daysMin={result.area.delivery_days_min}
                daysMax={result.area.delivery_days_max}
                cutoffRow={result.area}
                className="mt-0.5 ms-6 text-sm text-fg-muted"
                testid="checker-terms"
              />
            )}
            {nextArgs && <NextDeliveryLine {...nextArgs} city={result.city} className="mt-0.5 ms-6" />}
            {/* MEH-2626: the WhatsApp updates link — positive answer only, and
                only when the business has one (the pill self-gates on the
                link, so no empty wrapper renders). Below the verdict's own
                "day · minimum" line so that line stays attached to the verdict
                it qualifies. Nothing on "no": that slot is the coverage CTA's. */}
            {positive && whatsappUpdatesHref(producer) && (
              <div className="ms-6 mt-2.5">
                <WhatsAppUpdatesPill producer={producer} />
              </div>
            )}
            {/* MEH-1675: the ONLY mount of the coverage CTA, and only on a
                hard "no". A positive verdict never shows it, and because the
                checker itself renders at most once per page (single mount in
                DeliveryBlock.jsx:256) there is exactly one CTA block on the
                page in every state. */}
            {/* MEH-4467: on a phone the two chips don't fit one row, so each
                takes the full width there (one size, not 152 above 147).
                MEH-2709: the two follow-ups sit as one row of chips under
                the verdict (it already names the city, so they don't repeat
                it). DOM order = visual order (waitlist first), so keyboard
                and screen-reader order match what is seen. Once the waitlist
                opens into a form it takes a full row and the WhatsApp chip
                wraps below it. `empty:hidden`: both children return null
                (no element at all) when they have nothing to offer. */}
            {result.status === "no" && (
              <div className="mt-2.5 grid gap-2 empty:hidden sm:flex sm:flex-wrap" data-testid="delivery-checker-no-actions">
                {/* MEH-2618: the no-account waitlist, same single mount rule.
                    Keyed by city so a new verdict starts a fresh form instead
                    of showing "נודיע לך כשיגיעו לחיפה" under a נתניה verdict. */}
                <DeliveryWaitlistForm
                  key={result.city}
                  producer={producer}
                  city={result.city}
                  describedBy={verdictId}
                />
                <CoverageRequestCta
                  producer={producer}
                  city={result.city}
                  describedBy={verdictId}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
