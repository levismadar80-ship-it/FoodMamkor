// @ts-check
"use client";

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
  CaretLeft,
  Check,
  Clock,
  CurrencyCircleDollar,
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
import DateTile from "@/components/DateTile";
import ShareButton from "@/components/ShareButton";
import SaveButton from "@/components/SaveButton";
import ReportButton from "@/components/ReportButton"; // MEH-4182
import EntityCover from "@/components/EntityCover";
import { CATEGORY_ICON } from "@/components/EventEntryRow";
import { FEW_SPOTS } from "@/lib/event-entry";
import { downloadIcs } from "@/lib/event-ics";
import { eventWhen, addressNavLinks } from "@/lib/event-when";
import { comingDate } from "@/lib/event-date-filter";
import useIsraelToday from "@/lib/use-israel-today";
import { AddressNavLinks } from "@/components/NavAppGlyphs";
import { SkeletonDetail } from "@/components/Skeleton";
import { splitBringList } from "@/lib/bring-list";
import { findExperienceCategory, OTHER_CATEGORY } from "@/lib/event-categories";
import RegistrationCta from "@/components/RegistrationCta";
import ItemPreviewBar from "@/components/ItemPreviewBar";
import { useItemPreview } from "@/lib/item-preview"; // MEH-4316
import { PreviewModeProvider } from "@/lib/preview-mode";
import SectionHeading from "@/components/ui/SectionHeading";
import Card from "@/components/ui/Card";
import Avatar from "@/components/ui/Avatar";
import PageTitle from "@/components/ui/PageTitle";

