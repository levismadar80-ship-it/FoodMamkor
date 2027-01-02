// @ts-check
"use client";
/**
 * Module:   BusinessInfo
 * Purpose:  The business page's practical facts right after the products:
 *           delivery, pickup, other stores, hours and getting there, as one
 *           list of rows (Sapir 23/12), lines between them and no box. A phone shows a title and one line per
 *           row and opens the details on a tap; from lg they are open. A
 *           business with one such fact gets it as a plain open section.
 * Touches:  window (hash, the reveal event) only to open a row a link names
 * Does NOT: decide which rows exist or what their line says (lib/info-rows.js),
 *           or say open / closed now (ProducerHeader's status, MEH-1305 A).
 * Related:  components/ui/InfoDisclosureRow.jsx, lib/section-nav.js (its tab)
 * History:  MEH-4467 (creation; took the delivery, hours and location sections
 *           out of ProducerSections); MEH-2803, MEH-1334, MEH-2447 (rules the
 *           moved blocks keep)
 */
import { wideFrom } from "@/lib/screen-widths";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { Clock, MapPin, Storefront, Truck } from "@phosphor-icons/react";
import DeliveryBlock from "@/components/DeliveryBlock";
import HoursText from "@/components/HoursText";
// MEH-4452: MiniMapLazy reserves the map's box (frame + Waze/Google row) in
// the server HTML. MEH-1853 had reverted a `loading:` box on 06/08 believing
// an `ssr: false` placeholder is not in the server HTML; in Next 16 it is
// (the Suspense fallback, next/dist/shared/lib/lazy-dynamic/loadable.js), and
// re-measured 08/12 with the Leaflet chunk held 4 s: the fine print moved
// 369 → 737px before (CLS 0.102, 3/3 runs) and 0px after (3/3). Spec
// flows/68-minimap-reserves-its-box holds it.
import MiniMap from "@/components/MiniMapLazy";
import OwnerSectionEditLink from "@/components/OwnerSectionEditLink";
import PartnerStoresLine from "@/components/PartnerStoresLine";
import PlaceFeaturesLine from "@/components/public/PlaceFeaturesLine"; // MEH-4478
import InfoDisclosureRow from "@/components/ui/InfoDisclosureRow";
import FactLine from "@/components/ui/FactLine";
import SectionHeading from "@/components/ui/SectionHeading";
import { PickupIcon } from "@/lib/fulfillment-icons";
import { resolveStoreHours } from "@/lib/hours";
import { primaryPoint } from "@/lib/producer-points";
import { useHydrated, useMediaQuery } from "@/lib/use-client-store";
import { israelToday } from "@/lib/israel-date";
import { useCityLabel } from "@/lib/place-names-context";
import { useNow } from "@/lib/use-israel-today";
import { INFO_SECTION_ID, infoGroupLabel, infoRowOpenSummary, infoRowSummary, infoRowTitle, infoRowsOf, pickupHasDetails } from "../lib/info-rows";
import { REVEAL_EVENT } from "../lib/reveal-section";
import { ProducerHoursSection } from "./OrderWindowStrip";
import { toggleInSet } from "@/lib/toggle-in-set";

/** @typedef {import("../lib/info-rows").InfoRowKey} InfoRowKey */

const ICONS = { delivery: Truck, pickup: PickupIcon, stores: Storefront, hours: Clock, location: MapPin };
const SCROLL_MT = "scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]";
// Where the rows stop closing (InfoDisclosureRow's lg).
const WIDE = wideFrom("lg");

