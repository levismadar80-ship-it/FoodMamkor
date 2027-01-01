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
  MapPin,
  Users,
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
import EntityCover from "@/components/EntityCover";
import OffNotice from "@/components/ui/OffNotice";
import EventEntryRow, { CATEGORY_ICON } from "@/components/EventEntryRow";
import { FEW_SPOTS, toEventEntry } from "@/lib/event-entry";
import MoreFromBusiness from "@/components/offer-detail/MoreFromBusiness";
import { eventWhen, addressNavLinks } from "@/lib/event-when";
import useIsraelToday from "@/lib/use-israel-today";
import { eventSubject, useAssistantSubject } from "@/lib/assistant-subject"; // MEH-4821
import { EVENT_CATEGORIES, OTHER_CATEGORY, eventCategoryLabel } from "@/lib/event-categories";
import { downloadIcs } from "@/lib/event-ics";
import { coordsNavLinks } from "@/lib/nav-links";
import RegistrationCta from "@/components/RegistrationCta";
import { isDefaultLocale } from "@/i18n/languages";
import ItemPreviewBar from "@/components/ItemPreviewBar";
import { useItemPreview } from "@/lib/item-preview"; // MEH-4316
import { PreviewModeProvider } from "@/lib/preview-mode";
import EntityHead from "@/components/business/EntityHead";
import EntityTicket, { TicketAction, TicketFact, TicketFacts, TicketNotices, TicketStub, TicketWhen, TICKET_DATE_OPTIONS } from "@/components/business/EntityTicket";
import NavigateButton from "@/components/NavigateButton";
import DotFacts from "@/components/ui/DotFacts";
import { SkeletonEventDetail } from "@/components/Skeleton";

// MEH-1404: reuse the producer-detail static map + Waze/Gmaps block on events
// that carry coords. ssr:false — leaflet touches window at module eval.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";
import { useCityLabel } from "@/lib/place-names-context";
import { endsInCity } from "@/lib/address-line"; // MEH-4467
import { hebrewLang } from "@/lib/hebrew-lang";
import MarkedText from "@/components/ui/MarkedText";

/** @type {Intl.DateTimeFormatOptions} */
const DETAIL_DATE_OPTIONS = { weekday: "long" };
// MEH-3043: short, for the sticky phone bar beside the sign-up button.
/** @type {Intl.DateTimeFormatOptions} */
const BAR_DATE_OPTIONS = { weekday: "short", day: "numeric", month: "numeric" };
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

