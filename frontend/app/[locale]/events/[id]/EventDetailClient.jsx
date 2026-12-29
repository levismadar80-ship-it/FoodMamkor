// @ts-check
"use client";

import SeedMark from "@/components/brand/SeedMark";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
// next-intl's Link keeps the /en prefix (next/link drops it under
// localePrefix: as-needed — MEH-2403 review).
import { Link } from "@/i18n/navigation";
import {
  CalendarBlank,
  CalendarPlus,
  CaretLeft,
  Coins,
  MapPin,
  UsersThree,
} from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import api from "@/lib/api";
import { settleFailedLoad } from "@/lib/errors";
import { FailedOrGone } from "@/components/LoadFailedPage";
import { formatEventDate } from "@/lib/format-date";
import { formatTimeRange } from "@/lib/time-range";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import Breadcrumb from "@/components/Breadcrumb";
import ShareButton from "@/components/ShareButton";
import SaveButton from "@/components/SaveButton";
import ReportButton from "@/components/ReportButton"; // MEH-4182
import DateTile from "@/components/DateTile";
import EntityCover from "@/components/EntityCover";
import OffNotice from "@/components/ui/OffNotice";
import EventEntryRow, { CATEGORY_ICON, PRICE_BASE } from "@/components/EventEntryRow";
import { FEW_SPOTS, toEventEntry } from "@/lib/event-entry";
import { eventWhen, addressNavLinks } from "@/lib/event-when";
import useIsraelToday from "@/lib/use-israel-today";
import { AddressNavLinks } from "@/components/NavAppGlyphs";
import { EVENT_CATEGORIES, OTHER_CATEGORY, eventCategoryLabel } from "@/lib/event-categories";
import { downloadIcs } from "@/lib/event-ics";
import Button from "@/components/ui/Button";
import RegistrationCta from "@/components/RegistrationCta";
import ItemPreviewBar from "@/components/ItemPreviewBar";
import { useItemPreview } from "@/lib/item-preview"; // MEH-4316
import { PreviewModeProvider } from "@/lib/preview-mode";
import SectionHeading from "@/components/ui/SectionHeading";
import Avatar from "@/components/ui/Avatar";
import { SkeletonEventDetail } from "@/components/Skeleton";
import PageTitle from "@/components/ui/PageTitle";

// MEH-1404: reuse the producer-detail static map + Waze/Gmaps block on events
// that carry coords. ssr:false — leaflet touches window at module eval.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";
import { useCityLabel } from "@/lib/place-names-context";
import { endsInCity } from "@/lib/address-line"; // MEH-4467
import { hebrewLang } from "@/lib/hebrew-lang";
import { isDefaultLocale } from "@/i18n/languages";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";

// MEH-3043: short, for the sticky phone bar beside the sign-up button.
/** @type {Intl.DateTimeFormatOptions} */
const BAR_DATE_OPTIONS = { weekday: "short", day: "numeric", month: "numeric" };
// MEH-3057: the tile beside it already says month + day, so the row's text
// is the weekday only («יום שישי · 17:00») — the full date read twice.
/** @type {Intl.DateTimeFormatOptions} */
const DETAIL_DATE_OPTIONS = { weekday: "long" };

// MEH-476 PR 3b2: extracted from app/[locale]/events/[id]/page.js so the
// route can export generateMetadata (Client Components cannot). page.js
// renders this component; logic + state unchanged from pre-3b2 behavior.
/**
 * MEH-3199: `initialEvent` is the page's own server fetch (page.js getEvent),
 * so the first HTML already carries the event — crawlers and slow phones see
 * the content, not a skeleton. The client still refetches with the viewer's
 * token (the owner / admin view), and a failed refetch keeps the server copy.
 * State is seeded once; a later prop change (same id) is not re-applied — the
 * refetch brings the fresh copy. Without it the page loads client-side as before.
 * @param {{ initialEvent?: object | null }} props
 */
/** Whether the places ran out, or only a few are left. An event with no limit has neither. */
function placesOf(event) {
  if (event.max_participants == null) return { isFull: false, few: false };
  const isFull = event.spots_left === 0;
  return { isFull, few: !isFull && event.spots_left != null && event.spots_left <= FEW_SPOTS };
}

/** As on a workshop page: the free places are named only when few are left. */
function PlacesLine({ event, fewLeft }) {
  const t = useTranslations("events.detail");
  const tWorkshop = useTranslations("experiences.detail"); // the same «places left» line
  if (fewLeft) return <p className="font-semibold text-text">{tWorkshop("spots_left_few", { n: event.spots_left })}</p>;
  return <p className="text-text">{t("participants_limit", { n: event.max_participants })}</p>;
}

