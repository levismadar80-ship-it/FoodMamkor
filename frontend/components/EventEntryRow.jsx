// @ts-check
"use client";

/**
 * EventEntryRow — the date-rail row for one event or experience (MEH-134
 * "The Almanac"). One owner for that look: /events, /experiences and the home
 * «אירועים קרובים» preview all render through it.
 *
 * MEH-2497: lifted out of EventsClient so the home preview stops drawing its
 * own card. That card always reserved a fixed image area and filled it with a
 * leaf placeholder when the event had no photo (every event, at the time) —
 * the opposite of what MEH-2468 decided here: a thumbnail only when a photo
 * exists, never an empty box. The link is next-intl's, so /en keeps its
 * prefix (next/link dropped it under localePrefix: as-needed).
 */

import { surfaceLook } from "@/components/ui/surface-look";
import Avatar from "@/components/ui/Avatar";
import DotFacts from "@/components/ui/DotFacts";
import { useLocale, useTranslations } from "next-intl";
import {
  Basket,
  CalendarBlank,
  CookingPot,
  ForkKnife,
  MapTrifold,
  Path,
  Plant,
  Storefront,
} from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { WorkshopIcon } from "@/lib/fulfillment-icons";
import SaveButton from "./SaveButton";
import useImageLoads from "@/lib/use-image-loads";
import { cssUrl } from "@/lib/css-url";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { formatEventDate } from "@/lib/format-date";
import { railWeekday } from "@/lib/rail-weekday";
import { formatTimeRange } from "@/lib/time-range";
// MEH-1140: canonical shekel format ("35\u00A0₪", MEH-3816) — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { useCityLabel } from "@/lib/place-names-context";
import { OTHER_CATEGORY, eventCategoryLabel } from "@/lib/event-categories";
import { distinctFrom } from "@/lib/distinct-text";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

// Category glyph per wire value (Phosphor only — ADR-013). Falls back to
// CalendarBlank for any unmapped/free-text category.
export const CATEGORY_ICON = {
  "סדנה": WorkshopIcon,
  "סיור": Path,
  "שוק": Storefront,
  "קטיף": Basket,
  "טעימות": ForkKnife,
  "בישול": CookingPot,
  "תזונה": Plant,
  "סיור אוכל": MapTrifold,
  "חקלאות": Plant,
};

// MEH-2804 / ADR-039: the price token, shared by free and paid. PRICE_BASE is
// the token itself, shared with the home page's row (HomeWhatsOn), colour
// included (a price is always the dark text colour, docs/DESIGN.md «Prices»).
export const PRICE_BASE = "font-headline-display font-bold text-base md:text-lg numeric text-text";
// The chip opens the row and the price closes it; a price alone on its row
// (no chip, or no room beside it) opens it, under the text above (MEH-4821).
// MEH-4467: a full-width desktop row is ~900px wide, and a price at its far end
// loses its chip. There it follows the chip; the narrow home cards keep the end.
const footerClasses = (compact) =>
  compact ? { row: "justify-between", chip: "me-auto " } : { row: "justify-between md:justify-start", chip: "" };

// MEH-2547: toEventEntry lives in lib/event-entry.js (no "use client") so the
// server-rendered organizer page can build rows too; re-exported for the
// existing client callers.
export { toEventEntry } from "@/lib/event-entry";

/** MEH-4423: «מחיר בפנייה» (the product wording) — its own component so rows
 * with a price or free entry never ask for the translations. */
function PriceOnRequestLabel() {
  const t = useTranslations("product_price");
  return t("varies");
}

/** The price's words. A workshop is priced per person, said beside the number. */
function EntryPrice({ entry, isExp, freeLabel }) {
  const tUnit = useTranslations("price_unit");
  if (entry.priceOnRequest) return <PriceOnRequestLabel />;
  if (!(entry.price > 0)) return freeLabel;
  return <>{formatPrice(entry.price)}{isExp && ` ${tUnit("person")}`}</>;
}

/** The places come before the category and the price. On a phone they fill a line
 * of their own (no room for a third text); from 768 up all stand in one row. */
const placesLine = "text-sm font-semibold text-text max-md:basis-full";

/** «אין יותר מקומות», else «נשארו 3 מקומות» in the words of the event's own page.
 * @param {{ full?: boolean, few?: number | null }} props */
function PlacesLabel({ full, few }) {
  const tEvents = useTranslations("events");
  const tDetail = useTranslations("experiences.detail");
  if (!full && !few) return null;
  return (
    <span className={placesLine} data-testid={full ? "event-row-full" : "event-row-few"}>
      {full ? tEvents("no_places") : tDetail("spots_left_few", { n: few })}
    </span>
  );
}

/** MEH-4020: the rail of a by-arrangement workshop — its own component so
 * rows without one never ask for the translations. */