// MEH-1404: reuse the producer-detail static map + Waze/Gmaps block on
// experiences with coords. ssr:false — leaflet touches window at module eval.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";
import OffNotice from "@/components/ui/OffNotice";
import Pressable from "@/components/ui/Pressable";
import { useCityLabel } from "@/lib/place-names-context";
import { endsInCity } from "@/lib/address-line"; // MEH-4467
import { hebrewLang } from "@/lib/hebrew-lang";
import { isDefaultLocale } from "@/i18n/languages";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
import InlineMessage from "@/components/ui/InlineMessage";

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
export default function ExperienceDetailClient({ initialExperience = null } = {}) {
  const t = useTranslations("experiences.detail");
  const cityLabel = useCityLabel();
  const tPrice = useTranslations("product_price"); // MEH-4423
  const tUnit = useTranslations("price_unit");
  // MEH-2476: the place-type labels are the form's own («בבית פרטי» / «מקום ציבורי»).
  const tForm = useTranslations("experiences.new");
  // MEH-2549: the event page's shared strings (time chip, calendar).
  const tEv = useTranslations("events.detail");
  const tList = useTranslations("events.list");
  const tCat = useTranslations("experiences.categories");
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

  // MEH-1140: free semantics stay here; numeric formatting is lib/utils canon.
  // MEH-4423: «מחיר בפנייה» (the product wording) before the free rule.
  const priceDisplay = (p, onRequest) => {
    if (onRequest) return tPrice("varies");
    if (p == null || Number(p) === 0) return t("free");
    // «לאדם»: the number alone reads as the price of the whole booking.
    return `${formatPrice(p)} ${tUnit("person")}`;
  };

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
          <Link href="/experiences" className="text-primary hover:underline">
            {t("back_to_all")}
          </Link>
        </div>
      </FailedOrGone>
    );
  }

  const STATUS_BANNER = {
    pending: {
      className: "bg-warning-50 border-warning-300 text-warning-900",
      label: t("status_pending"),
    },
    changes_requested: {
      className: "bg-warning-50 border-warning-300 text-warning-900",
      label: t("status_changes_requested"),
    },
    rejected: {
      className: "bg-danger-50 border-danger-300 text-danger-900",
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
  const bringItems = splitBringList(ex.requirements);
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
  const day = formatEventDate(shownDate, locale, { day: "numeric" });
  // MEH-2989: the tile is 44px wide — an English month name needs the short form.
  const month = formatEventDate(shownDate, locale, { month: isDefaultLocale(locale) ? "long" : "short" });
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
  const infoRow = "flex items-center gap-3 px-4 py-3";
  const infoIcon = "shrink-0 w-9 h-9 rounded-md bg-surface-card text-accent grid place-items-center";
  const actionBtn =
    "flex-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-3 rounded-full border border-primary text-primary text-sm font-semibold hover:bg-green-50 transition focus-visible:ring-2 focus-visible:ring-primary";

  return (
    <PreviewModeProvider active={inert}>
    {preview && <ItemPreviewBar kind="experiences" />}
    <div className="pb-12" data-testid="experience-detail">
      {/* MEH-2992: one shared masthead (was a byte-identical copy per page).
          MEH-2989: no date tile on the cover — the date row carries it. */}
      <EntityCover
        imageUrl={ex.image_url || ex.owner_image_url /* MEH-3894, as events */}
        alt={ex.title}
        actions={<SaveButton itemType="experience" itemId={ex.id} itemName={ex.title} />}
        testIdPrefix="experience"
      />

      <div className="max-w-7xl mx-auto px-4 pt-5 lg:pt-8 lg:grid lg:grid-cols-[1fr_360px] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:items-start">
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
            <div className={`border rounded-md p-4 mb-4 ${banner.className}`}>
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

          {/* MEH-2989: «אחר» tells the visitor nothing — no chip for it. */}
          {cat && cat.key !== OTHER_CATEGORY && (
            // MEH-2675: the chip opens the experiences list filtered to its
            // type (?category= is the list's deep link, EventsClient.jsx).
            // Always the Hebrew wire key — an older row may store "food_tour".
            <Link
              href={`/experiences?category=${encodeURIComponent(cat.key)}`}
              data-testid="experience-category"
              className="tap-area inline-flex items-center gap-1 md:mt-2 bg-surface-card text-accent text-xs px-3 py-1 rounded-full mb-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <CatIcon size={12} weight="bold" aria-hidden="true" />
              {tCat(cat.labelKey)}
            </Link>
          )}

          <PageTitle kind="page" className="mb-3" lang={hebrewLang(ex.title)}>
            {ex.title}
          </PageTitle>

          {/* MEH-2549: the host right under the title, as on the event page. */}
          {hostName && (
            hostHref ? (
              <Link
                href={hostHref}
                data-testid="experience-byline"
                className="inline-flex items-center gap-2 min-h-touch text-base text-text hover:text-primary rounded transition focus-ring"
              >
                {/* MEH-3461: the shared Avatar (was a hand-drawn circle). */}
                <Avatar
                  name={hostName}
                  fallback=""
                  size={28}
                  tone="none"
                  aria-hidden="true"
                  className="bg-surface-card text-accent"
                  letterClassName="text-sm font-bold"
                />
                <span>{t("host_label")} {hostName}</span>
                <CaretLeft size={14} className="shrink-0 text-primary ltr:rotate-180" aria-hidden="true" />
              </Link>
            ) : (
              <p data-testid="experience-byline" className="text-base text-text">
                {t("host_label")} {hostName}
              </p>
            )
          )}
          {/* The page stays up after a cancel or the date, so it says which. */}
          {(isCancelled || ended) && (
            <OffNotice
              data-testid={isCancelled ? "experience-cancelled-notice" : "experience-past-notice"}
              href={hostHref}
              linkLabel={hostName ? tEv("owner_page", { name: hostName }) : ""}
            >
              {t(isCancelled ? "cancelled_notice" : "past_notice")}
            </OffNotice>
          )}
        </div>

        <aside className={`mt-6 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 ${SIDE_CARD_STICKY}`}>
          <div className="bg-surface border border-border rounded-lg overflow-hidden lg:shadow-lg" data-testid="experience-info">
            {/* MEH-2476: a recurring experience leads with its schedule, so the
                date below reads as a start, not as the only occasion. */}
            {ex.is_recurring && !interest && (
              <div className={infoRow}>
                <span className={infoIcon}><ArrowsClockwise size={18} aria-hidden="true" /></span>
                <p className="text-text font-semibold" data-testid="experience-recurring">
                  {ex.recurring_schedule?.trim()
                    ? t("recurring", { schedule: ex.recurring_schedule.trim() })
                    : t("recurring_bare")}
                </p>
              </div>
            )}
            {isCourse && (
              <div className={infoRow}>
                <span className={infoIcon}><GraduationCap size={18} aria-hidden="true" /></span>
                <p className="text-text font-semibold" data-testid="experience-course">
                  {tList("course_meetings", { count: meetings.length })}
                </p>
              </div>
            )}
            {interest ? (
              <div className={infoRow}>
                <span className={infoIcon}><CalendarBlank size={18} aria-hidden="true" /></span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-text" data-testid="experience-by-arrangement">{t("by_arrangement")}</p>
                  {usualDays && (
                    <p className="text-sm text-fg-muted" data-testid="experience-usual-days">
                      {t("usual_days", { schedule: usualDays })}
                    </p>
                  )}
                </div>
              </div>
            ) : (
            <div className={`${infoRow} ${ex.is_recurring || isCourse ? "border-t border-border" : ""}`}>
              {/* MEH-2989: the date tile is this row's icon (Luma) — the
                  date used to repeat on the cover and in a desktop header. */}
              <DateTile month={month} day={day} bandClass="bg-accent" testId="experience-date-tile" />
              <p className="flex-1 min-w-0 font-semibold text-text" data-testid="experience-date">
                {/* MEH-3057: the tile already says month + day — a one-off
                    row shows the weekday only; «starts from» keeps the full
                    date, which is its content. */}
                {/* MEH-3898: a course names its start; «החל מ-» reads as a series. */}
                {isCourse
                  ? t("course_starts", { date: longDate(ex.event_date, locale) })
                  : ex.is_recurring
                    ? t("starts_from", { date: longDate(shownDate, locale) })
                    : formatEventDate(ex.event_date, locale, { weekday: "long" })}
                {shownTime && ` · ${formatTime(shownTime)}`}
              </p>
              {when && when !== "past" && (
                <span data-testid="experience-when" className="shrink-0 text-xs font-bold px-2.5 py-1 rounded-full bg-surface-card text-accent">
                  {tEv(`when_${when}`)}
                </span>
              )}
            </div>
            )}
            <CourseMeetingsList meetings={meetings} />
            {duration && (
              <div className={`${infoRow} border-t border-border`}>
                <span className={infoIcon}><Clock size={18} aria-hidden="true" /></span>
                <p className="text-text" data-testid="experience-duration">{duration}</p>
              </div>
            )}
            {(ex.city || placeLabel) && (
              <div className="border-t border-border">
                <div className={infoRow}>
                  <span className={infoIcon}><MapPin size={18} aria-hidden="true" /></span>
                  <p className="text-text" data-testid="experience-place">
                    {[!placeSaysCity && cityLabel(ex.city), ex.address, placeLabel].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {nav && <AddressNavLinks links={nav} testId="experience-nav-links" />}
              </div>
            )}
            <div className={`${infoRow} border-t border-border`}>
              <span className={infoIcon}><CurrencyCircleDollar size={18} aria-hidden="true" /></span>
              <p className="font-semibold text-text" data-testid="experience-price">{priceDisplay(ex.price_per_person, ex.price_on_request)}</p>
            </div>
            {(ex.max_participants != null || showMin) && (
              <div className={`${infoRow} border-t border-border`}>
                <span className={infoIcon}><Users size={18} aria-hidden="true" /></span>
                <div>
                  {/* spots_left counts the host's own tally and the on-site
                      sign-ups (MEH-2763). The page names the spots only when few are left
                      (Airbnb / Eventbrite do the same) and otherwise the cap.
                      That it is full is said once, above the sign-up button. */}
                  {ex.max_participants != null && (
                    <p
                      className={`text-text ${fewLeft ? "font-semibold" : ""}`}
                      data-testid="experience-capacity"
                    >
                      {fewLeft
                        ? t("spots_left_few", { n: ex.spots_left })
                        : tEv("participants_limit", { n: ex.max_participants })}
                    </p>
                  )}
                  {/* Stage B: the host's minimum to run it, read against the
                      count she reports. Small-workshop sites (ClassBento and
                      the like) show the same pair of states. */}
                  {showMin && (
                    <p
                      className={`text-sm ${minReached ? "font-semibold text-primary" : "text-fg-muted"}`}
                      data-testid="experience-min"
                    >
                      {minReached ? t("min_reached") : t("min_to_open", { n: ex.min_participants })}
                    </p>
                  )}
                </div>
              </div>
            )}
            {(isApproved || showCta) && (
              <div className="border-t border-border p-4 space-y-3" data-chat-hide={showCta ? "" : undefined}>
                {/* MEH-4821: the mark moves the phone's chat button aside for
                    the sign-up. MEH-2768: the CTA follows the host's «איך נרשמים?» choice.
                    A full workshop keeps the WhatsApp waitlist, but only when
                    there is a mobile to reach. */}
                {showCta && (
                  <RegistrationCta
                    kind="experiences"
                    itemId={ex.id}
                    title={ex.title}
                    method={ex.registration_method}
                    phone={ex.host?.producer_phone}
                    producerId={hostBiz?.producer_id}
                    producerName={hostName}
                    url={ex.registration_url}
                    isFull={isFull}
                    sessions={ex.sessions ?? []}
                    maxParty={ex.max_participants}
                    pricePerPerson={ex.price_on_request ? null : ex.price_per_person}
                    waitlistHref={waitlistHref}
                    onWaitlistClick={() => trackChannelClick(hostBiz?.producer_id, "whatsapp")}
                    waitlistLabel={t("waitlist_cta")}
                    interest={interest}
                    paid={Boolean(ex.price_on_request || ex.price_per_person > 0)}
                    barNote={interest ? t("by_arrangement") : [
                      formatEventDate(shownDate, locale, BAR_DATE_OPTIONS),
                      shownTime ? formatTime(shownTime) : null,
                    ].filter(Boolean).join(" · ")}
                  />
                )}
                {/* MEH-2549: share + add-to-calendar, as on the event page.
                    Not before the approval: the link opens for nobody else. */}
                {isApproved && !preview && (
                <div className="flex flex-wrap gap-3" data-testid="experience-actions">
                  <ShareButton
                    variant="outline"
                    subject="experience"
                    url={pageUrl}
                    title={ex.title}
                    city={ex.city}
                    category={cat ? tCat(cat.labelKey) : undefined}
                  />
                  {canCalendar && (
                    <Pressable
                      type="button"
                      onClick={() => downloadIcs(icsEvent, { url: pageUrl, filename: `experience-${ex.id}.ics` })}
                      data-testid="experience-add-to-calendar"
                      className={actionBtn}
                    >
                      <CalendarPlus size={18} aria-hidden="true" />
                      {tEv("add_to_calendar")}
                    </Pressable>
                  )}
                </div>
                )}
              </div>
            )}
          </div>
        </aside>

        <div className="lg:col-start-1 mt-8 space-y-6">
          {/* «מה להביא» as a short checklist above the description, the way
              experience sites list it: the host's free text, one item per line
              (or per comma when she wrote one line). White like the
              description — the old green box read as a warning. */}
          {bringItems.length > 0 && (
            <Card padding="xl" data-testid="experience-bring">
              <SectionHeading size="content" className="mb-3">
                {t("requirements_title")}
              </SectionHeading>
              <ul className="space-y-2">
                {bringItems.map((item, i) => (
                  <li key={`${i}-${item}`} className="flex items-start gap-2 text-text/90">
                    <Check size={18} weight="bold" className="shrink-0 mt-0.5 text-primary" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {ex.description && (
            <div className="max-w-read text-lg leading-relaxed whitespace-pre-line text-text/90" lang={hebrewLang(ex.description)}>
              {ex.description}
            </div>
          )}

          {/* MEH-2989: «about» and «מה להביא» before the map (Luma / Eventbrite). */}
          {/* MEH-1404 / MEH-1417: the map only when the backend sends coords —
              it nulls them for a home experience, so no residential pin leaks. */}
          {hasCoords && <MiniMap lat={ex.lat} lng={ex.lng} name={ex.title} />}

          {/* MEH-2989: no host card and no «כל החוויות» link at the end — both
              repeated the byline under the title and the bottom tab. */}

          {/* MEH-4182: last, small and grey (Airbnb «Report this listing»). */}
          <div><ReportButton kind="experience" itemId={ex.id} /></div>
        </div>
      </div>
    </div>
    </PreviewModeProvider>
  );
}