export default function EventDetailClient({ initialEvent = null } = {}) {
  const t = useTranslations("events.detail");
  const tEvents = useTranslations("events");
  const cityLabel = useCityLabel();
  const locale = useLocale();
  const { id } = useParams();
  // MEH-3861: the Israel day «היום» / «מחר» is read against — the server's
  // while hydrating, the visitor's right after (lib/use-israel-today.js).
  const today = useIsraelToday();
  const [event, setEvent] = useState(initialEvent);
  const [loading, setLoading] = useState(!initialEvent);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // MEH-2548: the owner's upcoming events — «עוד אירועים של…» and, on a
  // past event, «the next one». Best effort: a failure just hides them.
  // Which owner the list answers: a new owner (client-side navigation) never
  // shows the previous owner's list.
  const [moreFor, setMoreFor] = useState(/** @type {{ ownerId: any, list: any[] }} */ ({ ownerId: null, list: [] }));

  useEffect(() => {
    api
      .get(`/events/${id}`)
      .then((r) => setEvent(r.data))
      // MEH-3199: a failed refetch never blanks a page the server already drew,
      // unless the answer is that the event is no longer public.
      .catch((error) =>
        settleFailedLoad(error, {
          drawn: Boolean(initialEvent),
          onGone: () => setEvent(null),
          onFailed: () => setFailed(true),
        }),
      )
      .finally(() => setLoading(false));
  }, [id, initialEvent, attempt]);

  const retry = () => {
    setFailed(false);
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const ownerId = event?.producer_id;
  const { preview, inert } = useItemPreview((user) => Boolean(ownerId) && user.producer_id === ownerId);
  const moreEvents = ownerId && moreFor.ownerId === ownerId ? moreFor.list : [];
  useEffect(() => {
    if (!ownerId) return;
    let live = true;
    api
      // Upcoming only, date-ascending (list_events) — so others[0] is the next one.
      .get("/events", { params: { producer_id: ownerId } })
      .then((r) => live && setMoreFor({ ownerId, list: Array.isArray(r.data) ? r.data : [] }))
      .catch(() => live && setMoreFor({ ownerId, list: [] }));
    return () => {
      live = false;
    };
  }, [ownerId]);

  if (loading) {
    // MEH-858 F7: geometry-matched skeleton; MEH-3983 moved it to
    // components/Skeleton.jsx so the route's loading.js draws the same frame.
    return <SkeletonEventDetail label={t("loading")} />;
  }

  if (!event) {
    return (
      <FailedOrGone failed={failed} onRetry={retry} testid="event-load-failed">
        <div className="max-w-3xl mx-auto px-4 py-16 text-center">
          <div className="mb-4 flex justify-center">
            <SeedMark size={76} />
          </div>
          <p className="text-fg-muted mb-6">{t("not_found")}</p>
          <Link href="/events" className="text-primary hover:underline">
            {t("back_to_all")}
          </Link>
        </div>
      </FailedOrGone>
    );
  }

  // The canonical page address for share + the calendar entry. MEH-3199: this
  // also renders on the server now, where it is "" — ShareButton and the
  // calendar link read it only in click handlers, after hydration.
  const pageUrl = typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}`;

  // MEH-2548: «היום» / «מחר» / «השבוע» beside the date, or the past-event
  // notice (Israel calendar — lib/event-when.js).
  const when = eventWhen(event.event_date, today);
  const isPast = when === "past";
  const CatIcon = CATEGORY_ICON[event.category] ?? CalendarBlank;
  const hasCoords = event.lat != null && event.lng != null;
  // Waze / Google from the address when there is no map point (organizer
  // events have none) — MiniMap carries its own buttons when there is one.
  // MEH-4467: «שוק האיכרים בחיפה» already says it; in English the city's name is the part she can read.
  const placeSaysCity = cityLabel(event.city) === event.city && endsInCity(event.location, event.city); // guard-ok: asks if the page shows the town as stored or translated
  const nav = hasCoords ? null : addressNavLinks(event.location, event.city);
  // Upcoming events of the same owner, this one excluded. On a past event the
  // first of them is «the next one» (shown under the notice, not repeated).
  const others = moreEvents.filter((e) => String(e.id) !== String(event.id));
  // A cancelled event keeps its page (Google is told EventCancelled), so it
  // says so, and points on to the owner's next one like a finished event.
  const isCancelled = event.is_active === false;
  const isOver = isPast || isCancelled;
  const nextEvent = isOver ? others[0] : null;
  const moreList = (isOver ? others.slice(1) : others).slice(0, 3);

  const day = formatEventDate(event.event_date, locale, { day: "numeric" });
  // MEH-2989: the tile is 44px wide — an English month name needs the short form.
  const month = formatEventDate(event.event_date, locale, { month: isDefaultLocale(locale) ? "long" : "short" });

  // MEH-2768: the CTA follows the owner's «איך נרשמים?» choice. The old
  // «יצירת קשר עם בית העסק» fallback is gone — every event has a method now
  // (site_form by default), and the on-site form carries «או שאלה למארחת».
  const { isFull, few } = placesOf(event);
  const fewLeft = !isOver && few;
  // MEH-3043: the date beside the sign-up button on the sticky phone bar.
  const barNote = [
    formatEventDate(event.event_date, locale, BAR_DATE_OPTIONS),
    formatTimeRange(event.event_time) || null,
  ].filter(Boolean).join(" · ");
  const cta =
    isOver ? null : (
      <RegistrationCta
        kind="events"
        itemId={event.id}
        title={event.title}
        method={event.registration_method}
        phone={event.producer_phone}
        producerId={event.producer_id}
        producerName={event.producer_name}
        url={event.registration_url}
        isFull={isFull}
        closed={Boolean(event.signup_closed)}
        paid={Boolean(event.price_on_request || event.price > 0)}
        barNote={barNote}
      />
    );

  const infoRow = "flex items-center gap-3 px-4 py-3";
  const infoIcon = "shrink-0 w-9 h-9 rounded-md bg-green-50 text-primary grid place-items-center";

  return (
    <PreviewModeProvider active={inert}>
    {preview && <ItemPreviewBar kind="events" />}
    <div className="pb-12" data-testid="event-detail">
      {/* MEH-2548: cover — the event's photo; with none the page starts at
          its title. MEH-2989: the date tile
          lives in the details card's date row, not on the cover. */}
      {/* MEH-2992: one shared masthead (was a byte-identical copy per page).
          MEH-2989: no date tile on the cover — the date row carries it. */}
      {/* MEH-3459: the owner's first photo when the event has none — the same
          fallback the list rows and the home card use (MEH-2546), so tapping a
          card never swaps its photo for a bare band. */}
      <EntityCover
        imageUrl={event.image_url || event.owner_image_url}
        alt={event.title}
        actions={<SaveButton itemType="event" itemId={event.id} itemName={event.title} />}
        testIdPrefix="event"
      />

      <div className="max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:items-start">
        <div className="lg:col-start-1">
          <Breadcrumb
            items={[
              { href: "/events", label: t("breadcrumb_events") },
              { label: event.title },
            ]}
            className="mb-3"
          />
          {/* MEH-2675: a known category opens the events list filtered to it
              (?category= deep link, EventsClient.jsx); a legacy value outside
              EVENT_CATEGORIES would filter to nothing, so it stays plain. */}
          {/* MEH-2989: «אחר» tells the visitor nothing — no chip for it. */}
          <CategoryChip category={event.category} Icon={CatIcon} />
          <PageTitle kind="page" className="mb-3" lang={hebrewLang(event.title)}>
            {event.title}
          </PageTitle>
          {/* MEH-2548: who runs it, right under the title (Eventbrite / Luma
              byline) — since MEH-2989 the only owner link on the page. */}
          <Byline event={event} />

          {/* MEH-2548: an old link (a share, a search result) to a finished
              event points at the owner's next one instead of a dead end. */}
          {isOver && <OverNotice cancelled={isCancelled} event={event} nextEvent={nextEvent} />}
        </div>

        {/* Details card: below the title on mobile, a sticky side card on
            desktop (Airbnb / Eventbrite). */}
        <aside className={`mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 ${SIDE_CARD_STICKY} space-y-4`}>
          <div className="bg-surface border border-border rounded-lg overflow-hidden lg:shadow-lg" data-testid="event-info">
            <div className={infoRow}>
              {/* MEH-2989: the date tile is this row's icon (Luma) — the
                  date used to repeat on the cover and in a desktop header. */}
              <DateTile month={month} day={day} testId="event-date-tile" />
              <p className="flex-1 min-w-0 font-semibold text-text">
                {/* MEH-2837: the date and the time range each stay whole, so a
                    wrap can only happen at «·» (the year used to drop to the
                    hours' line). */}
                <span className="whitespace-nowrap">{formatEventDate(event.event_date, locale, DETAIL_DATE_OPTIONS)}</span>
                {event.event_time && (
                  // MEH-2469: «09:30–15:00» when there is an end time. The «·»
                  // stays outside the LTR isolate so it keeps following the date.
                  <>
                    {" · "}
                    <span dir="ltr" className="whitespace-nowrap">{formatTimeRange(event.event_time, event.end_time)}</span>
                  </>
                )}
              </p>
              {when && when !== "past" && (
                <span data-testid="event-when" className="shrink-0 text-xs font-bold px-2.5 py-1 rounded-full bg-surface-card text-accent">
                  {t(`when_${when}`)}
                </span>
              )}
            </div>
            {(event.location || event.city) && (
              <div className="border-t border-border">
                <div className={infoRow}>
                  <span className={infoIcon}><MapPin size={18} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <p className="font-semibold text-text">{event.location || cityLabel(event.city)}</p>
                    {event.location && event.city && !placeSaysCity && <p className="text-sm text-fg-muted">{cityLabel(event.city)}</p>}
                  </div>
                </div>
                {nav && <AddressNavLinks links={nav} testId="event-nav-links" />}
              </div>
            )}
            <div className={`${infoRow} border-t border-border`}>
              <span className={infoIcon}><Coins size={18} aria-hidden="true" /></span>
              {/* MEH-1031: bidi-isolate the price (currency+number) so it can't flip in RTL.
                  MEH-2804 / ADR-039: the same display-numeral token as the event
                  row (Frank Ruhl bold, dark text) for free and paid alike — minus
                  ms-auto, since here it sits beside its icon, not at the row end. */}
              <p className={PRICE_BASE} data-testid="event-detail-price">
                {/* MEH-4423: «מחיר בפנייה» (the product wording), never «כניסה חופשית». */}
                <EventPrice event={event} />
              </p>
            </div>
            {event.max_participants && (
              <div className={`${infoRow} border-t border-border`}>
                <span className={infoIcon}><UsersThree size={18} aria-hidden="true" /></span>
                <PlacesLine event={event} fewLeft={fewLeft} />
              </div>
            )}
            {/* MEH-4821: the phone's chat button steps aside for the sign-up. */}
            <div className="border-t border-border p-4 space-y-3" data-chat-hide={cta ? "" : undefined}>
              {cta}
              {/* MEH-2468 share + add-to-calendar; MEH-2548 as two equal
                  buttons with icons (Luma, Eventbrite). */}
              {/* MEH-4316: no link out of a preview; a business not yet approved would share a 404. */}
              {!preview && (
              <div className="flex flex-wrap gap-3" data-testid="event-actions">
                <ShareButton
                  variant="outline"
                  subject="event"
                  url={pageUrl}
                  title={event.title}
                  city={event.city}
                  category={eventCategoryLabel(tEvents, event.category, "event", locale)}
                />
                {!isOver && (
                  <Button
                    type="button"
                    onClick={() => downloadIcs(event, { url: pageUrl })}
                    data-testid="event-add-to-calendar"
                    variant="outlined" size="sm" className="flex-1"
                  >
                    <CalendarPlus size={18} aria-hidden="true" />
                    {t("add_to_calendar")}
                  </Button>
                )}
              </div>
              )}
            </div>
          </div>
        </aside>

        <div className="lg:col-start-1 mt-8 lg:mt-8 space-y-8">
          {/* MEH-2989: «about» before the map, as on Luma / Eventbrite / Meetup. */}
          {event.description && (
            <div data-testid="event-description" className="max-w-read text-lg leading-relaxed whitespace-pre-line text-text/90" lang={hebrewLang(event.description)}>
              {event.description}
            </div>
          )}

          {/* MEH-1404: map + navigation buttons when the event has coordinates. */}
          {hasCoords && <MiniMap lat={event.lat} lng={event.lng} name={event.title} />}

          {/* MEH-2548: the owner's other upcoming events (Meetup «more events
              from this group»). Absent when there are none. */}
          {moreList.length > 0 && event.producer_name && (
            <section aria-labelledby="event-more-heading" data-testid="event-more">
              <SectionHeading id="event-more-heading" size="content" className="mb-3">
                {t("more_from", { name: event.producer_name })}
              </SectionHeading>
              <ul className="border-t border-border">
                {moreList.map((ev) => (
                  <li key={ev.id}>
                    <EventEntryRow entry={toEventEntry({ ...ev, producer_name: null }, "events", t, today)} freeLabel={t("free")} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* MEH-2989: no owner card and no «כל האירועים» link at the end —
              both repeated the byline under the title and the «אירועים» tab. */}

          {/* MEH-4182: last, small and grey, as Eventbrite's «Report this
              event». Signed-in only (the button renders nothing for a guest). */}
          <div><ReportButton kind="event" itemId={event.id} /></div>
        </div>
      </div>
    </div>
    </PreviewModeProvider>
  );
}

/** The event's category, as a way to more of its kind.
 * @param {{ category?: string | null, Icon: any }} props */
function CategoryChip({ category, Icon }) {
  const tEvents = useTranslations("events");
  const locale = useLocale();
  if (!category || category === OTHER_CATEGORY) return null;
  if (!EVENT_CATEGORIES.some((c) => c.key === category)) {
    return (
      <span data-testid="event-category" className="inline-flex items-center gap-1 bg-green-50 text-primary text-xs px-3 py-1 rounded-full mb-3">
        <Icon size={12} weight="bold" aria-hidden="true" />
        {eventCategoryLabel(tEvents, category, "event", locale)}
      </span>
    );
  }
  return (
    <Link
      href={`/events?category=${encodeURIComponent(category)}`}
      data-testid="event-category"
      className="tap-area inline-flex items-center gap-1 md:mt-2 bg-green-50 text-primary text-xs px-3 py-1 rounded-full mb-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
    >
      <Icon size={12} weight="bold" aria-hidden="true" />
      {eventCategoryLabel(tEvents, category, "event", locale)}
    </Link>
  );
}

/** The page of whoever holds the event; null for an organizer with no page. @param {any} event */
function ownerPage(event) {
  if (event.owner_kind !== "organizer") return `/producer/${event.producer_id}`;
  return event.owner_slug ? `/organizers/${event.owner_slug}` : null;
}

/** MEH-2461: who owns this event, a business or an organizer (ADR-036).
 * @param {{ event: any }} props */
function Byline({ event }) {
  const t = useTranslations("events.detail");
  if (!event.producer_name) return null;
  const isOrganizerEvent = event.owner_kind === "organizer";
  const ownerLabel = isOrganizerEvent
    ? t("organizer_line", { name: event.producer_name })
    : `${t("organized_by")} ${event.producer_name}`;
  if (isOrganizerEvent && !event.owner_slug) {
    return <p data-testid="event-byline" className="text-base text-text">{ownerLabel}</p>;
  }
  const ownerHref = ownerPage(event);
  return (
    <Link
      href={ownerHref}
      data-testid="event-byline"
      className="inline-flex items-center gap-2 min-h-touch text-base text-text hover:text-primary rounded transition focus-ring"
    >
      {/* MEH-3461: the shared Avatar (was a hand-drawn circle). */}
      <Avatar name={event.producer_name} fallback="" size={28} tone="soft" aria-hidden="true" letterClassName="text-sm font-bold" />
      <span>{ownerLabel}</span>
      <CaretLeft size={14} className="shrink-0 text-primary ltr:rotate-180" aria-hidden="true" />
    </Link>
  );
}

/** The event is over or was cancelled: say so, and point at the owner's next one.
 * @param {{ cancelled: boolean, event: any, nextEvent: any }} props */
function OverNotice({ cancelled, event, nextEvent }) {
  const t = useTranslations("events.detail");
  const today = useIsraelToday();
  const ownerName = event.producer_name;
  return (
    <OffNotice
      data-testid={cancelled ? "event-cancelled-notice" : "event-past-notice"}
      href={ownerPage(event)}
      linkLabel={ownerName ? t("owner_page", { name: ownerName }) : ""}
      next={nextEvent && (
        <div data-testid="event-past-next">
          <EventEntryRow entry={toEventEntry({ ...nextEvent, producer_name: null }, "events", t, today)} freeLabel={t("free")} />
        </div>
      )}
    >
      {t(cancelled ? "cancelled_notice" : "past_notice")}
      {nextEvent && ownerName && <> {t("past_next", { name: ownerName })}</>}
    </OffNotice>
  );
}

/** @param {{ event: any }} props */
function EventPrice({ event }) {
  const t = useTranslations("events.detail");
  const tPrice = useTranslations("product_price");
  if (event.price_on_request) return tPrice("varies");
  return event.price > 0 ? <span>{formatPrice(event.price)}</span> : t("free");
}
