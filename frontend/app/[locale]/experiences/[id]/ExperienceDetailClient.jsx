// @ts-check
"use client";

import { surfaceLook } from "@/components/ui/surface-look";
import SeedMark from "@/components/brand/SeedMark";
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
// next-intl's Link keeps the /en prefix (next/link drops it).
import { Link } from "@/i18n/navigation";
import {
  ArrowsClockwise,
  GraduationCap,
  CalendarBlank,
  CalendarPlus,
  Clock,
  MapPin,
  Users,
} from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import CourseMeetingsList from "@/components/CourseMeetingsList";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { contactHref } from "@/lib/contact-method";
import { trackChannelClick } from "@/lib/contact-tracking";
import { formatDuration } from "@/lib/experience-format";
import api from "@/lib/api";
import { settleFailedLoad } from "@/lib/errors";
import { FailedOrGone } from "@/components/LoadFailedPage";
import Breadcrumb from "@/components/Breadcrumb";
import ShareButton from "@/components/ShareButton";
import SaveButton from "@/components/SaveButton";
import EntityCover from "@/components/EntityCover";
import { CATEGORY_ICON } from "@/components/EventEntryRow";
import { FEW_SPOTS } from "@/lib/event-entry";
import { downloadIcs } from "@/lib/event-ics";
import { coordsNavLinks } from "@/lib/nav-links";
import { eventWhen, addressNavLinks } from "@/lib/event-when";
import { comingDate } from "@/lib/event-date-filter";
import useIsraelToday from "@/lib/use-israel-today";
import { useAssistantSubject, workshopSubject } from "@/lib/assistant-subject"; // MEH-4821
import { SkeletonDetail } from "@/components/Skeleton";
import { findExperienceCategory, OTHER_CATEGORY } from "@/lib/event-categories";
import RegistrationCta from "@/components/RegistrationCta";
import { isDefaultLocale } from "@/i18n/languages";
import ItemPreviewBar from "@/components/ItemPreviewBar";
import { useItemPreview } from "@/lib/item-preview"; // MEH-4316
import { PreviewModeProvider } from "@/lib/preview-mode";
import EntityHead from "@/components/business/EntityHead";
import EntityTicket, { TicketAction, TicketFact, TicketFacts, TicketNotices, TicketStub, TicketWhen, TICKET_DATE_OPTIONS } from "@/components/business/EntityTicket";
import NavigateButton from "@/components/NavigateButton";

import ExperienceBody from "./ExperienceBody";
import OffNotice from "@/components/ui/OffNotice";
import { useCityLabel } from "@/lib/place-names-context";
import { endsInCity } from "@/lib/address-line"; // MEH-4467
import DotFacts from "@/components/ui/DotFacts";
import InlineMessage from "@/components/ui/InlineMessage";
import MarkedText from "@/components/ui/MarkedText";

// MEH-3043: short, for the sticky phone bar beside the sign-up button.
/** @type {Intl.DateTimeFormatOptions} */
const BAR_DATE_OPTIONS = { weekday: "short", day: "numeric", month: "numeric" };

