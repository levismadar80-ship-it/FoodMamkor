// @ts-check
"use client";

import { Link as LocaleLink } from "@/i18n/navigation";
import { useEffect, useState } from "react";
import { Eye, Sparkle, Warning, WhatsappLogo, X } from "@phosphor-icons/react";
// MEH-956: locale-aware Link for the load-error CTA — preserves the active
// locale on /contact (bare next/link drops it for `en` under as-needed).
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { israelToday } from "@/lib/israel-date";
import useIsraelToday from "@/lib/use-israel-today";
import { showToast } from "@/lib/toast";
import { warnClosedDayOrders } from "@/lib/closed-day-orders"; // MEH-3770
import { getUpcomingHoliday } from "@/lib/holidays";
import HolidayIcon from "@/components/HolidayIcon";
import ProfileCompletenessCard from "@/components/ProfileCompletenessCard";
import OwnerAttentionCard from "@/components/producer/OwnerAttentionCard";
import MonthValueLine from "@/components/producer/MonthValueLine";
import WhatsNewCard from "@/components/producer/WhatsNewCard";
import OrdersIntroCard from "@/components/producer/OrdersIntroCard";
import { loadSettings } from "@/lib/product-orders";
import WhatsNewRow from "@/components/producer/WhatsNewRow";
import CommunityRow from "@/components/producer/CommunityRow";
import HolidayHoursRow from "@/components/producer/HolidayHoursRow"; // MEH-4568
import OwnerWelcomeCard from "@/components/producer/OwnerWelcomeCard";
import SupportContactSheet from "@/components/SupportContactSheet";
import { useOwnerWelcome } from "@/hooks/useWhatsNew";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";
import { useFirstMoment } from "@/hooks/useFirstMoment";
import FirstMomentCard from "@/components/producer/FirstMomentCard";
import DraftSubmitBanner from "@/components/producer/DraftSubmitBanner";
import ChangesRequestedBanner from "./ChangesRequestedBanner";
import RejectedBanner from "./RejectedBanner";
import EmailBouncedBanner from "@/components/producer/EmailBouncedBanner"; // Refs MEH-4259
import { producerCompleteness } from "@/lib/producer-completeness";
import { hasWorkshops } from "@/lib/submission-gate"; // MEH-4503: one predicate with the submit gate
// MEH-1267: canonical public domain (MEH-1242 PR4) — mehamakor.online is the
// staging alias, never public-facing. SITE_URL is the mehamakor.co.il origin.
import { SITE_URL } from "@/lib/env";
import { shareOrCopy } from "@/lib/share-link";
import Button from "@/components/ui/Button";
import { SwitchTrack } from "@/components/ui/Switch";
import { copyOrThrow } from "@/lib/clipboard";
import { getWhatsAppChatHref } from "@/lib/utils";
import Input from "@/components/ui/Input";
import Checkbox from "@/components/ui/Checkbox"; // MEH-4571
import OpeningDateField from "@/components/dashboard/OpeningDateField"; // MEH-4571
import IconButton from "@/components/ui/IconButton";
import AvailabilityStillRight from "@/components/dashboard/AvailabilityStillRight"; // MEH-2697
import { useOwnerPageUpdated } from "@/lib/owner-page-updated"; // MEH-3902
import OwnerAssistantNudge from "@/components/owner-assistant/OwnerAssistantNudge";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";

/**
 * Module:   producer/dashboard/page (Overview / סקירה index)
 * Purpose:  The slim Overview index of the dashboard hub (MEH-964). Shows the
 *           at-a-glance surfaces: greeting, status banners, holiday hint,
 *           availability toggle, completeness card, and the
 *           top-line 4-KPI strip (OverviewStatsHero; the conversion line
 *           and weekly badge were removed in MEH-2430).
 * Touches:  GET /producers/me/dashboard, /producers/me/analytics,
 *           /producers/me; POST /producers/me/availability-state.
 * Does NOT: render the deep analytics (windowed cards + charts) — those live
 *           in the insights tab (dashboard/insights/page.js); nor the edit
 *           forms (dashboard/edit) or quick links (dashboard/tools).
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (tab nav + UX gate);
 *           insights/page.js (deep analytics); backend producer_me.py:489.
 * History:  MEH-57 (analytics); MEH-288 (completeness); MEH-291 (availability);
 *           MEH-964 1A (hub split); MEH-964 1B (KPI strip + insights split);
 *           MEH-964 1C (anonymous activity pulse, §5 final spec).
 */
// MEH-1261 F2: shared inline error card for an Overview section whose fetch
// failed — visible message + retry, never a frozen loading line or a silently
// missing card. Kept quiet (bordered card, no red wash) — a section-level
// hiccup, not a page-level failure.
function SectionFetchError({ message, retryLabel, onRetry, testid }) {
  return (
    <div
      role="alert"
      data-testid={testid}
      className="bg-surface border border-border rounded-lg p-4 mb-6 flex items-center justify-between gap-3"
    >
      <p className="text-sm text-fg-muted">{message}</p>
      <Pressable
        type="button"
        onClick={onRetry}
        className="text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current shrink-0"
      >
        {retryLabel}
      </Pressable>
    </div>
  );
}

// MEH-2759 (MEH-2757 chunk 2): the four availability radios (and their
// MEH-2199 arrow-key layer) became ONE «בהפסקה» switch. Owners set hours plus a
// pause, like Google / Etsy / Wolt / Uber Eats; «פתוח להזמנות» as a status
// clashed with the order-window line «פתוח להזמנות · עד …». Off = the server's
// accepting_orders, the only other value since MEH-2782.

