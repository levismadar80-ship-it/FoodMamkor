// @ts-check
"use client";

/**
 * Module:   HomeWhatsOn
 * Purpose:  MEH-2859 — one home strip for everything date-bound at the
 *           businesses: events, experiences, group buys and surprise baskets.
 *           MEH-2962: three rows of picture cards instead of three text rows —
 *           events + experiences together (soonest first, one per type before
 *           a type repeats, so a busy events calendar cannot take the row),
 *           then group buys (one or two of them join the first row), then
 *           surprise baskets, the last two each under
 *           its own heading and one-line explanation. A row with nothing in it
 *           is not rendered.
 * Touches:  GET /events/upcoming, GET /experiences, GET /group-buys and
 *           GET /rescue/offers — all four public and unauthenticated. From
 *           the browser all four are asked ONLY once the strip nears the
 *           viewport, so the first paint spends no request on a section
 *           below the fold (MEH-2233). MEH-4110: the page hands in the lists
 *           the server read (lib/whats-on-ssr.js), so the rows are in the
 *           first HTML and the browser's read is a refresh; the pictures
 *           still wait for the strip to come near.
 * Does NOT: gate the nav (lib/use-hub-nav-gate.js and the two per-hub hooks own
 *           that), own the /events hub tab row, or render a countdown — a group
 *           buy states its closing date and never "closes in N days".
 * Related:  components/HomepageMiniMapLazy.jsx (the near-viewport pattern this
 *           mirrors, MEH-2850 C), app/[locale]/home/HomeClient.jsx (the only
 *           consumer), app/[locale]/home/HomeCategoryGrid.jsx:61-67 (the
 *           heading hierarchy).
 *           lib/whats-on-entries.js (the rows) and lib/use-offer-words.jsx (their
 *           words), shared with the swipe cards of «הפתיעו אותי».
 * History:  MEH-2859 (creation — replaces app/[locale]/home/
 *           UpcomingEventsPreview.jsx, which showed events alone) ·
 *           MEH-2962 (cards with pictures, three rows; Sapir 12/11).
 */

import DateTile from "@/components/DateTile";
import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { CalendarBlank, UsersThree } from "@phosphor-icons/react";

import Seed from "@/components/brand/Seed";
// The category glyphs of the date-rail rows (/events, the business page), so a
// card here and a row there read as one family.
import { CATEGORY_ICON, PRICE_BASE } from "@/components/EventEntryRow";
import { Link } from "@/i18n/navigation";
import { seedColorFor } from "@/lib/brand-seeds";
import { IMAGE_RATIOS, optimizeCloudinary } from "@/lib/cloudinary";
import { cssUrl } from "@/lib/css-url";
import { formatEventDate } from "@/lib/format-date";
import { MARKET_TIME_ZONE } from "@/lib/site-region"; // MEH-4443
import { formatPrice } from "@/lib/utils";
import CardRail from "@/components/ui/CardRail";
import SectionHeading from "@/components/ui/SectionHeading";
import StruckPrice from "@/components/ui/StruckPrice";
import useImageLoads from "@/lib/use-image-loads";
import Avatar from "@/components/ui/Avatar";
import useNearViewport from "@/hooks/useNearViewport";
import { WHATS_ON_MAX_CARDS } from "@/lib/whats-on-feeds";
import { loadSource, toEntries, WHATS_ON_SOURCES } from "@/lib/whats-on-entries";
import { useOfferWords } from "@/lib/use-offer-words";
import { CARD_SURFACE, CARD_SURFACE_HOVER } from "@/components/ui/cardSurface";
import { buttonLook } from "@/components/ui/Button";
import { useCityLabel } from "@/lib/place-names-context";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

export { WHATS_ON_MAX_CARDS };

/** One phone screen of warning, as HomepageMiniMapLazy uses for the map. */
export const WHATS_ON_PRELOAD_MARGIN = "600px 0px";
// MEH-4110: the cards-per-row cap and the pilot flag moved, with the feed
// paths, to lib/whats-on-feeds.js.

/**
 * Round-robin across the type buckets, soonest first inside each.
 *
 * Every entry is ranked by (depth within its own type, then date), so the
 * first pass takes the soonest of each type before any type gets a second
 * row. A plain date sort would let one busy calendar fill the strip, which is
 * the one thing the ticket asks this strip not to do.
 *
 * Module-private: it is covered through the rendered rows
 * (__tests__/HomeWhatsOn.test.jsx, the "row order" block), so exporting it
 * would widen the surface for nobody — which is what the Knip ratchet flagged.
 */