function longDate(iso, locale) {
  if (!iso) return "";
  return formatEventDate(iso, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function formatTime(t) {
  if (!t) return "";
  return t.slice(0, 5);
}

/** "HH:MM" start + minutes → "HH:MM" end for the calendar entry; null when
 *  either is missing or the end would cross midnight (the .ics then carries
 *  the start alone rather than a wrong end). */
function endTimeFrom(start, minutes) {
  if (!start || !minutes) return null;
  const [h, m] = start.split(":").map(Number);
  const total = h * 60 + m + Number(minutes);
  if (!Number.isFinite(total) || total >= 24 * 60) return null;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Approved at once: it shows on the site only when its business does (MEH-4467). */
function JustApproved({ live }) {
  const t = useTranslations("experiences");
  return (
    <InlineMessage tone="success" variant="box" className="rounded-md px-4 py-3 mb-4">
      {live ? t("detail.just_published") : t("new.toast_waiting")}
    </InlineMessage>
  );
}

/**
 * MEH-4316: the API sends a host her own address and pin and hides both from
 * customers (GET /experiences/{id}); a preview has to hide them the same way.
 */
const asCustomersSee = (/** @type {any} */ ex) =>
  ex && { ...ex, address: null, ...(ex.location_type === "home" ? { lat: null, lng: null } : {}) };

/** MEH-4316: the owner's preview shows the sign-up before the approval too. */
const takesSignUps = (/** @type {any} */ ex, /** @type {boolean} */ isPast, /** @type {boolean} */ preview) =>
  (ex.status === "approved" || preview) && !isPast && ex.is_active !== false;

/**
 * MEH-3199: `initialExperience` is the page's own server fetch (page.js
 * getExperience), so the first HTML already carries the workshop. The client
 * still refetches with the viewer's token (owner / admin fields), and a failed
 * refetch keeps the server copy. State is seeded once; a later prop change
 * (same id) is not re-applied — the refetch brings the fresh copy. Without it
 * (the segment's not-found.js) the page loads client-side as before.
 * @param {{ initialExperience?: object | null }} props
 */
/** Nobody can come any more: cancelled, or its one date or last meeting is past.
 * @param {any} ex @param {any} today */
function isOver(ex, today) {
  if (!ex) return false;
  if (ex.is_active === false) return true;
  if (ex.is_recurring || ex.by_arrangement) return false; // guard-ok: the workshop's own field
  const last = ex.course_meetings?.at(-1)?.date ?? ex.event_date;
  return eventWhen(last, today) === "past";
}

/** A course under way takes no one new, though it is not over. */
const hasBegun = (/** @type {any} */ ex, /** @type {any} */ today) =>
  Boolean(ex?.course_meetings?.length) && eventWhen(ex.event_date, today) === "past";

export default function ExperienceDetailClient({ initialExperience = null } = {}) {
  const t = useTranslations("experiences.detail");
  const cityLabel = useCityLabel();
  const tPrice = useTranslations("product_price"); // MEH-4423
  const tUnit = useTranslations("price_unit");
  // MEH-2476: the place-type labels are the form's own («בבית פרטי» / «מקום ציבורי»).
  const tForm = useTranslations("experiences.new");
  // MEH-2549: the event page's shared strings (time chip, calendar).
  const tCommon = useTranslations("common");
  const tEv = useTranslations("events.detail");
  const tList = useTranslations("events.list");
  const tCat = useTranslations("experiences.categories");
  const tTicket = useTranslations("ticket");
  const locale = useLocale();
  const { id } = useParams();
  // MEH-3861: the Israel day «היום» / «מחר» is read against — the server's
  // while hydrating, the visitor's right after (lib/use-israel-today.js).
  const today = useIsraelToday();
  const search = useSearchParams();
  const justSubmitted = search.get("pending") === "1";

  const [loaded, setLoaded] = useState(initialExperience);
  const { preview, inert } = useItemPreview((user) => Boolean(user.id) && user.id === loaded?.host?.id);
  const ex = preview ? asCustomersSee(loaded) : loaded;
  const [loading, setLoading] = useState(!initialExperience);
  const [notFound, setNotFound] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id) return;
    api
      .get(`/experiences/${id}`)
      .then((r) => setLoaded(r.data))
      // MEH-3199: a failed refetch never blanks a page the server already drew,
      // unless the answer is that the workshop is no longer public.
      .catch((error) =>
        settleFailedLoad(error, {
          drawn: Boolean(initialExperience),
          onGone: () => setNotFound(true),
          onFailed: () => setFailed(true),
        }),
      )
      .finally(() => setLoading(false));
  }, [id, initialExperience, attempt]);

  const retry = () => {
    setFailed(false);
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  // MEH-1140: numeric formatting is lib/utils canon. MEH-4423: «מחיר בפנייה»
  // (the product wording) before the free rule.
  const ticketPrice = (/** @type {any} */ item) => {
    if (item.price_on_request) return { price: tPrice("varies"), priceIsText: true };
    if (item.price_per_person == null || Number(item.price_per_person) === 0) return { price: t("free"), priceIsText: true };
    // «לאדם»: the number alone reads as the price of the whole booking.
    return { price: formatPrice(item.price_per_person), note: tUnit("person") };
  };

  useAssistantSubject(preview || notFound ? null : workshopSubject(ex, { over: isOver(ex, today) || hasBegun(ex, today) }));

  if (loading) {
    return (
      <SkeletonDetail width="max-w-7xl" label={t("loading")} />
    );
  }

  if (notFound || !ex) {
    return (
      <FailedOrGone failed={failed} onRetry={retry} testid="experience-load-failed">
        <div className="max-w-3xl mx-auto px-4 py-16 text-center">
          <div className="mb-4 flex justify-center">
            <SeedMark size={76} />
          </div>
          <p className="text-fg-muted mb-6">{t("not_found")}</p>
          <Link href="/experiences" className="tap-area text-primary hover:underline">
            <MarkedText mark="back">{t("back_to_all")}</MarkedText>
          </Link>
        </div>
      </FailedOrGone>
    );
  }

  const STATUS_BANNER = {
    pending: {
      tone: "warning", className: "text-warning-900",
      label: t("status_pending"),
    },
    changes_requested: {
      tone: "warning", className: "text-warning-900",
      label: t("status_changes_requested"),
    },
    rejected: {
      tone: "danger", className: "text-danger-900",
      label: t("status_rejected"),
    },
  };

  const banner = STATUS_BANNER[ex.status];
  const isApproved = ex.status === "approved";
  const duration = formatDuration(ex.duration_minutes, t);
  const PLACE_KEY = { home: "location_home", public: "location_public" };
  const placeLabel = PLACE_KEY[ex.location_type] ? tForm(PLACE_KEY[ex.location_type]) : null;
  // MEH-2476: the host's approved business (null otherwise). The WhatsApp CTA
  // used to open wa.me with no recipient — it reached nobody.
  const hostBiz = ex.host?.producer_id ? ex.host : null;
  const hostHref = hostBiz
    ? hostBiz.producer_slug
      ? `/${hostBiz.producer_slug}`
      : `/producer/${hostBiz.producer_id}`
    : null;
  const hostName = hostBiz?.producer_name || ex.host?.name;
  const waitText = t("waitlist_message", { title: ex.title });
  // MEH-2991: the host's WhatsApp link comes from the one contact table
  // (lib/contact-method.js) — null for no number or a landline, which
  // WhatsApp cannot reach. MEH-2768: no recipient-less fallback.
  const waitlistHref = contactHref("whatsapp", { phone: ex.host?.producer_phone }, waitText);

  // MEH-2549: the event page's structure (MEH-2548) in the experience's
  // gold — cover + date tile, host byline, one details card with share +
  // calendar, then description / requirements / host card.
  const pageUrl = typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}`;
  // older rows store the English key («workshop») — resolve both
  // forms to the registry entry, so the chip and its icon read in Hebrew.
  const cat = findExperienceCategory(ex.category);
  const CatIcon = CATEGORY_ICON[cat?.key ?? ex.category] ?? CalendarBlank;
  const paid = Boolean(ex.price_on_request || ex.price_per_person > 0);
  // A recurring experience's date is its first occasion — no «מחר» chip, and
  // no single-date calendar entry that would read as the only one.
  const when = ex.is_recurring || ex.by_arrangement ? null : eventWhen(ex.event_date, today);
  // MEH-3898: a course meets several times on one sign-up; its date is the
  // first meeting, so the date row reads «starts from» and the meetings list
  // comes under it.
  const meetings = Array.isArray(ex.course_meetings) ? ex.course_meetings : [];
  // MEH-4020: «בתיאום מראש» — event_date is the API's placeholder, never
  // shown. With no upcoming date the sign-up is «אני רוצה להשתתף».
  const byArrangement = Boolean(ex.by_arrangement);
  const interest = byArrangement && !(ex.sessions ?? []).length;
  const usualDays = ex.recurring_schedule?.trim();
  // With a date open it reads like any recurring workshop, from that date —
  // never from the placeholder.
  const firstSession = byArrangement ? (ex.sessions ?? [])[0] : null;
  const next = comingDate(ex, today);
  const shownDate = firstSession?.date ?? next.event_date;
  const shownTime = firstSession ? firstSession.time : next.event_time;
  const isCourse = meetings.length > 0;
  const isPast = when === "past";
  // A course is over after its last meeting, not after the first.
  const lastMeeting = meetings[meetings.length - 1];
  const ended = isCourse ? eventWhen(lastMeeting.date, today) === "past" : isPast;
  const isCancelled = ex.is_active === false;
  const hasCoords = ex.lat != null && ex.lng != null;
  // Address-built Waze / Google only for a public venue: a home address is
  // gated (MEH-1417) and must not leak through a link either.
  // MEH-4467: «שוק האיכרים בחיפה» already says it; in English the city's name is the part she can read.
  const placeSaysCity = cityLabel(ex.city) === ex.city && endsInCity(ex.address, ex.city); // guard-ok: asks if the page shows the town as stored or translated
  const nav = !hasCoords && ex.location_type === "public" ? addressNavLinks(ex.address, ex.city) : null;
  // A full experience swaps the sign-up CTA for a WhatsApp waitlist message.
  const isFull = ex.max_participants != null && ex.spots_left === 0;
  // MEH-4467: only while someone can still sign up (the event page's rule).
  const fewLeft = !isPast && !isCancelled && !isFull && ex.max_participants != null && ex.spots_left != null && ex.spots_left <= FEW_SPOTS;
  // A host-cancelled experience drops from the feed but its link still opens;
  // it must not offer sign-up or a waitlist.
  const showCta = takesSignUps(ex, isPast, preview);
  // A minimum of 1 opens on any sign-up, so there is nothing to say (and
  // «ב-1 נרשמים» would read wrong).
  const showMin = ex.min_participants != null && ex.min_participants > 1 && !isPast;
  // MEH-2768: the host's own tally plus the on-site sign-ups.
  const signedUp = (ex.participants_count ?? 0) + (ex.registered_count ?? 0);
  // MEH-4799: with dates the minimum is per date, and this sum mixes them all:
  // it would say «reached» for a date nobody booked.
  const minReached = showMin && !(ex.sessions ?? []).length && signedUp >= ex.min_participants;
  const canCalendar = isApproved && !isCancelled && !ex.is_recurring && !byArrangement && !isCourse && !isPast;
  const icsEvent = {
    id: `experience-${ex.id}`,
    title: ex.title,
    event_date: ex.event_date,
    event_time: ex.event_time,
    end_time: endTimeFrom(ex.event_time, ex.duration_minutes),
    location: ex.location_type === "public" ? ex.address : null,
    city: ex.city,
    description: ex.description,
  };
  const over = isCancelled || ended;
  const cardNav = coordsNavLinks(ex.lat, ex.lng) ?? nav;
  const price = ticketPrice(ex);
  const capacity = capacityText({ ex, fewLeft, t, tEv });
  /** The card after the dashed line; the sign-up fills its slots (RegistrationCta). @param {any} slots */
  const stub = ({ question, ...slots }) => (
    <TicketStub
      {...price}
      priceTestId="experience-price"
      {...slots}
      actions={[
        !over && cardNav && <NavigateButton key="nav" look="action" links={cardNav} testId="experience-nav" />,
        canCalendar && !preview && (
          <TicketAction
            key="calendar"
            icon={CalendarPlus}
            label={tTicket("calendar")}
            aria-label={tEv("add_to_calendar")}
            onClick={() => downloadIcs(icsEvent, { url: pageUrl, filename: `experience-${ex.id}.ics` })}
            testId="experience-add-to-calendar"
          />
        ),
        question,
      ]}
    />
  );

  return (
    <PreviewModeProvider active={inert}>
    {preview && <ItemPreviewBar kind="experiences" />}
    <div className="pb-12" data-testid="experience-detail">
      {/* MEH-2992: one shared masthead (was a byte-identical copy per page).
          MEH-2989: no date tile on the cover — the date row carries it. */}
      <EntityCover
        imageUrl={ex.image_url || ex.owner_image_url /* MEH-3894, as events */}
        alt={ex.title}
        actions={(
          <>
            <SaveButton itemType="experience" itemId={ex.id} itemName={ex.title} />
            {/* Not before the approval: the link opens for nobody else. */}
            {isApproved && !preview && (
              <ShareButton
                variant="overlay"
                subject="experience"
                url={pageUrl}
                title={ex.title}
                city={ex.city}
                category={cat ? tCat(cat.labelKey) : undefined}
              />
            )}
          </>
        )}
        testIdPrefix="experience"
      />

      <div className={`max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] ${over ? "lg:grid-rows-[auto_auto_1fr]" : "lg:grid-rows-[auto_1fr]"} lg:gap-x-12 lg:items-start`}>
        <div className="lg:col-start-1">
          <Breadcrumb
            items={[
              { href: "/experiences", label: t("breadcrumb_experiences") },
              { label: ex.title },
            ]}
            className="mb-3"
          />

          {justSubmitted && ex.status === "pending" && (
            <InlineMessage tone="success" variant="box" className="rounded-md px-4 py-3 mb-4">
              {t("just_submitted")}
            </InlineMessage>
          )}
          {/* MEH-4150: the AI approved it, so it went up at once. */}
          {justSubmitted && ex.status === "approved" && (
            <JustApproved live={!!hostBiz} />
          )}

          {banner && !justSubmitted && (
            <div className={`p-4 mb-4 ${banner.className} ${surfaceLook(banner.tone, "row")}`}>
              <p className="font-medium">{banner.label}</p>
              {ex.status === "changes_requested" && ex.admin_feedback && (
                <p className="text-sm mt-2 whitespace-pre-wrap">
                  <span className="font-medium">{t("team_notes")}</span>{" "}
                  {ex.admin_feedback}
                </p>
              )}
              {ex.status === "rejected" && ex.rejection_reason && (
                <p className="text-sm mt-2 whitespace-pre-wrap">
                  <span className="font-medium">{t("reason")}</span> {ex.rejection_reason}
                </p>
              )}
            </div>
          )}

          <EntityHead
            joined
            testId="experience"
            photo={justSubmitted || banner ? null : ex.image_url || ex.owner_image_url}
            title={ex.title}
            kind={cat && cat.key !== OTHER_CATEGORY ? {
              Icon: CatIcon, label: tCat(cat.labelKey), href: `/experiences?category=${encodeURIComponent(cat.key)}`, testId: "experience-category",
            } : null}
            business={hostName ? { ...hostBiz, name: hostName, href: hostHref } : null}
          />
        </div>

        <EntityTicket testId="experience-info" className="lg:row-span-2">
          {/* The page stays up after a cancel or the date, so it says which. */}
          {over && (
            <TicketNotices>
              <OffNotice
                data-testid={isCancelled ? "experience-cancelled-notice" : "experience-past-notice"}
                href={hostHref}
                linkLabel={hostName ? tCommon("owner_page", { name: hostName }) : ""}
              >
                {t(isCancelled ? "cancelled_notice" : "past_notice")}
              </OffNotice>
            </TicketNotices>
          )}
          <TicketFacts>
            {/* MEH-2476: a recurring experience leads with its schedule, so the
                date below reads as a start, not as the only occasion. */}
            {ex.is_recurring && !interest && (
              <TicketFact icon={ArrowsClockwise} testId="experience-recurring">
                {usualDays ? t("recurring", { schedule: usualDays }) : t("recurring_bare")}
              </TicketFact>
            )}
            {isCourse && (
              <TicketFact icon={GraduationCap} testId="experience-course">{tList("course_meetings", { count: meetings.length })}</TicketFact>
            )}
            <WhenFact ex={ex} interest={interest} isCourse={isCourse} usualDays={usualDays} date={shownDate} time={shownTime} when={over ? null : when} />
            <CourseMeetingsList meetings={meetings} />
            {(ex.city || placeLabel) && (
              <TicketFact icon={MapPin}>
                <DotFacts as="div" data-testid="experience-place" facts={[!placeSaysCity && cityLabel(ex.city), ex.address, placeLabel]} />
              </TicketFact>
            )}
            {(duration || capacity) && (
              <TicketFact icon={duration ? Clock : Users}>
                {/* spots_left counts the host's own tally and the on-site sign-ups
                    (MEH-2763). The page names the spots only when few are left
                    (Airbnb / Eventbrite do the same) and otherwise the cap. */}
                <DotFacts as="div" facts={[
                  duration && <span key="duration" data-testid="experience-duration">{duration}</span>,
                  capacity && <span key="capacity" className={fewLeft ? "font-semibold" : ""} data-testid="experience-capacity">{capacity}</span>,
                ]} />
              </TicketFact>
            )}
            {/* Stage B: the host's minimum to run it, read against the count she
                reports. Small-workshop sites (ClassBento and the like) show both. */}
            {showMin && (
              <TicketFact icon={Users} testId="experience-min">
                <span className={minReached ? "font-semibold text-primary" : ""}>{minReached ? t("min_reached") : t("min_to_open", { n: ex.min_participants })}</span>
              </TicketFact>
            )}
          </TicketFacts>
          {/* MEH-2768: the button follows the host's «איך נרשמים?» choice. A full
              workshop keeps the WhatsApp waitlist, when there is a mobile to reach. */}
          {showCta ? (
            <RegistrationCta
              frame={stub}
              kind="experiences"
              itemId={ex.id}
              title={ex.title}
              method={ex.registration_method}
              phone={ex.host?.producer_phone}
              producerId={hostBiz?.producer_id}
              producerName={hostName}
              url={ex.registration_url}
              isFull={isFull}
              closed={Boolean(ex.signup_closed)}
              sessions={ex.sessions ?? []}
              maxParty={ex.max_participants}
              pricePerPerson={ex.price_on_request ? null : ex.price_per_person}
              waitlistHref={waitlistHref}
              onWaitlistClick={() => trackChannelClick(hostBiz?.producer_id, "whatsapp")}
              waitlistLabel={t("waitlist_cta")}
              interest={interest}
              paid={paid}
              date={interest || (ex.sessions ?? []).length > 1 ? null : {
                day: formatEventDate(shownDate, locale, { day: "numeric" }),
                month: formatEventDate(shownDate, locale, { month: isDefaultLocale(locale) ? "long" : "short" }),
                when: [formatEventDate(shownDate, locale, { weekday: "long" }), shownTime ? formatTime(shownTime) : null].filter(Boolean).join(", "),
              }}
              barNote={interest ? t("by_arrangement") : [
                formatEventDate(shownDate, locale, BAR_DATE_OPTIONS),
                shownTime ? formatTime(shownTime) : null,
              ].filter(Boolean).join(" · ")}
            />
          ) : stub({})}
        </EntityTicket>

        <ExperienceBody ex={ex} hostBiz={hostBiz} today={today} canSignUp={showCta} interest={interest} paid={paid} />
      </div>
    </div>
    </PreviewModeProvider>
  );
}

/** How many places there are, or how many are left when it is few.
 * @param {{ ex: any, fewLeft: boolean, t: any, tEv: any }} props */
function capacityText({ ex, fewLeft, t, tEv }) {
  if (ex.max_participants == null) return null;
  return fewLeft ? t("spots_left_few", { n: ex.spots_left }) : tEv("participants_limit", { n: ex.max_participants });
}

/** The date line: by arrangement, the start of a course or a series, or the one date.
 * @param {{ ex: any, interest: boolean, isCourse: boolean, usualDays?: string, date: string, time?: string | null, when: string | null }} props */
function WhenFact({ ex, interest, isCourse, usualDays, date, time, when }) {
  const t = useTranslations("experiences.detail");
  const tEv = useTranslations("events.detail");
  const locale = useLocale();
  if (interest) {
    return (
      <TicketFact icon={CalendarBlank}>
        <p className="font-semibold" data-testid="experience-by-arrangement">{t("by_arrangement")}</p>
        {usualDays && (
          <p className="text-sm text-fg-muted" data-testid="experience-usual-days">{t("usual_days", { schedule: usualDays })}</p>
        )}
      </TicketFact>
    );
  }
  // MEH-3898: a course names its start; «החל מ-» reads as a series.
  const day = isCourse
    ? t("course_starts", { date: longDate(ex.event_date, locale) })
    : ex.is_recurring
      ? t("starts_from", { date: longDate(date, locale) })
      : formatEventDate(ex.event_date, locale, TICKET_DATE_OPTIONS);
  return (
    <TicketFact icon={CalendarBlank}>
      <span data-testid="experience-date">
        <b className="font-semibold">{day}</b>
        {time && ` · ${formatTime(time)}`}
      </span>
      {when && when !== "past" && <TicketWhen testId="experience-when">{tEv(`when_${when}`)}</TicketWhen>}
    </TicketFact>
  );
}
