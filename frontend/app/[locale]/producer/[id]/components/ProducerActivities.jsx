// @ts-check
"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft, MapPin, Truck } from "@phosphor-icons/react";
import api from "@/lib/api";
import { formatPrice } from "@/lib/utils";
import GroupBuyBulkOffer from "@/components/group-buy/GroupBuyBulkOffer"; // MEH-4698
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import { groupBuyDiscountPct, groupBuyFulfillment, groupBuyJoined } from "@/lib/group-buy-progress";
import EventEntryRow, { toEventEntry } from "@/components/EventEntryRow";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore from "@/components/ui/ShowMore";
import OfferCard from "@/components/ui/OfferCard";
import { groupBuyJoinState } from "@/lib/group-buy-join";
import GroupBuyTimeLeft from "@/components/group-buy/GroupBuyTimeLeft";
import { useEventLinks } from "@/lib/preview-mode";
import { useFold } from "@/lib/fold-limit";

// MEH-2602: the business page lists its open group buys and upcoming
// experiences; a failed fetch or an empty list hides the section. Since
// MEH-3819 the page hands the lists in (useProducerActivities, server-read on
// /{slug}); the component reads them itself only when it is given none.
//
// MEH #2659 (Sapir, 04/11 — proposal https://claude.ai/artifact/3KGkJqw9im6RWKNv4x3hHr):
// - Events and experiences are ONE date-sorted list, drawn with the home
//   page's EventEntryRow, under the existing «אירועים קרובים» heading. They
//   used to be two lists of grey one-line cards with different headings.
// - The business name is dropped from each row (it is the page's own title),
//   A photo-less EVENT row shows the owner photo the API picked for that
//   event (event_fallback_image: one of the business's non-cover photos),
//   so the event page opens on the same photo. A photo-less experience row
//   shows the host cover, as its own page does (MEH-4486).
// - A group buy is a compact card with no photo: the 16:9 photo on the hub
//   card is the business's own image, which this page already shows at the
//   top. The hub card (GroupBuyListRow.jsx) is unchanged.
const EVENTS_PREVIEW = 2;
// MEH-2827 PR 7 (board FinalGroupBuyFlow, Sapir 08/11): two group buys, the
// rest behind the same show-all text button the events use. Order unchanged.
const GROUP_BUYS_PREVIEW = 2;

// MEH-2827 PR 7: the seed progress mark moved to components/ui/SeedProgressMark
// (MEH-3585 — the bag card uses it too); re-exported for the group-buy page.
export { GroupBuyProgressMark, SEEDS_BESIDE_TEXT } from "@/components/ui/SeedProgressMark";
import { GroupBuyProgressMark } from "@/components/ui/SeedProgressMark";
import { distinctFrom } from "@/lib/distinct-text";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

const noT = () => "";