function ByArrangementRail({ className }) {
  const t = useTranslations("experiences.new");
  return (
    <div className="py-4 md:py-5 grid justify-items-center content-start">
      <span
        className={`text-2xs font-semibold text-center leading-tight px-1.5 ltr:px-1 ltr:tracking-tight py-1 rounded-md ${className}`}
        data-testid="event-row-by-arrangement"
      >
        {t("when_by_arrangement")}
      </span>
    </div>
  );
}

/** The rail's month. Under a heading that names the month it is not printed
 * again, but a screen reader still hears the full date. */
function RailMonth({ month, underMonth }) {
  return <span className={underMonth ? "sr-only" : "text-xs text-fg-muted"}>{month}</span>;
}

/** The day, its name, the month and the hour; a workshop by arrangement says that instead. */
function DateRail({ entry, underMonth, chip, accentText }) {
  const locale = useLocale();
  if (entry.byArrangement) return <ByArrangementRail className={chip} />;
  const part = (/** @type {Intl.DateTimeFormatOptions} */ options) => formatEventDate(entry.date, locale, options);
  // MEH-2619: start time only. The «09:30–15:00» range (MEH-2469) is wider
  // than the 64px date rail at 375; the full range
  // stays on the event page, as in Meetup/Facebook lists.
  const time = formatTimeRange(entry.time);
  return (
    <div className="py-4 md:py-5 grid justify-items-center content-start gap-0.5">
      <span className="font-headline-display font-bold text-3xl md:text-5xl leading-none text-text numeric">
        {part({ day: "2-digit" })}
      </span>
      <DayName near={entry.nearDay} weekday={part({ weekday: railWeekday(locale) })} />
      <RailMonth month={part({ month: "long" })} underMonth={underMonth} />
      {time && (
        <span dir="ltr" data-testid="event-row-time" className={`font-headline-display font-semibold text-sm mt-1 numeric ${accentText}`}>
          {time}
        </span>
      )}
    </div>
  );
}

/** The type chip. «אחר» tells a visitor nothing, so it is not drawn (the event
 * page hides it too). */