function interleaveWhatsOn(buckets, max = WHATS_ON_MAX_CARDS) {
  const ranked = [];
  for (const bucket of buckets) {
    [...bucket]
      .sort((a, b) => a.at - b.at)
      .forEach((entry, depth) => ranked.push({ entry, depth }));
  }
  ranked.sort((a, b) => a.depth - b.depth || a.entry.at - b.entry.at);
  return ranked.slice(0, max).map((ranking) => ranking.entry);
}

/** The server's lists → entries per type; a list it could not read is left out. */
function seededBuckets(seed) {
  /** @type {Record<string, any[]>} */
  const byType = {};
  if (!seed) return byType;
  for (const source of WHATS_ON_SOURCES) {
    const entries = source.enabled() ? toEntries(source, seed[source.type]) : null;
    if (entries) byType[source.type] = entries;
  }
  return byType;
}

/** Fewer group buys than this join the row above instead of one of their own. */
const GROUP_BUY_ROW_MIN = 3;

/** Entries per type → the three rows. */
function whatsOnRows(byType) {
  const of = (type) => byType[type] ?? [];
  const soonest = (bucket) => [...bucket].sort((a, b) => a.at - b.at).slice(0, WHATS_ON_MAX_CARDS);
  const dated = [of("event"), of("experience")];
  const groupBuys = soonest(of("groupBuy"));
  // Sapir 1/1/2027: one or two group buys left their own row mostly empty, so
  // they stand among what is on. With nothing else on, they keep their row.
  const join = groupBuys.length > 0 && groupBuys.length < GROUP_BUY_ROW_MIN && dated.some((rows) => rows.length > 0);
  return {
    // Events and experiences share a row: both are "be there on a date".
    go: interleaveWhatsOn(join ? [...dated, groupBuys] : dated),
    groupBuy: join ? [] : groupBuys,
    rescue: soonest(of("rescue")),
  };
}

/**
 * The picture, or — with none — the business's name on the warm plate with one
 * seed in its own colour (DESIGN.md «No photo», MEH-2833: the same plate
 * replaces every missing event image). The seed sits in the END-top corner
 * because the date tile takes the start-top one (MEH-2844: a seed never sits
 * under or against a control).
 */
function CardPicture({ entry, children, show }) {
  // MEH-3894: a photo that fails to load shows the plate, not an empty box.
  const image = useImageLoads(
    show && entry.image ? optimizeCloudinary(entry.image, { aspectRatio: IMAGE_RATIOS.strip, width: 640 }) : null,
  );
  // MEH-4340: a bag's card carries the business's logo too (only rescue
  // entries set `logo`). A logo that fails to load is simply absent.
  const logo = useImageLoads(show && entry.logo ? optimizeCloudinary(entry.logo, { width: 96 }) : null);
  return (
    <div className="relative aspect-[16/10] overflow-hidden bg-background-alt" aria-hidden="true">
      {image ? (
        <div
          data-testid="whats-on-image"
          className="absolute inset-0 bg-cover bg-center transition-transform duration-base ease-quart group-hover:scale-[1.02]"
          style={{ backgroundImage: cssUrl(image) }}
        />
      ) : (
        // The plate names the BUSINESS; an entry with no business to name
        // gets the seed alone (DESIGN.md: «image-only slots get the seed
        // alone») rather than its own title a second time.
        <div data-testid="whats-on-plate" className="absolute inset-0 flex flex-col justify-end p-3">
          {/* MEH-4778: the seed hangs 30px past the corner on purpose. Its own
              clip box keeps that out of the card's scrollWidth, which read as
              a card cut off at its edge. */}
          <span className="absolute inset-0 overflow-hidden pointer-events-none">
            <Seed
              color={seedColorFor(entry.seedId).fill}
              size={70}
              rotate={-36}
              highlight
              className="absolute -top-[46px] -end-[30px] ltr:-scale-x-100"
            />
          </span>
          <span className="relative font-headline-lg font-bold text-2xl leading-[1.05] text-text line-clamp-2 [word-break:keep-all] [overflow-wrap:anywhere]">
            {entry.plate}
          </span>
        </div>
      )}
      {/* MEH-4340: start-bottom, clear of the date tile (start-top) and the
          seed (end-top). Same treatment as ProducerCard's logo (MEH-3894). */}
      {logo && (
        <Avatar
          src={logo}
          size={40}
          fit="contain"
          tone="none"
          decorative
          data-testid="whats-on-logo"
          className="absolute bottom-2 start-2 bg-surface ring-2 ring-background shadow-sm"
        />
      )}
      {children}
    </div>
  );
}

/** The day of a card, on its photo. */
function CardDate({ at, locale }) {
  // guard-ok: a timeZone option on the shared formatter — see `ddmm` above.
  const part = (options) =>
    formatEventDate(at.toISOString(), locale, {
      ...options,
      // guard-ok: a timeZone option on the shared formatter, not a private one.
      timeZone: MARKET_TIME_ZONE,
    });
  return <DateTile month={part({ month: "short" })} day={part({ day: "numeric" })} className="absolute top-2 start-2" testId="whats-on-date-tile" />;
}