/** @param {string} hash */
const idOf = (hash) => hash.replace(/^#/, "");

/**
 * Which rows are open. A link to a row opens it: on arrival, when the address
 * changes, and on every tap, the second one on the same link too (that one
 * changes no address).
 */
function useOpenRows() {
  const [open, setOpen] = useState(/** @type {ReadonlySet<string>} */ (new Set()));
  const hydrated = useHydrated();
  const [arrivalRead, setArrivalRead] = useState(false);
  if (hydrated && !arrivalRead) {
    setArrivalRead(true);
    const id = idOf(window.location.hash);
    if (id) setOpen(new Set([id]));
  }
  useEffect(() => {
    /** @param {string} id */
    const show = (id) => {
      // Before the browser scrolls: a row near the page's end needs its full
      // height, or there is nothing below it to scroll into.
      if (id) flushSync(() => setOpen((prev) => (prev.has(id) ? prev : new Set([...prev, id]))));
    };
    const onHash = () => show(idOf(window.location.hash));
    /** @param {Event} e */
    const onReveal = (e) => show(/** @type {CustomEvent<string>} */ (e).detail);
    /** @param {MouseEvent} e */
    const onClick = (e) => {
      const link = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
      if (link) show(idOf(link.getAttribute("href") || ""));
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener(REVEAL_EVENT, onReveal);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener(REVEAL_EVENT, onReveal);
      document.removeEventListener("click", onClick);
    };
  }, []);
  /** @param {string} id */
  const toggle = (id) => setOpen((prev) => toggleInSet(prev, id));
  return { open, toggle };
}

/** @param {{ producer: any, part: "delivery" | "pickup" }} props */
function DeliveryPart({ producer, part }) {
  return (
    <DeliveryBlock
      part={part}
      nationwide={producer.delivery_nationwide}
      excluded={producer.delivery_excluded_cities || []}
      areas={producer.delivery_areas || []}
      producer={producer}
    />
  );
}

/**
 * The arrival details: how to come when there are no fixed hours, what the
 * place has, and the map with its navigation buttons.
 * @param {{ producer: any, holdMap: boolean }} props
 */
function LocationDetails({ producer, holdMap }) {
  const t = useTranslations();
  const pin = primaryPoint(producer);
  // MEH-2447: the owner's own «בתיאום מראש» wins over the hours guess.
  // MEH-2438: with no hours, the map alone would invite an unannounced visit.
  const visitNote = producer.by_arrangement
    ? { key: "location_by_arrangement", testid: "location-by-arrangement" }
    : resolveStoreHours(producer) ? null : { key: "location_no_hours", testid: "location-no-hours" };
  return (
    <>
      {visitNote && (
        <FactLine icon={Clock} data-testid={visitNote.testid} className="text-sm text-fg-muted mb-3">
          {t(`producer.detail.sections.${visitNote.key}`)}
        </FactLine>
      )}
      <PlaceFeaturesLine locations={producer.locations} />
      {/* MEH-1611: every point the business has, not only the primary one. */}
      {pin && (
        <MiniMap
          lat={pin.lat}
          lng={pin.lng}
          name={producer.name}
          locations={producer.locations}
          producer={producer}
          hold={holdMap}
        />
      )}
    </>
  );
}

/**
 * A row's details, or null when its one line already says it all: other
 * stores, and pickup that is no more than a town.
 * @param {{ rowKey: InfoRowKey, producer: any, holdMap: boolean }} options
 */
function rowDetails({ rowKey, producer, holdMap }) {
  if (rowKey === "delivery") return <DeliveryPart producer={producer} part="delivery" />;
  if (rowKey === "pickup") return pickupHasDetails(producer) ? <DeliveryPart producer={producer} part="pickup" /> : null;
  if (rowKey === "hours") return <ProducerHoursSection producer={producer} />;
  if (rowKey === "location") return <LocationDetails producer={producer} holdMap={holdMap} />;
  return null;
}

/** @param {{ producer: any, underTabs?: boolean }} props `underTabs`: at most the assistant's box stands between the tabs and this section */
export default function BusinessInfo({ producer, underTabs = false }) {
  const t = useTranslations();
  const locale = useLocale();
  const cityLabel = useCityLabel();
  const now = useNow();
  const wide = useMediaQuery(WIDE);
  const { open, toggle } = useOpenRows();
  const rows = infoRowsOf(producer, israelToday(now));
  if (rows.length === 0) return null;
  const single = rows.length === 1;

  // From lg the assistant's box is in the side column, so this heading would sit
  // right under the tab of the same name: it stays for screen readers only.
  const named = underTabs ? "lg:[.assistant-only+section_&]:sr-only" : "";
  const gap = underTabs ? "lg:[.assistant-only+&]:mt-6" : "";

  const drawn = rows.map(({ key, id }) => {
    const context = { t, now, cityLabel };
    const line = infoRowOpenSummary(key, producer, context);
    const closedLine = single ? null : infoRowSummary(key, producer, context);
    return {
      key,
      id,
      title: infoRowTitle(key, t, single),
      summary: key === "stores" ? <PartnerStoresLine producer={producer} /> : line && <HoursText text={line} />,
      closedSummary: closedLine && closedLine !== line ? <HoursText text={closedLine} /> : null,
      // Leaflet cannot size itself inside a closed row, so on a phone the map
      // waits for the tap; its box is held (MiniMapLazy).
      details: rowDetails({ rowKey: key, producer, holdMap: !single && !wide && !open.has(id) }),
      action: key === "location" ? <OwnerSectionEditLink producerId={producer.id} anchor="location" sectionKey="location" /> : null,
    };
  });

  return (
    <section id={INFO_SECTION_ID} className={`mt-12 ${gap} ${SCROLL_MT}`} data-testid="business-info">
      {single ? (
        drawn.map((row) => (
          <div key={row.key} id={row.id} className={SCROLL_MT} data-testid={`info-${row.key}`}>
            <div className="mb-3 flex items-center gap-2">
              <SectionHeading size="content" className={named}>{row.title}</SectionHeading>
              {row.action}
            </div>
            {row.summary && (
              <FactLine icon={ICONS[row.key]} className="mb-3 text-sm text-fg-muted">{row.summary}</FactLine>
            )}
            {row.details}
          </div>
        ))
      ) : (
        <>
          <SectionHeading size="content" className={`mb-4 ${named}`}>
            {infoGroupLabel(rows.map((r) => r.key), t, { locale })}
          </SectionHeading>
          <div className="divide-y divide-border border-y border-border">
            {drawn.map((row) => (
              <InfoDisclosureRow
                key={row.key}
                id={row.id}
                className={SCROLL_MT}
                icon={ICONS[row.key]}
                title={row.title}
                summary={row.summary}
                closedSummary={row.closedSummary}
                open={open.has(row.id)}
                onToggle={() => toggle(row.id)}
                action={row.action}
                data-testid={`info-${row.key}`}
              >
                {row.details}
              </InfoDisclosureRow>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