export default function EventDetailClient({ initialEvent = null } = {}) {
  const t = useTranslations("events.detail");
  const tTicket = useTranslations("ticket");
  const tEvents = useTranslations("events");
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

  const gone = Boolean(event) && (event.is_active === false || eventWhen(event.event_date, today) === "past");
  useAssistantSubject(
    preview ? null : eventSubject(event, { over: gone, next: moreEvents.some((e) => String(e.id) !== String(event?.id)) }),
  );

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
          <Link href="/events" className="tap-area text-primary hover:underline">
            <MarkedText mark="back">{t("back_to_all")}</MarkedText>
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
  // Upcoming events of the same owner, this one excluded. On a past event the
  // first of them is «the next one» (shown under the notice, not repeated).
  const others = moreEvents.filter((e) => String(e.id) !== String(event.id));
  // A cancelled event keeps its page (Google is told EventCancelled), so it
  // says so, and points on to the owner's next one like a finished event.
  const isCancelled = event.is_active === false;
  const isOver = isPast || isCancelled;
  const nextEvent = isOver ? others[0] : null;
  const moreList = (isOver ? others.slice(1) : others).slice(0, 3);

  // MEH-2768: the CTA follows the owner's «איך נרשמים?» choice. The old
  // «יצירת קשר עם בית העסק» fallback is gone — every event has a method now
  // (site_form by default), and the on-site form carries «או שאלה למארגנים».
  const { isFull, few } = placesOf(event);
  const fewLeft = !isOver && few;
  // MEH-3043: the date beside the sign-up button on the sticky phone bar.
  const barNote = [
    formatEventDate(event.event_date, locale, BAR_DATE_OPTIONS),
    formatTimeRange(event.event_time) || null,
  ].filter(Boolean).join(" · ");
  const day = formatEventDate(event.event_date, locale, { day: "numeric" });
  const month = formatEventDate(event.event_date, locale, { month: isDefaultLocale(locale) ? "long" : "short" });
  const canCalendar = !preview && !isOver;
  // By the address when there is no map point: organizer events have none.
  const cardNav = coordsNavLinks(event.lat, event.lng) ?? addressNavLinks(event.location, event.city);
  /** The card after the dashed line; the sign-up fills its slots (RegistrationCta). @param {any} slots */
  const stub = ({ question, ...slots }) => (
    <TicketStub
      price={<EventPrice event={event} />}
      priceIsText={event.price_on_request || !(event.price > 0)}
      priceTestId="event-detail-price"
      {...slots}
      actions={[
        !isOver && cardNav && <NavigateButton key="nav" look="action" links={cardNav} testId="event-nav" />,
        canCalendar && (
          <TicketAction
            key="calendar"
            icon={CalendarPlus}
            label={tTicket("calendar")}
            aria-label={t("add_to_calendar")}
            onClick={() => downloadIcs(event, { url: pageUrl })}
            testId="event-add-to-calendar"
          />
        ),
        question,
      ]}
    />
  );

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
        actions={(
          <>
            <SaveButton itemType="event" itemId={event.id} itemName={event.title} />
            {/* MEH-4316: no link out of a preview; a business not yet approved would share a 404. */}
            {!preview && (
              <ShareButton
                variant="overlay"
                subject="event"
                url={pageUrl}
                title={event.title}
                city={event.city}
                category={eventCategoryLabel(tEvents, event.category, "event", locale)}
              />
            )}
          </>
        )}
        testIdPrefix="event"
      />

      <div className={`max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] ${isOver ? "lg:grid-rows-[auto_auto_1fr]" : "lg:grid-rows-[auto_1fr]"} lg:gap-x-12 lg:items-start`}>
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
          <EntityHead
            joined
            testId="event"
            photo={event.image_url || event.owner_image_url}
            title={event.title}
            kind={event.category && event.category !== OTHER_CATEGORY ? {
              Icon: CatIcon,
              label: eventCategoryLabel(tEvents, event.category, "event", locale),
              href: EVENT_CATEGORIES.some((c) => c.key === event.category) ? `/events?category=${encodeURIComponent(event.category)}` : undefined,
              testId: "event-category",
            } : null}
            business={event.producer_name ? { name: event.producer_name, href: ownerPage(event) } : null}
            role={event.owner_kind === "organizer" ? "organizer" : null}
          />
        </div>

        {/* The same card on a phone, a sticky side card on a computer (Airbnb / Eventbrite). */}
        <EntityTicket testId="event-info" className="lg:row-span-2">
          {/* MEH-2548: an old link to a finished event says so first, and points at
              the owner's next one instead of a dead end. */}
          {isOver && <TicketNotices><OverNotice cancelled={isCancelled} event={event} nextEvent={nextEvent} /></TicketNotices>}
          <EventFacts event={event} when={when} isOver={isOver} fewLeft={fewLeft} />
          {isOver ? stub({}) : (
            <RegistrationCta
              frame={stub}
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
              date={{
                day,
                month,
                when: [formatEventDate(event.event_date, locale, DETAIL_DATE_OPTIONS), formatTimeRange(event.event_time)].filter(Boolean).join(", "),
              }}
            />
          )}
        </EntityTicket>

        <div className="lg:col-start-1 mt-8 lg:mt-8 space-y-8">
          {/* MEH-2989: «about» before the map, as on Luma / Eventbrite / Meetup. */}
          {event.description && (
            <div data-testid="event-description" className="max-w-read text-lg leading-relaxed whitespace-pre-line text-text/90" lang={hebrewLang(event.description)}>
              {event.description}
            </div>
          )}

          {/* MEH-1404: map + navigation buttons when the event has coordinates. */}
          {/* «ניווט» is in the card at the top of the page. */}
          {hasCoords && <MiniMap lat={event.lat} lng={event.lng} name={event.title} showNavigation={false} />}

          {/* MEH-2548: the owner's other upcoming events (Meetup «more events
              from this group»). Absent when there are none. */}
          {event.producer_name && (
            <MoreFromBusiness
              title={t("more_from", { name: event.producer_name })}
              items={moreList.map((ev) => toEventEntry({ ...ev, producer_name: null }, "events", t, today))}
              renderRow={(entry) => <EventEntryRow entry={entry} freeLabel={t("free")} />}
              headingId="event-more-heading"
              testId="event-more"
            />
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

/** The page of whoever holds the event; null for an organizer with no page. @param {any} event */
function ownerPage(event) {
  if (event.owner_kind !== "organizer") return `/producer/${event.producer_id}`;
  return event.owner_slug ? `/organizers/${event.owner_slug}` : null;
}

/** When, where and how many places.
 * @param {{ event: any, when: string | null, isOver: boolean, fewLeft: boolean }} props */
function EventFacts({ event, when, isOver, fewLeft }) {
  const t = useTranslations("events.detail");
  const tWorkshop = useTranslations("experiences.detail"); // the same «places left» line
  const cityLabel = useCityLabel();
  const locale = useLocale();
  // MEH-4467: «שוק האיכרים בחיפה» already says it; in English the city's name is the part she can read.
  const placeSaysCity = cityLabel(event.city) === event.city && endsInCity(event.location, event.city); // guard-ok: asks if the page shows the town as stored or translated
  const places = event.max_participants && (fewLeft
    ? tWorkshop("spots_left_few", { n: event.spots_left })
    : t("participants_limit", { n: event.max_participants }));
  return (
    <TicketFacts>
      <TicketFact icon={CalendarBlank} testId="event-date">
        {/* MEH-2837: the date and the time range each stay whole, so a wrap
            can only happen at «·». */}
        <span>
          <b className="whitespace-nowrap font-semibold">{formatEventDate(event.event_date, locale, TICKET_DATE_OPTIONS)}</b>
          {event.event_time && (
            // MEH-2469: «09:30–15:00» when there is an end time. The «·»
            // stays outside the LTR isolate so it keeps following the date.
            <>
              {" · "}
              <span dir="ltr" className="whitespace-nowrap">{formatTimeRange(event.event_time, event.end_time)}</span>
            </>
          )}
        </span>
        {when && !isOver && <TicketWhen testId="event-when">{t(`when_${when}`)}</TicketWhen>}
      </TicketFact>
      {(event.location || event.city) && (
        <TicketFact icon={MapPin} testId="event-place">
          <DotFacts as="div" facts={[event.location, !placeSaysCity && cityLabel(event.city)]} />
        </TicketFact>
      )}
      {places && (
        <TicketFact icon={Users} testId="event-places"><span className={fewLeft ? "font-semibold" : ""}>{places}</span></TicketFact>
      )}
    </TicketFacts>
  );
}

/** The event is over or was cancelled: say so, and point at the owner's next one.
 * @param {{ cancelled: boolean, event: any, nextEvent: any }} props */
function OverNotice({ cancelled, event, nextEvent }) {
  const t = useTranslations("events.detail");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const ownerName = event.producer_name;
  // One line of text, not a card: the next event's own card would push this
  // one's date off the screen.
  const way = nextEvent
    ? { href: `/events/${nextEvent.id}`, linkLabel: `${nextEvent.title} · ${formatEventDate(nextEvent.event_date, locale, TICKET_DATE_OPTIONS)}` }
    : { href: ownerPage(event), linkLabel: ownerName ? tCommon("owner_page", { name: ownerName }) : "" };
  return (
    <OffNotice data-testid={cancelled ? "event-cancelled-notice" : "event-past-notice"} {...way}>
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