function byDateTime(a, b) {
  const ka = `${a.date || ""}T${a.time || ""}`;
  const kb = `${b.date || ""}T${b.time || ""}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** MEH-4698: the same gate as offer_supply.attach_bulk_offers on the server. */
function bulkJoinable(gb, now) {
  const roomForMinimum = gb.units_left == null || gb.units_left >= Number(gb.bulk_min_units);
  return groupBuyJoinState(gb, now) === "open" && roomForMinimum;
}

function GroupBuyRow({ gb }) {
  const t = useTranslations("group_buys.card");
  const td = useTranslations("group_buys.detail");
  const funded = gb.status === "funded";
  // MEH-3819 · MEH-3987: this row is in the cached server HTML of /{slug},
  // hydrated hours later, so "days left" can differ between the two renders.
  // `useNow` gives the server's render time while hydrating and the browser's
  // clock right after. Never the clock itself while rendering: under
  // cacheComponents that can drop the page from the server HTML.
  const now = useNow().getTime();
  // Full or stopped: the card must not ask for more people (MEH-4467).
  const noMoreJoins = ["full", "closed"].includes(groupBuyJoinState(gb, now));
  const discount = groupBuyDiscountPct(gb.price_per_unit_regular, gb.price_per_unit_group);
  const joined = groupBuyJoined(gb); // MEH-4802: off-site people too
  const remaining = Math.max(0, gb.min_participants - joined);
  // MEH-3289 · MEH-3588: from the minimum on, the count alone (see the group-buy page).
  const progress = joined >= gb.min_participants || noMoreJoins
    ? t("progress_joined", { commits: joined })
    : t("progress_label", { commits: joined, min: gb.min_participants });

  // MEH-2827 PR 7: a SMALL card, and the whole card is the one link to the
  // group's page — no buttons inside (joining and sharing live there).
  // MEH-3585: drawn by the shared OfferCard, the same card as the surprise bag.
  return (
    <OfferCard
      href={`/group-buys/${gb.id}`}
      testId="producer-group-buy-row"
      title={gb.title}
      // Forward caret: points left in Hebrew, flipped to point right in English.
      trailing={<CaretLeft size={20} aria-hidden="true" className="text-primary shrink-0 mt-1 ltr:rotate-180" />}
      lines={
        <>
          {distinctFrom(gb.product_name, gb.title) && (
            <p className="text-sm text-fg-muted" data-testid="group-buy-product-name" lang={hebrewLang(gb.product_name)}>{gb.product_name}</p>
          )}
          {/* MEH-3585: where / how the goods arrive — the first thing a member
              needs before joining, and the bag card beside it shows its address.
              Same lines as the hub card (GroupBuysClient, MEH-2621). */}
          {groupBuyFulfillment(gb).map(({ kind, note }) => {
            const Icon = kind === "delivery" ? Truck : MapPin;
            return (
              <p key={kind} className="mt-0.5 flex items-start gap-1.5 text-sm text-fg-muted min-w-0" data-testid={`group-buy-row-${kind}`}>
                <Icon size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                <span className="line-clamp-2" lang={hebrewLang(note)}><bdi>{keepNumbersWhole(note)}</bdi></span>
              </p>
            );
          })}
          {/* MEH-4698: the quantity price for a big buyer (a restaurant), on
              the business page too. The group page's line, shown while a buyer
              can still get it: joinable as there (open or funded, MEH-3289),
              joining not closed, not full, room left for the minimum. */}
          <GroupBuyBulkOffer gb={gb} joinable={bulkJoinable(gb, now)} />
        </>
      }
      price={formatPrice(gb.price_per_unit_group)}
      worth={formatPrice(gb.price_per_unit_regular)}
      unit={gb.unit ? t("unit_prefix", { unit: gb.unit }) : null}
      saving={discount > 0 ? td("discount_hint", { discount }) : null}
      savingTestId="group-buy-saving"
      bandStart={
        <>
          <GroupBuyProgressMark commits={joined} min={gb.min_participants} funded={funded} label={progress} />
          <span
            className={`min-w-0 grow basis-24 text-xs font-bold ${funded ? "text-primary" : "text-text"}`}
            data-testid="group-buy-progress-line"
          >
            {funded ? t("funded_banner") : remaining === 0 || noMoreJoins ? progress : td("remaining_to_open", { n: remaining })}
          </span>
        </>
      }
      bandEnd={<span suppressHydrationWarning><GroupBuyTimeLeft gb={gb} now={now} /></span>}
    />
  );
}

/**
 * @param {{ producerId: string, events?: any[], experiences?: any[], groupBuys?: any[] }} props
 */
export default function ProducerActivities({ producerId, events = [], experiences: givenExperiences, groupBuys: givenGroupBuys }) {
  const t = useTranslations("producer.detail.sections");
  const today = useIsraelToday(); // the server's day while hydrating, never the clock (lib/event-entry.js)
  // MEH-3819: the page reads the lists (useProducerActivities) so they paint
  // with it; this component reads them itself only when it is given none.
  const given = givenExperiences !== undefined && givenGroupBuys !== undefined;
  const [ownGroupBuys, setGroupBuys] = useState([]);
  const [ownExperiences, setExperiences] = useState([]);
  const groupBuys = given ? givenGroupBuys : ownGroupBuys;
  const experiences = given ? givenExperiences : ownExperiences;
  const eventLinks = useEventLinks();

  useEffect(() => {
    if (!producerId || given) return undefined;
    let cancelled = false;
    const id = encodeURIComponent(producerId);
    api
      .get(`/group-buys?producer_id=${id}`)
      .then((res) => {
        if (!cancelled) setGroupBuys(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => { /* no group buys shown; lib/api.js reported a 5xx */ });
    api
      .get(`/experiences?producer_id=${id}`)
      .then((res) => {
        if (!cancelled) setExperiences(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => { /* no experiences shown; lib/api.js reported a 5xx */ });
    return () => {
      cancelled = true;
    };
  }, [producerId, given]);

  const entries = useMemo(() => {
    const list = [
      ...events.map((ev) => toEventEntry(ev, "events", noT, today)),
      ...experiences.map((ex) => toEventEntry(ex, "experiences", noT, today)),
      // MEH-3009: no owner initial either — every row here is this business's
      // own, so its letter on each photo would only repeat the page title.
      // MEH-4181: no link on the draft preview (useEventLinks).
    ].map((e) => ({ ...e, who: null, ownerInitial: "", ...(eventLinks ? {} : { href: null }) }));
    return list.sort(byDateTime);
  }, [events, experiences, eventLinks, today]);

  const eventsFold = useFold(entries.length, EVENTS_PREVIEW);
  const groupBuysFold = useFold(groupBuys.length, GROUP_BUYS_PREVIEW);

  return (
    <>
      {entries.length > 0 && (
        <section
          className="mt-12"
          data-testid="producer-events"
        >
          <SectionHeading size="content" className="mb-4">{t("events.heading")}</SectionHeading>
          <div className="md:border-t border-border">
            {entries.slice(0, eventsFold.shown).map((entry) => (
              <EventEntryRow key={`${entry.accent}-${entry.id}`} entry={entry} freeLabel={t("events.free")} />
            ))}
          </div>
          {entries.length > eventsFold.shown && (
            // MEH-3052: the shared ShowMore.
            <ShowMore
              onClick={eventsFold.showAll}
              label={t("events.show_all_count", { count: entries.length })}
              className="mt-4"
            />
          )}
        </section>
      )}

      {groupBuys.length > 0 && (
        <section className="mt-12" id="group-buys" data-testid="producer-group-buys">
          <SectionHeading size="content" className="mb-4">
            {t("group_buys.heading")}
          </SectionHeading>
          <div className="grid gap-3 sm:grid-cols-2">
            {groupBuys.slice(0, groupBuysFold.shown).map((gb) => (
              <GroupBuyRow key={gb.id} gb={gb} />
            ))}
          </div>
          {groupBuys.length > groupBuysFold.shown && (
            <ShowMore
              onClick={groupBuysFold.showAll}
              data-testid="group-buys-show-all"
              label={t("group_buys.show_all_count", { count: groupBuys.length })}
              className="mt-4"
            />
          )}
        </section>
      )}
    </>
  );
}