export default function ProducerDashboardPage() {
  // MEH-3861: the vacation picker's first allowed day, the same in both renders.
  const today = useIsraelToday();
  const t = useTranslations("dashboard.producer");
  const locale = useLocale();
  const tSignup = useTranslations("auth.register.producer.success");
  const tHoliday = useTranslations("holidays");
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState(null);
  // MEH-956: track a failed dashboard fetch separately from the not-yet-loaded
  // `null` so a 404 (or any non-2xx) renders a graceful state instead of the
  // loading text forever.
  const [loadError, setLoadError] = useState(false);
  const [analytics, setAnalytics] = useState(null);
  const [profile, setProfile] = useState(null);
  // MEH-1261 F2: analytics/profile fetch failures used to collapse into their
  // `null` loading states — analytics froze on "טעינת סטטיסטיקות…" forever
  // and the completeness card silently unmounted. Each section now tracks its
  // own error + retry attempt-counter and fails independently of the others.
  const [analyticsError, setAnalyticsError] = useState(false);
  const [analyticsAttempt, setAnalyticsAttempt] = useState(0);
  const [profileError, setProfileError] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  // MEH-3817: whether each read has answered at least once (see firstPaintReady).
  // MEH-3817: latched once the page has painted, so a later dip in
  // firstPaintReady (a retried profile resets welcome.ready for a render)
  // never sends the page back to the loading line.
  const [paintedOnce, setPaintedOnce] = useState(false);
  const [analyticsAnswered, setAnalyticsAnswered] = useState(false);
  const [profileAnswered, setProfileAnswered] = useState(false);
  // MEH-3817: the order settings decide the top slot's card (OrdersIntroCard),
  // so they are read before the first paint too. undefined = not answered yet.
  const [ordersSettings, setOrdersSettings] = useState(
    /** @type {{ ok: boolean, value?: any } | undefined} */ (undefined),
  );
  const [vacationUntil, setVacationUntil] = useState("");
  // MEH-999: reveal the return-date field the moment vacation is *selected*
  // (before the POST), breaking the chicken-and-egg where the field only
  // rendered once the server already carried state === "on_vacation".
  const [vacationSelected, setVacationSelected] = useState(false);
  const [vacationDateError, setVacationDateError] = useState("");
  // MEH-4571: «עוד אין תאריך חזרה» — a pause with no return date, shown on
  // the page as «סגור זמנית».
  const [noReturnDate, setNoReturnDate] = useState(false);
  // MEH-1355: support-contact modal, opened from the rejected + inactive banners.
  const [supportOpen, setSupportOpen] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    // MEH-964 chunk 1A: the dashboard layout owns the redirect for
    // non-producers; guard here only so we never fetch without a producer.
    if (!user || user.role !== "producer") return;
    // MEH-956: clear a prior error before re-fetching so a re-run (e.g. the
    // `user` ref changing after a silent re-auth) starts clean — otherwise a
    // stale loadError would keep the error card up even after a successful
    // re-fetch populates `data` (the loadError branch precedes `!data`).
    setLoadError(false);
    api.get("/producers/me/dashboard").then((r) => {
      setData(r.data);
      setVacationUntil(r.data?.producer?.vacation_until || "");
      setNoReturnDate(
        r.data?.producer?.availability_state === "on_vacation" && !r.data?.producer?.vacation_until,
      );
    }).catch(() => setLoadError(true));
  }, [user, authLoading]);

  // MEH-1261 F2: analytics + profile fetch in their own effects so each can be
  // retried independently (attempt counter) and a failure in one never hides
  // the other's data. Same auth guards as the dashboard fetch above.
  useEffect(() => {
    if (authLoading || !user || user.role !== "producer") return;
    setAnalyticsError(false);
    api.get("/producers/me/analytics")
      .then((r) => setAnalytics(r.data))
      .catch(() => { setAnalytics(null); setAnalyticsError(true); })
      .finally(() => setAnalyticsAnswered(true));
  }, [user, authLoading, analyticsAttempt]);

  // MEH-3902: the assistant saved fields — read the business again.
  // MEH-3902: the assistant saved something (fields, products, photos, a
  // submit): re-read both copies of the business, like markSubmitted flips both.
  useOwnerPageUpdated(() => {
    setProfileAttempt((n) => n + 1);
    api.get("/producers/me/dashboard").then((r) => setData(r.data)).catch(() => {});
  });

  useEffect(() => {
    if (authLoading || !user || user.role !== "producer") return;
    setProfileError(false);
    api.get("/producers/me")
      .then((r) => setProfile(r.data))
      .catch(() => { setProfile(null); setProfileError(true); })
      .finally(() => setProfileAnswered(true));
  }, [user, authLoading, profileAttempt]);

  // Keyed on the id, not the user object: a fresh object per render would
  // re-read forever, each answer being a new object.
  const userId = user?.id;
  const isProducerUser = user?.role === "producer";
  useEffect(() => {
    if (authLoading || !userId || !isProducerUser) return undefined;
    let live = true;
    loadSettings()
      .then((value) => live && setOrdersSettings({ ok: true, value }))
      .catch(() => live && setOrdersSettings({ ok: false }));
    return () => {
      live = false;
    };
  }, [userId, isProducerUser, authLoading]);

  // MEH-291 Phase 3 — unified 4-value availability enum. Replaces the
  // old toggleAvailability + setAvailabilityStatus pair. Backend
  // dual-writes to the legacy is_available_today + availability_status
  // columns during the 7-day overlap; Phase 4 drops them.
  // MEH-2697: the «עדיין נכון» stamp, kept in step after either write.
  const markConfirmed = (iso) =>
    setData((prev) =>
      prev ? { ...prev, producer: { ...prev.producer, availability_confirmed_at: iso } } : prev,
    );

  const setAvailabilityState = async (state) => {
    // MEH-999: client guard — on_vacation must carry a return date. Block the
    // POST here and surface an inline message instead of a 422 round-trip
    // (mirrors availability_validation.resolve_vacation_until:85-86 intent).
    // MEH-4571: …unless she ticked «עוד אין תאריך חזרה» (= «סגור זמנית»).
    if (state === "on_vacation" && !vacationUntil && !noReturnDate) {
      setVacationDateError(t("availability.vacation_date_required"));
      return;
    }
    setVacationDateError("");
    // MEH-2229: remember what the server last confirmed BEFORE the optimistic
    // write, so a failed POST can be rolled back from memory. The rollback
    // must not depend on the network — the refetch below is a second request
    // that can fail for the same reason the first one did.
    const previousState = data?.producer?.availability_state;
    // Optimistic update so the radio lights up immediately on click.
    setData((prev) =>
      prev
        ? {
            ...prev,
            producer: { ...prev.producer, availability_state: state },
          }
        : prev,
    );
    try {
      const body = { state };
      if (state === "on_vacation" && vacationUntil) body.vacation_until = vacationUntil;
      await api.post("/producers/me/availability-state", body);
      // MEH-1445: confirm the successful write with a toast (mirrors the
      // error-path showToast.error below). Vacation carries the return date.
      if (state === "on_vacation") {
        showToast.success(
          vacationUntil
            ? t("availability.saved_vacation", { date: vacationUntil })
            : t("availability.saved_temporarily_closed"),
        );
        // MEH-3770: orders she already accepted on the days she is away.
        warnClosedDayOrders(
          // eslint-disable-next-line no-restricted-syntax -- MEH-3861: inside the save handler, after hydration; nothing is drawn from it
          { from: israelToday(), until: vacationUntil || null, openEnded: !vacationUntil },
          { t: (key, values) => t(`closed_day_orders.${key}`, values), locale },
        );
      } else {
        showToast.success(t("availability.saved"));
      }
      // MEH-999: the write is committed — drop the "selected-but-unconfirmed"
      // flag so the mini-form is now driven purely by the saved server state
      // (on failure we intentionally keep it set below, so the form stays open
      // for the producer to correct the date rather than vanishing).
      setVacationSelected(false);
      if (state !== "on_vacation") {
        setVacationUntil("");
        setNoReturnDate(false);
      }
      markConfirmed(new Date().toISOString()); // MEH-2697: saving the state confirms it
    } catch (err) {
      // MEH-989: surface the backend's Hebrew detail (e.g. missing vacation
      // date → 422, rate limit → 429); fall back to generic only when absent.
      // detailToMessage (MEH-957) normalises the FastAPI 422 array shape so a
      // validation error never renders as "[object Object]".
      // MEH-1092: native alert() → toast (matches recipes/page.js; anti-pattern
      // retired for admin in MEH-1023/1040).
      showToast.error(detailToMessage(err?.response?.data?.detail) || t("error_availability_update"));
      // MEH-2229: roll the optimistic value back to the last server-confirmed
      // state FIRST, from memory. Before this the only thing undoing the
      // optimistic write was the refetch below — and its `.catch(() => {})`
      // meant a refetch that failed (network, 401 mid-refresh, 500) left the
      // rejected state lit on screen next to an error toast saying it was
      // rejected. The screen must never keep a state the server refused.
      setData((prev) =>
        prev
          ? {
              ...prev,
              producer: { ...prev.producer, availability_state: previousState },
            }
          : prev,
      );
      // Then refetch so any OTHER server-side drift is picked up. A failed
      // refetch is no longer swallowed: the rollback above already made the
      // screen correct, so the only job left here is to say the re-sync did
      // not happen (MEH-325 silent-except class) — reuse the same toast, no
      // new copy (rule 22).
      api
        .get("/producers/me/dashboard")
        .then((r) => setData(r.data))
        .catch(() => {
          showToast.error(t("error_availability_update"));
        });
    }
  };

  // MEH-3200: a hook — above the early returns.
  const welcome = useOwnerWelcome(profile?.created_at);
  // Organizers get no moments; the counts are stored per business. Wait for
  // the profile (or its error) so an organizer is known before anything is stored.
  const momentsOff = !(profile || profileError) || (profile?.kind ?? user?.producer_kind) === "organizer";
  const firstMoment = useFirstMoment(momentsOff ? null : analytics, user?.producer_id ?? profile?.id);
  // Latch: if the top slot opened without analytics (fetch failed), a moment
  // found after a retry waits for the next visit instead of swapping cards.
  // State, not a ref: it is read while rendering (react-hooks/refs).
  const [slotOpenedWithAnalytics, setSlotOpenedWithAnalytics] = useState(
    /** @type {boolean | null} */ (null),
  );
  // MEH-3817: the page paints once, when its four reads have answered (data,
  // or an error). Painting on the first answer and growing as the others
  // landed pushed the cards down by up to 0.6 CLS on a slow phone: the profile
  // brings «לצפייה בעמוד», the banners and the checklist above the numbers,
  // the numbers replace a one-line loading text, and the order settings put
  // the orders intro card above «מה מחכה לך». The reads run in
  // parallel, so this waits for the slowest one, not for their sum. The
  // «answered» flags are never reset, so retrying a failed section never sends
  // the whole page back to the loading line.
  // The welcome decision (localStorage, read in an effect once the profile's
  // created_at is in) opens the top slot, so it gates the paint as well:
  // without it the welcome card landed 50 ms after the paint, above every card.
  const firstPaintReady = profileAnswered && analyticsAnswered && ordersSettings !== undefined && welcome.ready;
  if (data && firstPaintReady && !paintedOnce) setPaintedOnce(true);
  if (authLoading || !user || user.role !== "producer") return null;
  // MEH-956: graceful state on a failed dashboard fetch (404 / non-2xx).
  // Mirrors the status-banner cards in the main return. Must precede the
  // `!data` loading branch so an error never falls through to loading text.
  if (loadError) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16">
        <div
          data-testid="dashboard-load-error"
          className="bg-surface border border-border rounded-lg p-6 text-center"
          role="alert"
        >
          <p className="font-headline-md text-xl font-bold text-text mb-2">
            {t("load_error.title")}
          </p>
          <p className="text-fg-muted mb-4">
            {t("load_error.body")}
          </p>
          <LocaleLink
            href="/contact"
            data-testid="dashboard-load-error-cta"
            className="inline-block bg-primary text-white px-4 py-2 rounded-full text-sm font-medium hover:bg-primary-dark transition"
          >
            {t("load_error.cta")}
          </LocaleLink>
        </div>
      </div>
    );
  }
  // Loading text only while a request is genuinely in flight (MEH-3817: all
  // four, see firstPaintReady). min-h-svh keeps what follows the page (the
  // phone's «התנתקות» row) below the screen while loading, so the page's
  // arrival does not push it down in view.
  if (!data || !(firstPaintReady || paintedOnce)) {
    return (
      // MEH-4112: data-route-loader hides the «התנתקות» row and the footer while
      // this shows: min-h-svh kept them out of view at scroll 0 only, and a
      // reload restores the scroll before the overview arrives.
      <div className="max-w-5xl mx-auto px-4 py-16 min-h-svh text-center text-fg-muted" data-route-loader="">
        {t("loading_data")}
      </div>
    );
  }

  const { producer } = data;
  // MEH-2880: the slug comes from `profile` (GET /producers/me). The dashboard
  // payload (GET /producers/me/dashboard, producer_me.py) has no `slug`, so
  // reading `producer.slug` kept «לצפייה בעמוד שלך», «הלינק שלי» and the QR
  // card hidden for every owner. DO NOT read the slug from `data.producer`.
  const slug = profile?.slug || null;

  // MEH-964 chunk 1A — decoupled state signals the Overview is built around.
  // These two signals are independent on purpose:
  //   setup emphasis  ← completeness (owner-controllable fields)
  //   KPI-vs-empty    ← activity (>=1 profile view / whatsapp click ever)
  // plus `isApproved` for the share-gate + availability-disable. 1B (KPI strip)
  // and 1D (empty-states / share-gate / availability-disable) build on these;
  // 1A only computes them and surfaces them as data-* hooks for QA + E2E.
  const isComplete = profile
    ? producerCompleteness(profile).missing.length === 0
    : false;
  const hasActivity =
    (analytics?.profile_views?.total ?? 0) > 0 ||
    (analytics?.whatsapp_clicks?.total ?? 0) > 0;
  // MEH-2926: submit-for-review flips BOTH reads of the business. `data`
  // (/auth/me's producer) drives the banners; `profile` (/producers/me)
  // drives the completeness card. Flipping only `data` left the card on the
  // old state. Same two objects as before — no third copy.
  const markSubmitted = () => {
    setData((prev) =>
      prev ? { ...prev, producer: { ...prev.producer, status: "pending" } } : prev,
    );
    setProfile((prev) => (prev ? { ...prev, status: "pending" } : prev));
  };
  const isApproved = producer.status === "approved";

  // MEH-2759: the switch reads ON while vacation is saved OR selected-but-not-
  // yet-confirmed (MEH-999 reveal-then-confirm). MEH-1092 F4: pre-approval it
  // shows OFF — a locked control must not read as a live status.
  const savedAvailability = producer.availability_state || "accepting_orders";
  const pauseOn = vacationSelected || savedAvailability === "on_vacation";
  const togglePause = () => {
    if (!pauseOn) {
      // Reveal the date field first; the POST waits for «שמרו» so it always
      // carries a return date (MEH-999).
      setVacationSelected(true);
      setVacationDateError("");
    } else if (savedAvailability === "on_vacation") {
      setVacationSelected(false);
      setAvailabilityState("accepting_orders");
    } else {
      // Selected but never saved — nothing to undo on the server.
      setVacationSelected(false);
      setVacationDateError("");
    }
  };

  // MEH-1134: state-aware card order. While the business is pending OR the
  // completeness heuristic still reports missing fields, the completeness
  // card is the owner's only actionable surface — it mounts directly below
  // the status banners, ABOVE the (pre-approval disabled) availability card
  // (GBP Profile Strength pattern). Once approved AND complete, today's
  // order stands — availability first, the daily action of a live business.
  const completenessFirst = !isApproved || !isComplete;
  // MEH-2460: organizer (ADR-036) — no availability, no business checklist.
  // Review #3711 F9: fall back to /auth/me while /producers/me is loading (or
  // failed), so business-only cards never flash for an organizer.
  const isOrganizer = (profile?.kind ?? user?.producer_kind) === "organizer";
  // MEH-3200: the top slot opens once profile (created_at), the welcome
  // decision for it, and analytics (moment counts) are all settled.
  const slotOpen =
    !isOrganizer && Boolean(profile || profileError) && welcome.ready && Boolean(analytics || analyticsError);
  if (slotOpen && slotOpenedWithAnalytics === null) setSlotOpenedWithAnalytics(Boolean(analytics));
  // `??` covers the render that sets the latch, before the new state is read.
  // MEH-4467 (Sapir 9/12, «כרטיס אחד»): while the welcome card shows, the
  // setup checklist lives inside it — one card, not a welcome above a list.
  const welcomeShown = slotOpen && welcome.show;
  const welcomeHostsChecklist = welcomeShown && completenessFirst && Boolean(profile);
  // Changes requested: the changes banner speaks; the welcome claims no stage,
  // so it never says «בבדיקה אצלנו» beside «צריך לתקן».
  const welcomeStage = profile?.requested_changes
    ? null
    : ({ draft: "draft", pending: "pending", approved: "live" }[producer.status] ?? null);
  const slotMoment = (slotOpenedWithAnalytics ?? (slotOpen && Boolean(analytics))) ? firstMoment.moment : null;

  /** The setup checklist; `embedded` inside the welcome card (MEH-4467). */
  const checklist = (embedded) => (
    <ProfileCompletenessCard
      embedded={embedded}
      producer={profile}
      onPhoneVerified={() =>
        setProfile((prev) => (prev ? { ...prev, phone_verified: true } : prev))
      }
      footer={
        producer.status === "draft" ? (
          <DraftSubmitBanner
            variant="actions"
            producer={profile}
            onSubmitted={markSubmitted}
            onPhoneVerified={() =>
              setProfile((prev) => (prev ? { ...prev, phone_verified: true } : prev))
            }
          />
        ) : null
      }
    />
  );

  return (
    <div
      className="max-w-5xl mx-auto px-4 py-12"
      data-testid="producer-overview"
      data-state-complete={isComplete}
      data-state-active={hasActivity}
      data-state-approved={isApproved}
    >
      <h1 className="font-headline-lg text-4xl font-bold text-text mb-2">
        {t("greeting", { name: user.name })}
      </h1>
      <p className="text-fg-muted mb-3">
        {/* MEH-1347: the message uses a <business> RICH TAG, not a {business}
            ICU argument — passing a render function for an argument placeholder
            is silently dropped by next-intl/React, which left the subtitle
            dangling at "…העסק של". Generic fallback when the name is absent. */}
        {producer.name
          ? t.rich("welcome_subtitle", {
              business: (chunks) => <span className="font-semibold">{chunks}</span>,
              name: producer.name,
            })
          : t("welcome_subtitle_generic")}
      </p>

      {/* MEH-964 1D: one-tap view-public. LocaleLink keeps the active locale
          (MEH-956) on /[slug]; target=_blank so the owner previews the live
          page without losing the dashboard. */}
      {/* MEH-2880 review: approved only. A slug is kept after a business is
          set inactive / rejected / back to pending, and both public routes
          404 anything not approved — a live link here would open a 404. (The
          layout's «צפייה בדף» eye → /producer/{id} still works for the owner.) */}
      {/* MEH-3783: a business has the tab bar's «צפייה בעמוד» eye on every
          dashboard page (DashboardLayoutClient), so a second link here was
          the same action twice (Shopify keeps one eye in the nav). The eye
          is hidden for an organizer, so this stays her one way to her page. */}
      {slug && isApproved && isOrganizer && (
        <LocaleLink
          // MEH-2460: an organizer's public page is /organizers/{slug}
          // (MEH-2461); /{slug} is the business route and 404s it.
          href={`/organizers/${slug}`}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="view-public-link"
          className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline mb-8"
        >
          <Eye size={16} aria-hidden="true" />
          {/* MEH-2882 (8): one name for the public page everywhere — the tab
              bar's «צפייה בדף» (approved by Sapir 10/11). */}
          {t("nav.view_page")}
        </LocaleLink>
      )}

      {/* MEH-3194: what came through the site this month, one line under the
          greeting so it is seen before any card (and before any price).
          Not for an organizer: the copy counts «הזמנות». */}
      {isApproved && !isOrganizer && <MonthValueLine />}

      {/* MEH-3108: «מה ממתין לטיפול» — what is waiting for the owner, right
          under the greeting. Renders nothing when nothing is waiting. */}
      {/* MEH-3200: a new business's one-time welcome, else the newest unseen
          «מה חדש» release — never both. Not for an organizer (business copy). */}
      {/* Wait for /producers/me (created_at) and the analytics (the moment
          counts) so no card replaces another one already on screen. One card
          in the slot: welcome → first moment (part 2) → «חדש במהמקור». */}
      {/* MEH-3659: a business (not an organizer) in draft sees one card. Since
          MEH-4467 that card is the welcome, with the checklist inside, while
          the welcome shows; after it is closed, the checklist alone. */}
      {slotOpen && (welcome.show || producer.status !== "draft") &&
        (welcome.show ? (
          <OwnerWelcomeCard
            onClose={welcome.dismiss}
            onSupport={() => setSupportOpen(true)}
            stage={welcomeStage}
            pageHref={isApproved ? `/producer/${producer.id}` : null}
          >
            {welcomeHostsChecklist ? checklist(true) : null}
          </OwnerWelcomeCard>
        ) : slotMoment ? (
          <FirstMomentCard moment={slotMoment} onClose={firstMoment.dismiss} />
        ) : (
          // MEH-3216: on-site ordering, once, before «חדש במהמקור».
          <OrdersIntroCard fallback={<WhatsNewCard />} settings={ordersSettings} />
        ))}
      <OwnerAttentionCard attention={data?.attention} isOrganizer={isOrganizer} hasWorkshops={hasWorkshops(profile)} />
      <EmailBouncedBanner onSupport={() => setSupportOpen(true)} />

      {/* MEH-1025 Chunk B: admin completion-request banner. Renders only when
          requested_changes is set; the CTA routes to the edit tab. */}
      <ChangesRequestedBanner profile={profile} />

      {/* MEH-1025 Chunk B: suppress the generic "ממתין לאישור" notice when a
          request-changes is pending — the specific "נשאר להשלים" banner above
          IS the message, and "awaiting approval" would contradict it (the ball
          is in the owner's court). Both otherwise stack on a pending producer. */}
      {/* MEH-2100: a business in `draft` has NOT asked to be reviewed, so it
          gets the completion banner instead of "עמוד העסק בבדיקה". This is
          the REPLACEMENT the ticket asks for — the pending banner below is
          keyed on status === "pending" and therefore cannot co-render.
          On success the local status flips to "pending" with no reload, so
          the existing review banner takes over immediately. */}
      {/* MEH-2883: a business in draft gets ONE checklist — the completeness
          card below with these actions at its foot. The standalone banner
          stays only for an organizer, whose checklist it is (ADR-036). */}
      {producer.status === "draft" && isOrganizer && (
        <DraftSubmitBanner
          producer={profile}
          onSubmitted={markSubmitted}
          onPhoneVerified={() =>
            setProfile((prev) => (prev ? { ...prev, phone_verified: true } : prev))
          }
        />
      )}

      {/* Grill B8 (Sapir 14/11, «שניהם»): a live business whose WhatsApp
          number changed is unverified until she enters the new code. The edit
          page shows the same box under the field; this one is the reminder. */}
      {producer.status !== "draft" && profile?.phone && profile?.phone_verified === false && (
        // MEH-3659: the anchor the «לשפר את העמוד» WhatsApp row links to.
        <div id="phone-verify">
          <PhoneVerifyCard
            variant="reverify"
            phone={profile.phone}
            onVerified={() =>
              setProfile((prev) => (prev ? { ...prev, phone_verified: true } : prev))
            }
          />
        </div>
      )}

      {/* MEH-4467: the welcome card's «בבדיקה אצלנו» stage says the same. */}
      {producer.status === "pending" && !profile?.requested_changes && !(welcomeShown && welcomeStage === "pending") && (
        // data-testid added with the MEH-2100 E2E spec that reads it — the
        // draft→pending transition needs to assert WHICH banner won, and a
        // Hebrew-text locator is the anti-pattern docs/E2E-LOCATORS.md names.
        // Opportunistic conversion, per that file's migration policy.
        <div
          className="bg-warning-50 border border-warning-200 rounded-lg p-4 mb-6 text-sm"
          role="status"
          data-testid="status-pending-banner"
        >
          <p className="font-semibold text-warning-800 mb-1">{t("status.pending.title")}</p>
          {/* MEH-1347: informational only — the completeness card below owns
              the single "להשלמת העמוד" CTA (audit found two clashing CTAs
              with opposite arrows on one screen). */}
          <p className="text-warning-700">
            {t("status.pending.body")}
          </p>
          {/* MEH-3073: where she stands, not only that she waits. An ordered
              process, so an <ol>; the first step is the current one for the
              whole life of this banner (approval removes the banner). Strings
              are the three stage names of the signup flow — one home.
              role="list": Safari drops list semantics once list-style is none. */}
          <ol role="list" className="mt-3 flex flex-col gap-2 text-text" data-testid="status-pending-steps">
            {["next_step1", "next_step2", "next_step3"].map((key, i) => (
              <li
                key={key}
                data-testid="status-pending-step"
                aria-current={i === 0 ? "step" : undefined}
                className={`flex items-center gap-2 ${i === 0 ? "font-semibold" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-3 w-3 shrink-0 rounded-full border-2 border-current ${i === 0 ? "bg-current" : "bg-transparent"}`}
                />
                {tSignup(key)}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* MEH-2210 chunk B: the rejected banner is now the exit from `rejected`
          — reason-driven copy keyed on the admin's preset code (with a deep
          link to the card that fixes it), the free text as a quote, and the
          "שליחה לבדיקה חוזרת" CTA capped at 3. Replaces the MEH-1355 block
          whose three generic tips did not depend on the reason. Code + count
          come from /producers/me (ProducerOwnerOut) with /auth/me as the
          first-render fallback; the free text keeps coming from /auth/me
          (MEH-283). On success the local status flips to "pending" with no
          reload, so the pending banner takes over in the same session. */}
      {producer.status === "rejected" && (
        <RejectedBanner
          reason={user.producer_rejection_reason}
          code={profile?.rejection_reason_code ?? user.producer_rejection_reason_code ?? null}
          count={profile?.resubmission_count ?? user.producer_resubmission_count ?? 0}
          onSupport={() => setSupportOpen(true)}
          onResubmitted={(n) => {
            setData((prev) =>
              prev ? { ...prev, producer: { ...prev.producer, status: "pending" } } : prev,
            );
            setProfile((prev) =>
              prev ? { ...prev, status: "pending", resubmission_count: n } : prev,
            );
          }}
        />
      )}

      {/* MEH-1355: inactive banner migrated from the removed /settings business
          tab. Matches the literal "inactive" the admin toggle emits
          (admin.py:332) — the old settings tab checked a status the backend
          never emits, so its banner was dead code. */}
      {producer.status === "inactive" && (
        <div
          className="bg-warning-50 border border-warning-200 rounded-lg p-4 mb-6 text-sm space-y-3"
          role="alert"
          data-testid="status-inactive-banner"
        >
          <p className="font-semibold text-warning-800 flex items-center gap-2">
            <Warning size={18} weight="fill" aria-hidden="true" />
            {t("status.inactive.title")}
          </p>
          <p className="text-warning-700">{t("status.inactive.body")}</p>
          <Pressable
            type="button"
            onClick={() => setSupportOpen(true)}
            className="text-primary hover:underline font-medium"
            data-testid="status-inactive-support"
          >
            {t("status.inactive.support_cta")}
          </Pressable>
        </div>
      )}

      {/* MEH-1134: completeness-first while pending/incomplete — the single
          mount for that state (the mirror-gated mount below covers the
          approved+complete state, so the card renders exactly once). */}
      {/* MEH-2460: an organizer's checklist is the draft banner (photo,
          description, event, phone) — this card counts products / location. */}
      {/* MEH-3902: the assistant offers to help, above the checklist. */}
      {completenessFirst && profile && !isOrganizer && <OwnerAssistantNudge producer={profile} />}
      {completenessFirst && profile && !isOrganizer && !welcomeHostsChecklist && checklist(false)}
      {/* MEH-1261 F2: profile fetch failed → say so where the completeness
          card would render (completenessFirst is true when profile is null). */}
      {completenessFirst && !profile && profileError && (
        <SectionFetchError
          message={t("section_errors.profile")}
          retryLabel={t("section_errors.retry_cta")}
          onRetry={() => setProfileAttempt((n) => n + 1)}
          testid="dashboard-profile-error"
        />
      )}

      {/* MEH-3076 (Sapir 21/11, «מספרים למעלה»): the numbers come right after
          «מה ממתין לטיפול» and the status banners, before the holiday hint, the
          status switch (rescue bags and «הלינק שלי» left the home, MEH-3767) — an owner opens the
          dashboard to see what came in, and on a phone these sat a screen down. */}
      {/* MEH-964 1B: locked top-line 4-KPI strip (conversion line gone, MEH-2430).
          Deep analytics (windowed cards + charts) live in the insights tab
          (dashboard/insights); these KPIs render only here (FLAG-1 — never
          duplicated in insights/).
          MEH-964 1D: when there's no activity yet (data-state-active=false),
          a warm zero-state replaces the 2×2 wall-of-zeros so a brand-new owner
          sees an invitation, not four zeros. hasActivity per the 1A definition
          (views||whatsapp, rating excluded). */}
      {!analytics ? (
        analyticsError ? (
          // MEH-1261 F2: a failed analytics fetch used to leave the loading
          // line up forever — surface it + retry instead.
          <SectionFetchError
            message={t("section_errors.analytics")}
            retryLabel={t("section_errors.retry_cta")}
            onRetry={() => setAnalyticsAttempt((n) => n + 1)}
            testid="dashboard-analytics-error"
          />
        ) : (
          <p className="text-sm text-fg-muted mb-8">{t("loading_analytics")}</p>
        )
      ) : hasActivity ? (
        <OverviewStatsHero analytics={analytics} isOrganizer={isOrganizer} />
      ) : !isApproved ? null : (
        // MEH-3079: not while pending — its «שתפו» contradicted the
        // share-locked line of «הלינק שלי» (new-business walkthrough 18/11).
        // That card is on «שיתוף» since MEH-3767; the gate stays.
        // MEH-2884 (placement audit item 5): ONE empty state for the numbers
        // — the activity pulse's own empty card is gone — and it carries the
        // action its copy asks for («שתפו את העמוד שלכם»): a «שתפו» button,
        // only once there is a public page to share (approved + slug).
        // MEH-1345: this zero-state and ActivityPulse's rendered the SAME
        // title-less copy — two identical anonymous cards on a fresh
        // dashboard. Each now carries its own visible title + purpose-
        // specific copy.
        <div
          data-testid="overview-zero-state"
          className="bg-surface border border-border rounded-lg p-6 mb-8"
        >
          <p className="font-semibold text-text mb-1">{t("states.zero_activity_title")}</p>
          <div className="flex items-center gap-3">
            <Sparkle size={20} weight="fill" className="text-primary shrink-0" aria-hidden="true" />
            <p className="text-sm text-fg-muted">{t("states.zero_activity")}</p>
          </div>
          {/* Same gate as «הלינק שלי» on «שיתוף» (slug + complete + approved):
              with the profile incomplete that card shows «share locked», and a
              «שתפו» here would contradict it (MEH-2884 review, MEH-3767). */}
          {slug && isComplete && isApproved && !isOrganizer && <ZeroStateShareButton slug={slug} />}
        </div>
      )}

      {/* MEH-55: holiday hint — shown 28 days before (MEH-4283) and during a holiday.
          MEH-4467: one brand-gold look for every holiday (was a colour per holiday, Chanuka in off-brand blue).
          MEH-2460: its CTA is the catalog — not for an organizer. */}
      {!isOrganizer && (() => {
        // eslint-disable-next-line no-restricted-syntax -- MEH-3861: the server renders null here (it returns null until auth is read in the browser)
        const h = getUpcomingHoliday();
        if (!h) return null;
        return (
          <div
            className="rounded-lg p-4 mb-6 text-sm flex items-start gap-3 bg-gold-on-dark/20 border border-gold-on-dark"
          >
            {/* MEH-1687 D: Phosphor icon, not a colour emoji. */}
            <span className="text-xl shrink-0 flex" aria-hidden="true"><HolidayIcon name={h.icon} /></span>
            <div>
              <p className="font-semibold text-text">{tHoliday(`${h.key}.dashboard_hint`)}</p>
              {/* MEH-2429: this pointed at /producer/dashboard — the page it
                  sits on, so the CTA did nothing. The catalog is the products
                  card on the edit tab (KEY_TO_ANCHOR.products). */}
              <LocaleLink
                href="/producer/dashboard/edit#products"
                className="text-xs mt-1 inline-block hover:underline text-gold-deep"
              >
                {t("holiday_catalog_cta")}
              </LocaleLink>
            </div>
          </div>
        );
      })()}

      {/* MEH-4568: «{חג}: אתם פתוחים כרגיל?», right after the holiday hint. */}
      {!isOrganizer && <HolidayHoursRow />}

      {/* MEH-2882 PR 1 (placement audit 2026-11): the QR card and «ערכת
          שיתוף» are one-time / occasional jobs, so they live in «כלים» →
          «שיתוף» (share/page.js, MEH-3749), not on the daily home. «הלינק שלי»
          joined them there in MEH-3767. */}

      {/* MEH-291 Phase 3 — unified availability card. Replaces the old
          "זמין היום" hero + "סטטוס זמינות" pill row. 4-value durable
          enum. Backend dual-writes to legacy columns during the 7-day
          overlap (Phase 4 drops them). */}
      {/* MEH-2460: no availability states for an organizer — it takes no
          orders (ADR-036). */}
      {/* MEH-3079: approved only. A pending business saw a locked switch it
          could not use or understand (new-business walkthrough 18/11). */}
      {/* MEH-4569: id="availability" so «מצב חופשה» in the updates card
          (offer/PostsCard.jsx) can link here. */}
      {!isOrganizer && isApproved && (
      <div id="availability" className="bg-surface border border-border rounded-lg p-6 mb-8 scroll-mt-20">
        <p className="text-sm uppercase tracking-wider text-fg-muted mb-1">
          <span id="availability-heading">{t("availability.heading")}</span>
        </p>
        <p className="text-fg-muted text-sm mb-4">
          {t("availability.intro")}
        </p>
        {/* MEH-2759: the MEH-1773 «מה זה?» explainer that sat here named the
            removed states («עמוס השבוע … זמין היום»); with one switch left the
            intro line above already says it. Its order-window twin in
            edit/page.js stays. */}
        <Pressable
          type="button"
          role="switch"
          data-testid="availability-pause-switch"
          aria-checked={pauseOn}
          // MEH-3079: the card renders for an approved business only, so the
          // MEH-964 1D locked state (disabled + why-locked hint) is gone.
          onClick={togglePause}
          // MEH-2759: same switch as CoverageCtaToggle.jsx (house pattern).
          className="group inline-flex items-center gap-3 min-h-touch text-sm font-medium text-text focus-visible:outline-none"
        >
          <SwitchTrack on={pauseOn} />
          {t("availability.options.on_vacation")}
        </Pressable>
        {/* MEH-999: reachable as soon as vacation is selected — not gated on the
            server already being on_vacation — so the return date can be picked
            and submitted together (combined mini-form). */}
        {(vacationSelected || (producer.availability_state || "accepting_orders") === "on_vacation") && (
          <div className="mt-4">
            <div className="flex items-center gap-3 flex-wrap">
              <label htmlFor="vacation-until" className="text-sm text-fg-muted whitespace-nowrap">
                {t("availability.vacation_return_label")}
              </label>
              <Input inline size="sm"
                id="vacation-until"
                type="date"
                value={vacationUntil}
                // MEH-1983: Israel's today, not UTC's — the server validates
                // vacation_until against israel_today(), so the UTC date
                // offered a value the server would then reject.
                min={today}
                disabled={noReturnDate}
                onChange={(e) => { setVacationUntil(e.target.value); setVacationDateError(""); }}
                dir="ltr"
                aria-invalid={vacationDateError ? "true" : undefined}
                aria-describedby={vacationDateError ? "vacation-until-error" : undefined}
              />
              {vacationUntil && !noReturnDate && (
                <IconButton
                  onClick={() => { setVacationUntil(""); setVacationDateError(""); }}
                  className="text-fg-muted hover:text-danger-600 transition inline-flex"
                  label={t("availability.remove_vacation_date_aria")}
                >
                  <X size={14} weight="bold" aria-hidden="true" />
                </IconButton>
              )}
              <Button
                type="button"
                onClick={() => setAvailabilityState("on_vacation")}
                variant="primary" size="sm"
              >
                {t("availability.vacation_confirm")}
              </Button>
            </div>
            {/* MEH-4571: a pause with no return date = «סגור זמנית». */}
            <Checkbox
              className="mt-3 text-sm text-fg-muted"
              data-testid="availability-no-return-date"
              checked={noReturnDate}
              onChange={(e) => {
                setNoReturnDate(e.target.checked);
                if (e.target.checked) setVacationUntil("");
                setVacationDateError("");
              }}
            >
              {t("availability.no_return_date")}
            </Checkbox>
            {vacationDateError && (
              <p id="vacation-until-error" role="alert" className="mt-2 text-sm text-danger-600">
                {vacationDateError}
              </p>
            )}
          </div>
        )}
        {/* MEH-4571: «נפתח בקרוב» — one link until she needs it. */}
        <OpeningDateField
          openingDate={producer.opening_date}
          onSaved={(value) =>
            setData((prev) => (prev ? { ...prev, producer: { ...prev.producer, opening_date: value } } : prev))
          }
        />
        <AvailabilityStillRight
          confirmedAt={producer.availability_confirmed_at}
          state={producer.availability_state}
          vacationUntil={producer.vacation_until}
          onConfirmed={markConfirmed}
        />
      </div>
      )}

      {/* MEH-3767: the always-on rescue-bags card (MEH-2884) and «הלינק
          שלי» (MEH-53) left the home. Live bags are a row of «מה ממתין לטיפול»
          (OwnerAttentionCard), the tool itself stays in «כלים»; the link sits
          on «שיתוף» next to the QR card. */}

      {/* MEH-288: profile-completeness card — surfaces the existing
          producerCompleteness() heuristic to the owner (below the analytics
          stats since MEH-3076). Guarded on `profile` (the full /producers/me record carries
          the fields the heuristic reads). MEH-1134: this slot served the
          approved+complete state; MEH-1397 removes it — once the business is
          approved AND complete the collapsed "העמוד מלא ✓" card is noise with
          no action (reverses MEH-288's "never fully disappears", per Sapir
          21/07). The card now mounts ONLY in the completenessFirst slot above
          (pending OR incomplete), where the green collapse still gives value
          ("סיימת הכל, מחכים לאישור" while complete-but-pending). */}

      {/* MEH-2884 (audit item 5): the separate «פעילות אחרונה» card is gone —
          it showed the same 7-day views/WhatsApp numbers as the strip above,
          with its own empty state. Its one action (the WhatsApp nudge) now
          lives inside the strip (OverviewStatsHero). */}

      {/* MEH-964 1A: quick-links grid relocated to the tools tab
          (dashboard/tools); the bio / custom-questions / contact-channels
          edit forms relocated to the edit tab (dashboard/edit). 1B swapped the
          Overview analytics for the lean KPI strip and moved the deep charts
          to the insights tab. */}

      {/* MEH-3106: a permanent way to reach the team. Until now the support
          modal opened only from the rejected / inactive banners, so a live
          business that got stuck had no way in (Shopify «Help», Wolt support
          chat, Google «Support» are always one tap away). Last on the page, so
          on a phone it sits right above the layout's «יציאה מהחשבון». */}
      {/* Sapir 27/11 (placement א׳): the business community invite, above «מה חדש». */}
      {!isOrganizer && (profile || profileError) && <CommunityRow inviteUrl={data?.community_invite_url} />}
      {!isOrganizer && (profile || profileError) && <WhatsNewRow />}
      {/* MEH-3767: one quiet line, not a card — it is a way out, not a task. */}
      <div
        data-testid="dashboard-help-row"
        className="border-t border-border pt-2 mb-6 flex items-center justify-between gap-3"
      >
        <p className="text-sm text-fg-muted min-w-0">{t("help_row.title")}</p>
        <Pressable
          type="button"
          data-testid="dashboard-help-cta"
          onClick={() => setSupportOpen(true)}
          className="min-h-touch inline-flex items-center text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current shrink-0"
        >
          {t("help_row.cta")}
        </Pressable>
      </div>

      {/* MEH-1355: shared support modal for the rejected + inactive banners
          (and, MEH-3106, the help row above). */}
      {supportOpen && <SupportContactSheet onClose={() => setSupportOpen(false)} />}
    </div>
  );
}

// ============================================================
// MEH-964 1B: top-line KPI strip (conversion line removed, MEH-2430).
// RTL order (right->left): WhatsApp leads -> contact clicks -> views, one row
// under one "last 7 days" label; the all-time rating below them in its own
// tile (MEH-4451, Sapir 08/12 «תחליט»). Identical mobile + desktop.
// NO per-KPI deltas/arrows — the analytics payload has no per-metric
// prior-period counts (only views had a categorical trend), so the AC's
// "labeled deltas" is superseded by data reality and deferred to a backend
// follow-up. The DEEP analytics (windowed cards + charts) live in the
// insights tab (dashboard/insights); the top-line KPIs render ONLY here
// (FLAG-1 — never duplicated in insights/). The eligibility badge that lived
// here was removed in MEH-2430 (no such feature exists).
// ============================================================

// MEH-2884: the «שתפו» button of the numbers' empty state. Same share path as
// «הלינק שלי» (lib/share-link.js): share sheet, else copy.
function ZeroStateShareButton({ slug }) {
  const tShare = useTranslations("share");
  const tVanity = useTranslations("dashboard.producer.vanity_link");
  const tFollowers = useTranslations("sweep_tail.followers");
  const url = `${SITE_URL}/p/${slug}`;
  // A failed copy says so (no clipboard API, or a rejected write) — the tap
  // must never do nothing (MEH-2884 review).
  const copy = () => {
    copyOrThrow(url)
      .then(() => showToast.success(tVanity("copied")))
      .catch(() => showToast.error(tFollowers("share_error")));
  };
  return (
    <Pressable
      type="button"
      data-testid="overview-zero-share"
      onClick={() => shareOrCopy({ url, text: tVanity("wa_text_template", { url: "" }).trim(), copy })}
      className="mt-4 text-sm rounded-full px-4 py-1.5 bg-primary text-background hover:bg-primary-dark transition"
    >
      {tShare("trigger")}
    </Pressable>
  );
}

// MEH-964 1C → MEH-2884: the WhatsApp nudge that used to head the separate
// activity-pulse card, folded into the strip. Rulings kept (Sapir, 03/07):
// bound to whatsapp_clicks.last_7d (never .total — the "new" claim must be
// truthful), and the wa.me CTA shows only with it. The pulse's presence rows
// (a «צפייה בפרופיל» line, a «קליק על כפתור הוואטסאפ» line) are dropped:
// the strip's numbers already say it (FLAG-1).
function WeekWhatsappNudge({ count }) {
  const t = useTranslations("dashboard.producer.pulse");
  if (count <= 0) return null;
  return (
    <div data-testid="week-whatsapp-nudge" className="bg-surface border border-border rounded-lg p-4 space-y-3">
      <p className="font-semibold text-text">{t("hero", { count })}</p>
      <ExternalLink
        href={getWhatsAppChatHref()}
        newTab
        data-testid="week-whatsapp-cta"
        className="btn-whatsapp inline-flex items-center justify-center gap-2 min-h-touch px-6 rounded-full text-sm font-medium"
      >
        <WhatsappLogo size={18} weight="fill" aria-hidden="true" />
        {t("cta")}
      </ExternalLink>
    </div>
  );
}

function OverviewStatsHero({ analytics, isOrganizer = false }) {
  const t = useTranslations("dashboard.producer.analytics");
  const tWeek = useTranslations("dashboard.producer.week");
  const {
    profile_views,
    whatsapp_clicks,
    contact_clicks,
    average_rating,
    total_reviews,
  } = analytics;

  // DOM order == locked RTL order; the dir="rtl" page lays the 2-col grid out
  // right->left, so kpis[0] renders top-right and reading flows as locked.
  // MEH-4451: the 7-day window is said once, above the three counters it
  // applies to. The rating covers every review ever, so it sits outside that
  // label in its own tile — one heading over a mixed group read as «4.7 this
  // week» (dashboards label each card's range or separate the all-time one).
  const kpis = [
    { key: "whatsapp_leads", value: whatsapp_clicks?.last_7d ?? 0 },
    { key: "contact_clicks", value: contact_clicks?.last_7d ?? 0 },
    { key: "views", value: profile_views?.last_7d ?? 0 },
  ];

  return (
    <div className="space-y-4 mb-10">
      {/* KPI strip — identical mobile + desktop: three 7-day counters under
          one window label, then the all-time rating. No deltas/arrows (data
          reality; see header). */}
      <WeekWhatsappNudge count={whatsapp_clicks?.last_7d ?? 0} />
      <div data-testid="overview-kpi-strip" className="space-y-3">
        <p data-testid="overview-kpi-window" className="text-xs text-fg-muted">{t("kpi.window_7d")}</p>
        <div className="grid grid-cols-3 gap-2">
          {kpis.map((kpi) => (
            <div key={kpi.key} className="bg-surface border border-border rounded-lg p-3 text-center flex flex-col justify-between">
              <p className="text-xs text-fg-muted mb-1">{t(`kpi.${kpi.key}`)}</p>
              <p className="font-headline-lg text-3xl font-bold text-primary">{kpi.value}</p>
            </div>
          ))}
        </div>
        <div
          data-testid="overview-kpi-rating"
          className="bg-surface border border-border rounded-lg p-4 flex items-center justify-between gap-3"
        >
          <p className="text-xs text-fg-muted">{t("kpi.rating")}</p>
          <p className="flex items-baseline gap-2">
            <span className="font-headline-lg text-2xl font-bold text-primary">
              {average_rating ? average_rating.toFixed(1) : "—"}
            </span>
            <span className="text-xs text-fg-muted">{t("kpi.rating_sub", { count: total_reviews ?? 0 })}</span>
          </p>
        </div>
      </div>

      {/* MEH-2430: two blocks removed here, both approved by Sapir 27/10.
          - The conversion line ("{rate} לחיצות … לכל 100 מבקרות שונות ב-30
            הימים האחרונים") mixed a 30-day window into a strip of 7-day
            numbers and was hard to read on a phone.
          - The "בעלת עסק השבוע" eligibility badge promised a feature that
            does not exist (no such pick anywhere in the code or docs), and its
            title ("צרו קשר") contradicted its tooltip ("יופיע כאן הודעה"). */}
      {/* MEH-2882 (5): the week card leads to the full numbers. Copy approved
          word for word by Sapir 10/11 («לכל הנתונים ←»). Not for an organizer:
          she has no insights tab (DashboardLayoutClient, ADR-036). */}
      {!isOrganizer && (
        <LocaleLink
          href="/producer/dashboard/insights"
          data-testid="week-all-insights"
          className="inline-flex items-center min-h-touch text-sm font-medium text-primary hover:underline"
        >
          {tWeek("all_insights")}
        </LocaleLink>
      )}
    </div>
  );
}