function EntryRowCategory({ category, isExp, Icon, className }) {
  const locale = useLocale();
  const tEvents = useTranslations("events");
  if (!category || category === OTHER_CATEGORY) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full ${className}`}>
      <Icon size={12} weight="bold" aria-hidden="true" />
      {eventCategoryLabel(tEvents, category, isExp ? "experience" : "event", locale)}
    </span>
  );
}

/** On a phone a row of the list is a card of its own; the home page's compact row keeps its line. */
const rowFrame = (/** @type {boolean} */ compact) =>
  compact
    ? { card: "", line: "border-b" }
    : { card: " max-md:mb-3 max-md:overflow-hidden max-md:rounded-xl max-md:bg-surface-card", line: "md:border-b" };

// The date-rail row — the page's signature gesture. Date leads (Frank
// Ruhl day numeral); the type is said by its chip, not by a colour bar down
// the edge (MEH-4467); the time and
// the price are upright Frank Ruhl too (MEH-4487, ADR-039): Cormorant's
// thin italic old-style figures read as a rendering fault on a phone.
//
// `lead` (24/12/2026): the first row of the events list opens with its photo
// large, above the row on a phone and beside it from md. Only with a photo; a
// row that has none keeps the ordinary shape.
//
// `underMonth`: the row sits under a heading that names its month (RailMonth).
export default function EventEntryRow({ entry, freeLabel, compact = false, lead = false, underMonth = false }) {
  const cityLabel = useCityLabel();
  const isExp = entry.accent === "gold";
  const Icon = CATEGORY_ICON[entry.category] ?? CalendarBlank;
  const accentText = isExp ? "text-accent" : "text-primary";
  // MEH-2069: bg-accent/10 on the page background (cream, #f5f0e8) computed
  // 4.07:1 — AA fail for text-xs (12px). Same usage-level fix already applied
  // twice (MEH-2025/#2825, MEH-2032/#2909): solid bg-surface-card gets
  // text-accent to 5.19:1.
  const catChip = isExp ? "bg-surface-card text-accent" : "bg-green-50 text-primary";
  const footer = footerClasses(compact);
  const frame = rowFrame(compact);
  const meta = [entry.who, cityLabel(entry.city), entry.schedule].filter(Boolean);

  // MEH-2546: every row has a picture — the event photo, else the owner's
  // photo (with the owner's initial on it, so it doesn't read as the event's
  // own), else a category tile. Never an empty box, never a stock photo.
  // `compact` (home preview, ~400px rows 3-up from lg): the picture moves to a
  // band across the top of the row there instead of being dropped.
  // MEH-3894: a photo the browser cannot load falls to the next one — the
  // event's own, then the owner's, then the tile — never an empty box.
  // useImageLoads probes the thumbnail URL; the 16:9 band is the same source.
  const thumbOf = (/** @type {string} */ url) => optimizeCloudinary(url, { aspectRatio: "1:1", width: 224 });
  const ownPicture = useImageLoads(entry.image ? thumbOf(entry.image) : null) ? entry.image : null;
  const ownerPicture = useImageLoads(!ownPicture && entry.ownerImage ? thumbOf(entry.ownerImage) : null)
    ? entry.ownerImage
    : null;
  const picture = ownPicture || ownerPicture;
  const big = lead && Boolean(picture);
  // Under the heading "by arrangement" the rail would only say it again
  // (Sapir 01/01), so the row has no rail and its words start at the edge.
  const noRail = entry.byArrangement && underMonth;
  const cols = noRail
    ? "grid-cols-[1fr_auto]"
    : compact
    ? "grid-cols-[64px_1fr_auto] ltr:max-md:grid-cols-[76px_1fr_auto] md:grid-cols-[104px_1fr_auto] lg:grid-cols-[104px_1fr]"
    : "grid-cols-[64px_1fr_auto] ltr:max-md:grid-cols-[76px_1fr_auto] md:grid-cols-[104px_1fr_auto]";
  // MEH-2802: in the home 3-up grid (lg+) every row must FILL its grid cell, or
  // the cell stretches while the row ends where its content ends — three cards
  // of three heights, the bottom border stopping short, the
  // chip+price rows on three different lines. Card pattern (MDN cookbook, as
  // ProducerCard): wrapper + link h-full, band = row 1, rail+body = the 1fr
  // row 2, body a column with the chip row pushed to its bottom. lg-only and
  // compact-only, so the phone list and every full-width caller are untouched.
  // The title clamps to 2 lines there on purpose (MEH-2802 AC): one very long
  // title would otherwise set the height of all three cards.
  // Guard: e2e/flows/45-card-grid-equal-height.spec.ts.
  const fill = compact
    ? {
        wrapper: " lg:h-full",
        link: " lg:h-full lg:grid-rows-[auto_1fr]",
        body: " lg:flex lg:flex-col",
        title: " lg:line-clamp-2",
        footer: " lg:mt-auto lg:pt-3",
      }
    : { wrapper: "", link: "", body: "", title: "", footer: "" };
  const thumbBg = picture
    ? { backgroundImage: cssUrl(optimizeCloudinary(picture, big ? { aspectRatio: "16:10", width: 900 } : { aspectRatio: "1:1", width: 224 })) }
    : undefined;
  const tileTone = isExp ? "bg-surface-card text-accent" : "bg-green-50 text-primary";
  // MEH-3009: the owner's initial now marks EVERY picture row — the event's
  // own photo too, not only the owner-photo fallback — so the list reads
  // uniform (Luma's host mark). A category tile has no photo to mark.
  const pictureFace = picture ? (
    !entry.ownerInitial ? null : (
      // MEH-3461: the shared Avatar (was a hand-drawn circle). The entry
      // already holds the initial, so it is passed as the name.
      <Avatar
        name={entry.ownerInitial}
        fallback=""
        size={20}
        tone="photo"
        data-testid="event-row-owner-initial"
        className="absolute bottom-1 end-1"
        letterClassName="text-2xs font-bold"
      />
    )
  ) : (
    <Icon size={24} weight="regular" />
  );

  // MEH-2559: the heart sits on the picture's corner as a SIBLING of the row
  // link — a button inside an <a> is invalid and would follow the link.
  return (
    <div className={`relative [container:event-row/inline-size]${frame.card}${fill.wrapper}`} data-testid={compact ? "event-row-compact" : undefined}>
      {/* MEH-4181: no href (a draft's event on its preview) → the same row, not a link. */}
      <RowShell
        href={entry.href}
        className={`relative grid ${cols}${fill.link} ${frame.line} border-border transition${entry.href ? " hover:bg-surface-card focus-ring-inset" : ""}`}
      >
        {/* MEH-4417: the desktop photo band is the grid's first child in the
            DOM, so it takes the top row by source order. With `order-first`
            it was parsed last and, on a frame painted mid-parse, pushed the
            row's text down when it arrived. */}
        {compact && (
          <div
            aria-hidden="true"
            data-testid="event-row-band"
            className={`hidden lg:grid col-span-full h-28 bg-cover bg-center place-items-center relative ${picture ? "bg-border" : tileTone}`}
            style={
              picture
                ? { backgroundImage: cssUrl(optimizeCloudinary(picture, { aspectRatio: "16:9", width: 640 })) }
                : undefined
            }
          >
            {pictureFace}
          </div>
        )}
        {big && picture && (
          <div
            aria-hidden="true"
            data-testid="event-row-lead-photo"
            className="col-span-full aspect-[16/9] bg-cover bg-center bg-border md:hidden"
            style={{ backgroundImage: cssUrl(optimizeCloudinary(picture, { aspectRatio: "16:9", width: 900 })) }}
          />
        )}
        {/* date rail */}
        {/* MEH-4020: a by-arrangement workshop's date is a placeholder —
            the rail names the arrangement instead. */}
        {!noRail && <DateRail entry={entry} underMonth={underMonth} chip={catChip} accentText={accentText} />}
        {/* body */}
        <div className={`py-4 md:py-5 ${noRail ? "" : "ps-3 "}pe-4 min-w-0${fill.body}`}>
          {/* MEH-858 F5: category eyebrow removed — it duplicated the pill chip
              below (and uppercase tracking was a no-op on Hebrew). The glyph now
              leads the chip, so the category shows once, still with its icon. */}
          {/* With the photo gone (enlarged text) the heart sits over the words: an
              empty float in its corner makes the title's first line go around it. */}
          <h3 className={`[@container_event-row_(max-width:14rem)]:before:float-end [@container_event-row_(max-width:14rem)]:before:size-8 [@container_event-row_(max-width:14rem)]:before:content-[''] font-headline-md text-lg md:text-2xl font-bold text-text leading-snug${fill.title}`} lang={hebrewLang(entry.title)}>
            {entry.title}
          </h3>
          {/* MEH-2476: line-clamp — a long recurring schedule must not stack
              several lines into a 375px row. */}
          <DotFacts className="mt-1 text-sm text-fg-muted" facts={meta.map((m) => <span key={m} className="line-clamp-2">{keepNumbersWhole(m)}</span>)} />
          {/* A description that only repeats the title is not said twice. */}
          {distinctFrom(entry.description, entry.title) && (
            <p className="max-w-read text-sm text-text/85 line-clamp-2 mt-2 leading-relaxed" lang={hebrewLang(entry.description)}><bdi>{keepNumbersWhole(entry.description)}</bdi></p>
          )}
          <div
            className={`flex items-center gap-2 mt-3 flex-wrap ${footer.row}${fill.footer}`}
            data-testid={compact ? "event-row-footer" : undefined}
          >
            {/* MEH-4467: said on the row, before she opens the page to sign up. */}
            <PlacesLabel full={entry.noPlaces} few={entry.fewPlaces} />
            <EntryRowCategory category={entry.category} isExp={isExp} Icon={Icon} className={`${footer.chip}${catChip}`} />
            {/* MEH-2804 / ADR-039: ONE price token for free and paid — a
                display numeral (Frank Ruhl bold, upright), so «כניסה חופשית»
                reads as an offer and not as the weakest thing on the card.
                The date-rail TIME above is upright Frank Ruhl too (MEH-4487). */}
            <span className={PRICE_BASE} data-testid="event-row-price">
              <EntryPrice entry={entry} isExp={isExp} freeLabel={freeLabel} />
            </span>
          </div>
        </div>
        {/* Decorative: the row is a link already named by its title. */}
        <div
          aria-hidden="true"
          data-testid="event-row-image"
          data-kind={!picture ? "category" : ownPicture ? "event" : "owner"}
          // Decorative, so it gives its room to the words when the text is enlarged.
          className={`[@container_event-row_(max-width:14rem)]:hidden relative overflow-hidden my-4 md:my-5 me-4 ${big ? "hidden md:grid md:w-[400px] md:h-[250px]" : "grid w-20 h-20 md:w-28 md:h-28"} bg-cover bg-center place-items-center ${picture ? surfaceLook("sand", "row", "none") : `rounded-md ${tileTone}`}${compact ? " lg:hidden" : ""}`}
          style={thumbBg}
        >
          {pictureFace}
        </div>
      </RowShell>
      {/* On the large photo the heart sits inside it, not on its corner. */}
      <div className={`absolute top-2 end-2 z-10${big ? " md:top-7 md:end-6" : ""}`}>
        <SaveButton itemType={isExp ? "experience" : "event"} itemId={entry.id} itemName={entry.title} variant="row" />
      </div>
    </div>
  );
}

/** «היום» / «מחר» in place of the weekday, when the event is that near.
 * @param {{ near?: "today" | "tomorrow" | null, weekday: string }} props */
function DayName({ near, weekday }) {
  const tEvents = useTranslations("events");
  return near ? (
    <span className="text-xs font-bold text-primary mt-1" data-testid="event-row-near">{tEvents(`list.when_${near}`)}</span>
  ) : (
    <span className="text-xs font-semibold text-fg-muted mt-1">{weekday}</span>
  );
}

/** @param {{ href?: string | null, className: string, children: import("react").ReactNode }} props */
function RowShell({ href, className, children }) {
  return href ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <div className={className} data-testid="event-row-static">
      {children}
    </div>
  );
}