function WhatsOnCard({ entry, labels, labelled = false }) {
  const cityLabel = useCityLabel();
  const dated = entry.type === "event" || entry.type === "experience";
  const label = dated || labelled ? labels.category(entry) : null;
  const Icon = entry.type === "groupBuy" ? UsersThree : (CATEGORY_ICON[entry.category] ?? CalendarBlank);
  // MEH-2997 (Sapir 12/11, option ב׳): a card with a label names its city in
  // that gold line, «שוק · חיפה» — the place line ProducerCard leads with
  // (ProducerCard.jsx:713, MEH-2440). The muted line keeps the organizer
  // alone, so a long organizer name no longer truncates the city away. A card
  // with no label (group buy, basket) keeps the city on the muted line.
  const placeInLabel = Boolean(label && entry.city);
  const meta = [entry.who, placeInLabel ? null : cityLabel(entry.city)].filter(Boolean).join(" · ");
  const price = labels.price(entry);
  return (
    <div data-testid="whats-on-row" data-type={entry.type} className="h-full">
      <Link
        href={entry.href}
        className={`group relative flex h-full flex-col ${CARD_SURFACE} ${CARD_SURFACE_HOVER}`}
      >
        <CardPicture entry={entry} show={labels.pictures}>{dated ? <CardDate at={entry.at} locale={labels.locale} /> : null}</CardPicture>
        <div className="flex flex-1 flex-col p-3">
          <span className="flex flex-1 flex-col pb-2">
            {label && (
              <span
                data-testid="whats-on-label"
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent"
              >
                <Icon size={12} weight="bold" aria-hidden="true" />
                {label}
                {placeInLabel && (
                  <>
                    {" · "}
                    <span data-testid="whats-on-city">{cityLabel(entry.city)}</span>
                  </>
                )}
              </span>
            )}
            <span className="mt-0.5 font-headline-md text-lg font-bold leading-snug text-text line-clamp-2 group-hover:text-primary" lang={hebrewLang(entry.title)}>
              <bdi>{entry.title}</bdi>
            </span>
            {/* At the bottom of the words, so it is level across the row
                whether a title takes one line or two. */}
            {meta && <span className="mt-auto pt-0.5 text-sm text-fg-muted line-clamp-1">{keepNumbersWhole(meta)}</span>}
          </span>
          <span className="flex flex-wrap items-baseline justify-between gap-x-2 pt-1">
            {/* The calendar tile is decoration to assistive tech (the picture
                is aria-hidden), so the date itself is said here. sr-only is
                position:absolute — the card link is `relative` so that a card
                scrolled off-screen does not widen the page with it. */}
            {dated ? (
              <span data-testid="whats-on-date-spoken" className="sr-only">
                {labels.date(entry)}
              </span>
            ) : null}
            <span data-testid="whats-on-when" className="min-w-0 flex-1 basis-12 text-sm font-medium text-primary">
              {labels.when(entry)}
            </span>
            {/* No price on record: the footer keeps the height a price gives
                it, so the divider sits level across a row of cards. */}
            {!price && (
              <span className={`${PRICE_BASE} invisible`} aria-hidden="true">
                &nbsp;
              </span>
            )}
            {price && (
              <span data-testid="whats-on-price" className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                {entry.priceWas && entry.priceWas > entry.price ? (
                  <StruckPrice decorative={false} className="text-xs numeric">{formatPrice(entry.priceWas)}</StruckPrice>
                ) : null}
                <span className={`${PRICE_BASE} text-text`}>
                  {price}
                </span>
              </span>
            )}
          </span>
        </div>
      </Link>
    </div>
  );
}

/**
 * One row: title and destination link, a lead, then the cards.
 * Every row's heading is an h2: the rows are siblings, and which of them
 * renders first depends on supply.
 */
function WhatsOnGroup({ group, first, labels }) {
  return (
    <div data-testid="whats-on-group" data-group={group.id} className={first ? "" : "mt-10"}>
      {/* The same structure on every shelf. At narrow widths the title may
          wrap, but the 44px link stays visible and never overlaps it. */}
      <div className="flex items-baseline justify-between gap-3" data-testid="whats-on-group-header">
        <SectionHeading className="min-w-0">{group.heading}</SectionHeading>
        <Link
          href={group.allHref}
          aria-label={`${labels.more}: ${group.heading}`}
          data-testid="whats-on-group-more"
          className={`${buttonLook("secondary", "sm")} shrink-0`}
        >
          {labels.more}
        </Link>
      </div>
      <p className="text-sm text-fg-muted" data-testid="whats-on-group-lead">{group.lead}</p>
      {/* A phone scrolls the row sideways (the «קטגוריות» strip's own classes,
          HomeCategoryGrid.jsx:77); from md arrows bring the rest (CardRail). */}
      <CardRail className="mt-4">
        {group.entries.map((entry) => (
          <WhatsOnCard key={entry.key} entry={entry} labels={labels} labelled={group.id === "go"} />
        ))}
      </CardRail>
    </div>
  );
}

/**
 * @param {{ initialSeed?: Record<string, unknown[] | null> | null }} props
 *   MEH-4110: the lists the server read with the page (lib/whats-on-ssr.js).
 *   With them the strip is in the first HTML; the read near the viewport then
 *   only refreshes it.
 */
export default function HomeWhatsOn({ initialSeed = null }) {
  const words = useOfferWords();
  const t = useTranslations("home.whats_on");
  // Feature-specific labels continue to come from their own feature.
  const tGroupBuys = useTranslations("group_buys.list");
  const tRescue = useTranslations("rescue.home");
  const locale = useLocale();
  // MEH-3993: the near-viewport sentinel moved to hooks/useNearViewport.js.
  const [sentinelRef, near] = useNearViewport(WHATS_ON_PRELOAD_MARGIN);
  const [byType, setByType] = useState(() => seededBuckets(initialSeed));
  const rows = useMemo(() => whatsOnRows(byType), [byType]);

  useEffect(() => {
    if (!near) return undefined;
    let alive = true;
    const sources = WHATS_ON_SOURCES.filter((source) => source.enabled());
    Promise.all(sources.map(loadSource)).then((buckets) => {
      if (!alive) return;
      // The reader is already below the strip: rows added now would push what
      // they are reading down by a whole row (Safari does not hold the place;
      // flows/88, the focused footer link left the screen by 464px).
      const strip = sentinelRef.current;
      if (strip?.childElementCount && strip.getBoundingClientRect().bottom < 0) return;
      // A list that failed teaches nothing: what is already shown for that
      // type (the server's rows) stays, instead of the strip losing a row.
      setByType((shown) => {
        const next = { ...shown };
        sources.forEach((source, index) => {
          if (buckets[index]) next[source.type] = buckets[index];
        });
        // An answer that would empty the whole strip while it is drawn keeps
        // what is shown: the section leaving the screen at once moved the
        // page by 0.565 on a phone (train 3 04/12, flows/65 load guard). One
        // type that empties still goes (MEH-4110), inside a section that stays.
        const anyShown = Object.values(shown).some((rows) => rows?.length);
        const anyNext = Object.values(next).some((rows) => rows?.length);
        return anyShown && !anyNext ? shown : next;
      });
    });
    return () => {
      alive = false;
    };
  }, [near, sentinelRef]);

  // One row per kind of thing, in this order; a row with no entries is dropped
  // here, so its heading and its explanation go with it.
  const groups = [
    {
      id: "go",
      heading: t("heading"),
      lead: rows.go.some((entry) => entry.type === "groupBuy") ? t("lead_with_group_buys") : t("lead"),
      allHref: "/events",
      entries: rows.go,
    },
    {
      id: "groupBuy",
      heading: tGroupBuys("hero_title"),
      lead: tGroupBuys("hero_subtitle"),
      allHref: "/group-buys",
      entries: rows.groupBuy,
    },
    {
      id: "rescue",
      heading: tRescue("title"),
      lead: tRescue("lead"),
      allHref: "/rescue",
      entries: rows.rescue,
    },
  ].filter((group) => group.entries.length > 0);

  // Nothing across all four types ⇒ no section at all, not an empty heading.
  // This is also the pre-fetch state, which is why the sentinel is a sibling
  // of the section rather than something inside it.
  if (!groups.length) {
    return <div ref={sentinelRef} data-testid="home-whats-on-sentinel" aria-hidden="true" />;
  }

  const labels = {
    more: t("more"),
    locale,
    // MEH-4110: the rows can be in the first HTML now; their pictures still
    // wait for the strip to come near, so they do not compete with the
    // first paint (MEH-2233). Until then a card shows its plate.
    pictures: near,
    ...words,
  };

  return (
    // The sentinel ref moves here once there are rows, so a seeded strip still
    // gets its one refresh when it nears the viewport.
    <section
      ref={sentinelRef}
      className="max-w-7xl mx-auto px-4 section-y border-t border-border"
      data-testid="home-whats-on"
    >
      {groups.map((group, index) => (
        <WhatsOnGroup key={group.id} group={group} first={index === 0} labels={labels} />
      ))}
    </section>
  );
}
