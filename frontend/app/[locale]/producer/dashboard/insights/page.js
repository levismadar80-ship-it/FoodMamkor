// @ts-check
"use client";

/**
 * Module:   producer/dashboard/insights/page
 * Purpose:  תובנות tab of the producer dashboard hub (MEH-964 Phase 1, chunk
 *           1B). Hosts the DEEP analytics relocated VERBATIM off the Overview:
 *           the windowed metric cards, follower/rating cards, and the two
 *           inline-SVG charts (views-over-30d + top cities).
 * Touches:  GET /producers/me/analytics (read).
 * Does NOT: render the top-line 4-KPI strip — those KPIs live ONLY on the
 *           Overview (page.js OverviewStatsHero); duplicating them here would
 *           recreate the MEH-961/963 stale-duplicate bug. Card/chart bodies
 *           are byte-identical to their prior definitions in
 *           producer/dashboard/page.js (relocate-don't-rewrite).
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (tab nav + UX gate);
 *           app/[locale]/producer/dashboard/page.js (Overview — KPI strip);
 *           backend/app/routers/producer_me.py:489 (analytics endpoint).
 * History:  MEH-964 (relocation, chunk 1B); MEH-1090 (chart Y-axis + tokens);
 *           MEH-1101 (pre-publish zero-state + small-n cities list +
 *           followers-zero CTA).
 *
 * Auth: producer-role guard via useAuth() — kept per-page until Phase 2.
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import { useRouter, Link as LocaleLink } from "@/i18n/navigation";
import { z } from "zod";
import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import CityName from "@/components/i18n/CityName";
import { Eye, MagnifyingGlass, ChatCircle, Phone, HeartStraight, Star } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { useAuth } from "@/lib/auth-context";
import InfoTooltip from "@/components/InfoTooltip";
import { SITE_URL } from "@/lib/env";
import { showToast } from "@/lib/toast";
import { shareOrCopy } from "@/lib/share-link";
import { copyOrThrow } from "@/lib/clipboard";
import TrafficSourcesCard from "@/components/producer/TrafficSourcesCard";
import AiAppearancesCard, { noAiAppearances } from "@/components/producer/AiAppearancesCard";
import SearchTermsCard, { noSearchTerms } from "@/components/producer/SearchTermsCard";
import InsightsNotYet from "@/components/producer/InsightsNotYet";
import SuggestionsCard from "@/components/producer/SuggestionsCard";
import AiGapsCard, { shownGapKeys } from "@/components/producer/AiGapsCard";
import AiVisibilityCard from "@/components/producer/AiVisibilityCard";
import PagePayoffsCard from "@/components/producer/PagePayoffsCard";
import BusyTimesCard from "@/components/producer/BusyTimesCard";
import ItemInterestCard from "@/components/producer/ItemInterestCard";
import GroupBuyJoinsLine from "@/components/producer/GroupBuyJoinsLine";
import WeeklySummaryToggle from "@/components/producer/WeeklySummaryToggle";
import PeriodChange from "@/components/producer/PeriodChange";
import DashboardPage from "@/components/ui/DashboardPage";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";
import { numberFormat } from "@/lib/intl-cache";
import { formatDate } from "@/lib/format-date";
import { SkeletonDashboardPage } from "@/components/Skeleton";
import { buttonLook } from "@/components/ui/button-look";
import { uiNames } from "@/components/ui/UiNames";

export default function ProducerDashboardInsightsPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const { user, loading: authLoading } = useAuth();
  const isProducer = !authLoading && user?.role === "producer";
  // MEH-1777: a rejected analytics fetch used to leave `analytics` null
  // forever, and the loading gate below can't tell "still in flight" from
  // "failed" apart — so it rendered the loading string permanently, with no
  // way out. A distinct error + a retry counter (the read is keyed on it, so
  // a retry starts without the old error; lib/use-keyed-read.js).
  const [analyticsAttempt, setAnalyticsAttempt] = useState(0);
  const analyticsRead = useKeyedRead(isProducer ? `${user.id}|${analyticsAttempt}` : null, () =>
    api.get("/producers/me/analytics").then((r) => r.data),
  );
  const analytics = analyticsRead.data;
  const analyticsError = Boolean(analyticsRead.error);
  // MEH-1101: the analytics payload has no approved/published flag — the
  // status signal comes from /producers/me (same source as the Overview's
  // isApproved, page.js). null = unknown → banner stays hidden (fail-quiet).
  // profileSettled gates render so the banner doesn't pop in after an
  // analytics-only first paint (layout shift on every pending producer).
  // A rejected /producers/me fetch is left as this fail-quiet null on
  // purpose (MEH-1777 audit): it only hides the pre-publish banner below,
  // never blocks the page, so it does not get the same error+retry treatment.
  // Read once per signed-in producer (an analytics retry does not re-read it).
  const profileRead = useKeyedRead(isProducer ? String(user.id) : null, () =>
    api.get("/producers/me").then((r) => r.data).catch(() => /* it only hides the pre-publish banner, never blocks the page (MEH-1777); lib/api.js reported a 5xx */ null),
  );
  const profile = profileRead.data;
  const profileSettled = !profileRead.loading;

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") router.push("/login");
  }, [user, authLoading, router]);

  if (authLoading || !user || user.role !== "producer") return null;

  // MEH-956 precedent (dashboard/page.js): the error branch precedes the
  // loading branch so a failure never falls through and reads as "loading".
  if (analyticsError) {
    return (
      <DashboardPage template="overview" title={t("nav.insights")}>
        <Card padding="xl"
          data-testid="insights-load-error"
          className="text-center"
          role="alert"
        >
          <p className="text-fg-muted mb-4">{t("section_errors.analytics")}</p>
          <Button variant="primary" size="sm"
            type="button"
            onClick={() => setAnalyticsAttempt((n) => n + 1)}
          >
            {t("section_errors.retry_cta")}
          </Button>
        </Card>
      </DashboardPage>
    );
  }

  if (!analytics || !profileSettled) {
    return (
      <SkeletonDashboardPage label={t("loading_analytics")} />
    );
  }

  const isApproved = profile?.status === "approved";

  return (
    <DashboardPage template="overview" title={t("nav.insights")}>
      {/* MEH-2429: every other dashboard page has an h1; this one had none, so
          a screen reader landed on a page with no heading. The visible text is
          the existing nav label — no new copy. */}
      {/* MEH-1101: pre-publish zero-state — all-zero KPIs read as failure
          without the context that data starts flowing after approval
          (Site Kit hasZeroData pattern). KPI cards still render below. */}
      {profile && !isApproved && (
        <Card
          className="mb-6 text-sm"
          role="status"
          data-testid="insights-zero-state"
        >
          <p className="font-semibold text-text mb-1">{t("insights_zero_state.title")}</p>
          <p className="text-fg-muted mb-3">{t("insights_zero_state.body")}</p>
          {/* LocaleLink (not bare next/link): keeps the /en prefix under
              as-needed locale routing (MEH-956 precedent). */}
          <LocaleLink
            href="/producer/dashboard/edit"
            className={buttonLook("primary", "sm")}
          >
            {t("insights_zero_state.cta")}
          </LocaleLink>
        </Card>
      )}
      <DeepAnalyticsSection analytics={analytics} profile={profile} />
      {/* MEH-3212: the weekly email's own on/off. Here because the email
          links to this page and its unsubscribe page sends the owner here.
          Approved only — the email never goes to a business that is not
          live. The card hides itself while the email is off site-wide. */}
      {isApproved && <WeeklySummaryToggle />}
    </DashboardPage>
  );
}

// ============================================================
// Deep analytics: windowed metric cards + follower/rating cards + charts.
// Relocated verbatim from the former AnalyticsSection (MEH-57 / MEH-288) on
// the Overview; the top-line KPI strip stays on the Overview (MEH-964 1B).
// ============================================================

// MEH-2570: one period for every card, chosen once above them — the
// Google Business Profile / Etsy / Shopify pattern. Before, each card carried
// three numbers («7 ימים / ב-30 הימים האחרונים / סה״כ») in compact notation
// (1.8K), which the owner had to decode card by card. 30 days is the default:
// it is the window the views chart and the Overview's conversion/rank use.
const PERIODS = ["last_7d", "last_30d", "total"];

function DeepAnalyticsSection({ analytics, profile }) {
  const t = useTranslations("dashboard.producer.analytics");
  const tShare = useTranslations("share");
  const tVanity = useTranslations("dashboard.producer.vanity_link");
  const tFollowers = useTranslations("sweep_tail.followers");
  // The public link exists only once the business is approved + has a slug
  // (a pending page 404s — MEH-1356). Same gate the zero-state used.
  const shareUrl =
    profile?.status === "approved" && profile?.slug ? `${SITE_URL}/p/${profile.slug}` : null;
  const copyShareUrl = () => {
    copyOrThrow(shareUrl)
      .then(() => showToast.success(tFollowers("share_toast")))
      .catch(() => showToast.error(tFollowers("share_error")));
  };
  const shareFollowersPage = () =>
    shareOrCopy({
      url: shareUrl,
      text: tVanity("wa_text_template", { url: "" }).trim(),
      copy: copyShareUrl,
    });
  const tp = useTranslations("dashboard.producer.insights_period");
  const locale = useLocale();
  const [period, setPeriod] = useState("last_30d");
  const {
    profile_views,
    search_appearances,
    whatsapp_clicks,
    contact_clicks,
    follower_count,
    new_followers_this_week,
    average_rating,
    total_reviews,
    views_by_day,
    top_cities,
    // MEH-1676: absent on a cached pre-MEH-1676 payload → empty state, not a crash.
    coverage_requests = [],
    // MEH-2674: same defence for a pre-MEH-2673 payload.
    pickup_hosts = [],
    // MEH-4609: absent on an older payload → the card stays hidden.
    traffic_sources,
    agent_appearances,
    search_terms,
    agent_gaps,
    page_payoffs,
    busy_times,
    // AI-visibility test: null for every business not in the test → hidden.
    ai_visibility,
    item_interest,
    // Absent on an older payload → the line stays hidden.
    group_buy_joins_30d,
    // MEH-4036: absent on a pre-MEH-4036 payload → no comparison line.
    previous_windows: previous = {},
    // MEH-4467: null for a business with nothing before the clean start, and 30 days after it → no line.
    counted_since,
  } = analytics;
  /** @type {("agent_appearances" | "search_terms" | "coverage_requests")[]} */
  const notYet = [];
  if (noAiAppearances(agent_appearances)) notYet.push("agent_appearances");
  if (noSearchTerms(search_terms)) notYet.push("search_terms");
  // MEH-1676: only while the button is on; with it off nothing can arrive there.
  if (!coverage_requests?.length && profile?.coverage_cta_enabled === true) notYet.push("coverage_requests");

  return (
    <div className="space-y-8 mb-8">
      {/* Row 1: the period switcher, then one number per windowed card. */}
      <div className="space-y-4">
      <div
        role="group"
        aria-label={tp("label")}
        data-testid="insights-period"
        className="inline-flex flex-wrap gap-1 rounded-full bg-background-alt p-1"
      >
        {PERIODS.map((p) => (
          <Pressable
            key={p}
            type="button"
            aria-pressed={period === p}
            data-testid={`insights-period-${p}`}
            onClick={() => setPeriod(p)}
            className={`min-h-touch px-4 rounded-full text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              period === p ? "bg-primary text-white" : "text-text hover:bg-green-50"
            }`}
          >
            {tp(p)}
          </Pressable>
        ))}
      </div>
      {counted_since && (
        <p className="text-sm text-fg-muted" data-testid="insights-counted-since">
          {tp("counted_since", { date: formatDate(counted_since, locale, "numeric") })}
        </p>
      )}
      {/* MEH-4467: the four numbers sit in ONE card, hairline-divided
          (gap-px over the border colour), not four separate boxes. */}
      <div className={METRIC_GROUP + " grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.5rem,34%)),1fr))] lg:grid-cols-4"} data-testid="insights-metrics">
        <WindowedMetricCard
          label={t("windowed.profile_views")}
          corner={METRIC_CORNERS[0]}
          icon={Eye}
          windows={profile_views}
          previous={previous["profile_views"]}
          period={period}
          tooltip={t("windowed.profile_views_tooltip")}
        />
        <WindowedMetricCard
          label={t("windowed.search_appearances")}
          corner={METRIC_CORNERS[1]}
          icon={MagnifyingGlass}
          windows={search_appearances}
          previous={previous["search_appearances"]}
          period={period}
          tooltip={t("windowed.search_appearances_tooltip")}
        />
        {/* MEH-1557: the two click tiles carry the scope risk — contact_clicks
            excludes WhatsApp (ContactClick.method = phone|instagram|website|
            email), and a click is not a sent message. Same tooltip slot the
            profile/search tiles already use; no new component. */}
        <WindowedMetricCard
          label={t("windowed.whatsapp_clicks")}
          corner={METRIC_CORNERS[2]}
          icon={ChatCircle}
          windows={whatsapp_clicks}
          previous={previous["whatsapp_clicks"]}
          period={period}
          tooltip={t("windowed.whatsapp_clicks_tooltip")}
        />
        <WindowedMetricCard
          label={t("windowed.contact_clicks")}
          corner={METRIC_CORNERS[3]}
          icon={Phone}
          windows={contact_clicks}
          previous={previous["contact_clicks"]}
          period={period}
          tooltip={t("windowed.contact_clicks_tooltip")}
        />
      </div>
      <GroupBuyJoinsLine joins={group_buy_joins_30d} />
      </div>

      {/* MEH-4614: next steps worked out from the numbers above; hidden when none applies. */}
      <SuggestionsCard analytics={analytics} onShare={shareUrl ? shareFollowersPage : null} />

      {/* MEH-4609: where the visits came from, for the same period (30 days
          under «הכל»: raw views are kept 90 days). Under the numbers, above
          the audience cards. Holds the shared-links count ShareVisitsLine
          used to show alone. */}
      <TrafficSourcesCard sources={traffic_sources} period={period} />
      <AiAppearancesCard appearances={agent_appearances} period={period} />
      <AiGapsCard gaps={agent_gaps} opened={agent_appearances?.last_30d?.opened ?? 0} />
      <AiVisibilityCard
        visibility={ai_visibility}
        gapsCardShown={shownGapKeys(agent_gaps).length > 0}
      />
      <PagePayoffsCard payoffs={page_payoffs} />
      <SearchTermsCard terms={search_terms} />
      <BusyTimesCard busy={busy_times} />
      <ItemInterestCard interest={item_interest} />

      {/* Row 2: static cards (followers, reviews) */}
      <div className={METRIC_GROUP + " grid-cols-2"} data-testid="insights-audience">
        <SimpleCard
          label={t("simple_cards.followers_label")}
          corner="rounded-s-lg"
          icon={HeartStraight}
          value={follower_count}
          // «+0 השבוע» says nothing (MEH-4467): the line shows only when someone joined.
          sub={new_followers_this_week > 0 ? signedSub(t("simple_cards.followers_sub_template", { count: new_followers_this_week })) : null}
          // MEH-1101: 0 followers rendered "0 · 0+ השבוע" — a double-zero that
          // reads as failure. Replace with a share invitation; the share text
          // links to the public page when one exists (approved + slug).
          empty={
            follower_count === 0 ? (
              <p className="text-sm text-fg-muted" data-testid="followers-zero-cta">
                {t("simple_cards.followers_zero_prefix")}
                {/* MEH-2884 (audit item 9): «שתפו את העמוד» SHARES the page
                    (share sheet, else copy) — it used to navigate to it. */}
                {shareUrl ? (
                  <Pressable
                    type="button"
                    onClick={shareFollowersPage}
                    data-testid="followers-share"
                    className="tap-area text-primary underline underline-offset-2"
                  >
                    {t("simple_cards.followers_zero_share")}
                  </Pressable>
                ) : (
                  t("simple_cards.followers_zero_share")
                )}
              </p>
            ) : null
          }
          // MEH-2884 (audit item 6): /followers is gone; this card carries
          // the count AND the share action.
          action={
            follower_count > 0 && shareUrl ? (
              <Pressable
                type="button"
                onClick={shareFollowersPage}
                data-testid="followers-share"
                className="mt-3 tap-area text-sm text-primary underline underline-offset-2"
              >
                {tShare("trigger")}
              </Pressable>
            ) : null
          }
        />
        <SimpleCard
          label={t("simple_cards.rating_label")}
          corner="rounded-e-lg"
          icon={Star}
          value={average_rating ? average_rating.toFixed(1) : "—"}
          sub={t("simple_cards.rating_sub_template", { count: total_reviews })}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        <Card padding="lg">
          <Heading level={2} size={3} className="mb-3">
            {t("views_chart_title")}
            <InfoTooltip content={t("views_chart_tooltip")} />
          </Heading>
          <ViewsLineChart data={views_by_day} />
        </Card>
        <Card padding="lg">
          <Heading level={2} size={3} className="mb-3">
            {t("top_cities_title")}
            {/* MEH-4459 (Sapir 08/12): the city is the signed-in viewer's
                account city (producer_me_analytics.py top_cities), so the
                numbers are lower than the views; say so where it is read. */}
            <InfoTooltip
              label={t("top_cities_tooltip_title")}
              content={
                <>
                  <span className="block font-bold">{t("top_cities_tooltip_title")}</span>
                  <span className="block">{t("top_cities_tooltip")}</span>
                </>
              }
            />
          </Heading>
          <TopCitiesBarChart data={top_cities} />
        </Card>
      </div>

      {/* MEH-1676: where demand the business does NOT cover comes from. The
          data has been captured since MEH-1677 (city on a coverage-request
          click); this is the first screen that reads it. */}
      <CoverageRequestsCard data={coverage_requests} />
      {/* MEH-2674: the people behind that demand who offered to host a
          pickup point — only those who clicked the confirmation mail. */}
      <PickupHostsCard data={pickup_hosts} />
      <InsightsNotYet keys={notYet} />
    </div>
  );
}

/**
 * MEH-2674 — «מוכנים לארח נקודת מסירה»: confirmed hosts for THIS business,
 * newest confirmation first (server order, capped at 50). Count states per
 * the 5-state rule: 0 → the card is not rendered at all (no approved empty
 * copy, and an empty "hosts" card under an empty "demand" card is two
 * apologies in a row); 1 and many → one row per host, email as a mailto:
 * link + her city. No open/closed state. Rows are validated before they are
 * trusted (rule 19); a payload of another shape renders as 0.
 */
const PickupHostRow = z.object({ email: z.string(), city: z.string() });

function PickupHostsCard({ data }) {
  const t = useTranslations("dashboard.producer.analytics.pickup_hosts");
  const rows = (Array.isArray(data) ? data : [])
    .map((row) => PickupHostRow.safeParse(row))
    .filter((p) => p.success)
    .map((p) => p.data);
  if (rows.length === 0) return null;
  return (
    <Card padding="lg"
      data-testid="pickup-hosts-card"
    >
      <Heading level={2} size={3} className="mb-1">{t("title")}</Heading>
      <p className="text-xs text-fg-muted mb-3">{t("sub")}</p>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li
            key={`${row.email}|${row.city}`}
            className="text-sm text-text flex flex-wrap items-baseline gap-x-2"
            data-testid="pickup-host-row"
          >
            <ExternalLink
              href={`mailto:${row.email}`}
              dir="ltr"
              className="text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current [overflow-wrap:anywhere]"
            >
              {row.email}
            </ExternalLink>
            <span className="text-fg-muted">·</span>
            <span><CityName city={row.city} /></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * MEH-1676 — "ביקוש מאזורים חדשים": one row per city whose visitors tapped
 * «לשאול בוואטסאפ» in the last 30 days, most requested first (server
 * order). Three count states per the 5-state rule: 0 → no card, a line in
 * InsightsNotYet (MEH-4467); 1 and many → rows. No open/closed state. The scope line follows the
 * Google Business Profile pattern: name the action counted, say what the
 * number does not capture.
 */
function CoverageRequestsCard({ data }) {
  const t = useTranslations("dashboard.producer.analytics.coverage_requests");
  const cityLabel = useCityLabel();
  const rows = Array.isArray(data) ? data : [];
  if (rows.length === 0) return null;
  return (
    <Card padding="lg"
      data-testid="coverage-requests-card"
    >
      <Heading level={2} size={3} className="mb-3">{t("title")}</Heading>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.city} className="text-sm text-text" data-testid="coverage-request-row">
            {row.count === 1 ? t("row_one", { city: cityLabel(row.city) }) : t("row_many", { count: row.count, city: cityLabel(row.city) })}
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-muted mt-3">{uiNames(t("scope"))}</p>
    </Card>
  );
}

// Outer corners per cell: 2×2 on a phone, one row from lg. The grid itself drops
// to one column when a cell is narrower than 8.5rem (text at 200%, MEH-4467).
const METRIC_CORNERS = [
  "rounded-ss-lg lg:rounded-es-lg",
  "rounded-se-lg lg:rounded-se-none",
  "rounded-es-lg lg:rounded-es-none",
  "rounded-ee-lg lg:rounded-se-lg",
];

// One card holding several numbers: the 1px gap shows the border colour
// between the cells, so they read as one block with hairline dividers.
// No overflow-hidden: InfoTooltip's bubble is absolute inside the cell and
// would be clipped. Each cell rounds its own outer corners instead.
const METRIC_GROUP = "grid gap-px rounded-lg border border-border bg-border";
// Rows shared across the grid (label, number, change, link): a label that takes
// two lines beside a one-line one no longer pushes its number down alone.
const METRIC_CELL = "bg-surface p-4 md:p-5 grid grid-rows-subgrid row-span-4 gap-y-0 justify-items-start";

function WindowedMetricCard({ label, icon: Icon, windows, previous, tooltip, period, corner }) {
  const locale = useLocale();
  return (
    <div className={`${METRIC_CELL} ${corner}`} data-testid="windowed-card">
      <p className="flex items-start gap-1.5 text-sm text-fg-muted mb-2">
        <Icon size={18} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          {tooltip ? label.slice(0, label.lastIndexOf(" ") + 1) : label}
          {/* The ⓘ stays on the line of the last word, never alone on the next one. */}
          {tooltip && (
            <span className="whitespace-nowrap">
              {label.slice(label.lastIndexOf(" ") + 1)}
              <InfoTooltip content={tooltip} />
            </span>
          )}
        </span>
      </p>
      {/* MEH-2570: one full number for the chosen period. Full, not compact
          (1,834, not 1.8K): with one value per card there is room at every
          breakpoint, which is what MEH-1433's compact notation was working
          around when three values shared the row. */}
      <p className="font-headline-lg text-3xl font-bold text-primary tabular-nums" data-testid="windowed-value">
        {numberFormat(locale).format(windows?.[period] ?? 0)}
      </p>
      <PeriodChange current={windows?.[period]} previous={previous} period={period} />
    </div>
  );
}

/**
 * «+0 השבוע»: in an RTL line a leading «+» has no number before it to bind to,
 * so it drew on the wrong side («0+ השבוע»). The signed number is an LTR
 * isolate; the words around it stay RTL (design sweep 21/12, finding 22).
 * @param {string} text
 */
function signedSub(text) {
  const m = /^[+−-][\d,.]+/.exec(text);
  if (!m) return text;
  return (
    <>
      <bdi dir="ltr">{m[0]}</bdi>
      {text.slice(m[0].length)}
    </>
  );
}

/**
 * @param {{ label: string, icon: import("react").ElementType, value: import("react").ReactNode, sub: import("react").ReactNode, empty?: import("react").ReactNode, corner: string, action?: import("react").ReactNode }} props
 */
function SimpleCard({ label, icon: Icon, value, sub, empty, corner, action = null }) {
  return (
    <div className={`${METRIC_CELL} ${corner}`}>
      <p className="flex items-start gap-1.5 text-sm text-fg-muted mb-2">
        <Icon size={18} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <span>{label}</span>
      </p>
      {empty ? (
        // MEH-1101: zero-state replacement — CTA line instead of value + sub.
        empty
      ) : (
        <>
          <p className="font-headline-lg text-3xl font-bold text-primary">{value}</p>
          <p className="text-xs text-fg-muted mt-1">{sub}</p>
        </>
      )}
      {action}
    </div>
  );
}

/**
 * Inline SVG line chart — 30 days of views.
 * Follows the same pattern as admin/page.js's monthly_producers chart
 * (no chart library, per the codebase precedent).
 */
function ViewsLineChart({ data }) {
  const t = useTranslations("dashboard.producer.analytics");
  if (!data || data.length === 0) {
    return <p className="text-sm text-fg-muted">{t("views_chart_empty")}</p>;
  }
  const W = 320;
  const H = 120;
  const padTop = 14; // clearance so the top Y-value label isn't clipped
  const padLeft = 24; // room for the y-axis value labels
  const padRight = 8;
  const baseY = H - padTop; // count === 0 sits on the baseline
  const plotH = baseY - padTop; // pixels available for the max value
  const plotLeft = padLeft;
  const plotRight = W - padRight;
  const maxV = Math.max(1, ...data.map((d) => d.count));
  const stepX = data.length > 1 ? (plotRight - plotLeft) / (data.length - 1) : 0;
  const yFor = (count) => baseY - (count / maxV) * plotH;
  const points = data
    .map((d, i) => `${(plotLeft + i * stepX).toFixed(1)},${yFor(d.count).toFixed(1)}`)
    .join(" ");

  // MEH-1090: 3 readable Y ticks (0 / mid / max), de-duped for tiny ranges,
  // so a peak reads as "= 12" instead of an unlabelled height.
  const yTicks = [...new Set([0, Math.round(maxV / 2), maxV])];
  // Show labels for start / mid / end only to avoid x-axis clutter.
  const labelIndexes = [0, Math.floor(data.length / 2), data.length - 1];
  const lastIndex = data.length - 1;
  // MEH-2314: the edge labels anchor inward — a "middle" anchor at
  // x = W - padRight pushed half the last label out of the viewBox.
  const anchorFor = (i) => (i === 0 ? "start" : i === lastIndex ? "end" : "middle");
  // MEH-2314: YYYY-MM-DD → DD.MM by string slicing, so no timezone can
  // shift the day (no Date parsing).
  const shortDate = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

  return (
    // MEH-2314: direction="ltr" — the page is dir="rtl", which SVG text
    // inherits and which swaps what text-anchor start/end mean. The
    // coordinates here are LTR (oldest left), so the text must be too;
    // measured in a browser, RTL put both edge labels outside the box
    // and the y-ticks inside the plot.
    <svg
      viewBox={`0 0 ${W} ${H + 20}`}
      direction="ltr"
      className="w-full h-40"
      role="img"
      aria-label={t("views_chart_aria")}
    >
      {/* Y-axis gridlines + value ticks — token colors via currentColor. */}
      {yTicks.map((v) => {
        const y = yFor(v);
        return (
          <g key={`y-${v}`}>
            <line
              x1={plotLeft}
              y1={y}
              x2={plotRight}
              y2={y}
              className="text-fg-muted"
              stroke="currentColor"
              strokeWidth="1"
              opacity="0.25"
            />
            <text
              x={plotLeft - 4}
              y={y + 3}
              fontSize="12"
              textAnchor="end"
              className="text-fg-muted"
              fill="currentColor"
            >
              {v}
            </text>
          </g>
        );
      })}
      <polyline
        fill="none"
        className="text-primary"
        stroke="currentColor"
        strokeWidth="2"
        points={points}
      />
      {data.map((d, i) => {
        const x = plotLeft + i * stepX;
        const y = yFor(d.count);
        return (
          <g key={d.date}>
            <circle
              cx={x}
              cy={y}
              r={d.count > 0 ? 2.5 : 1.5}
              className="text-primary"
              fill="currentColor"
            />
            {labelIndexes.includes(i) && (
              <text
                x={x}
                y={H + 14}
                fontSize="12"
                textAnchor={anchorFor(i)}
                className="text-fg-muted"
                fill="currentColor"
              >
                {shortDate(d.date)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Inline SVG horizontal bar chart — top 5 cities.
 * Falls back to a text note when there are no city-tagged views yet
 * (which is the case until logged-in users with a `city` set visit).
 */
function TopCitiesBarChart({ data }) {
  const t = useTranslations("dashboard.producer.analytics");
  if (!data || data.length === 0) {
    return (
      <p className="text-sm text-fg-muted">
        {t("top_cities_empty")}
      </p>
    );
  }
  // MEH-1101: with fewer than 3 cities, maxV normalization renders the top
  // city as a full-width bar — "100% of nothing". A plain text list carries
  // the same information without the misleading proportion.
  if (data.length < 3) {
    return (
      <ul className="space-y-2" data-testid="top-cities-list">
        {data.map((row) => (
          <li key={row.city} className="flex items-center justify-between text-sm">
            <span className="text-text"><CityName city={row.city} /></span>
            <span className="text-fg-muted">{row.count}</span>
          </li>
        ))}
      </ul>
    );
  }
  const maxV = Math.max(1, ...data.map((d) => d.count));
  return (
    <ul className="space-y-2">
      {data.map((row) => {
        const pct = (row.count / maxV) * 100;
        return (
          <li key={row.city} className="text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="text-text"><CityName city={row.city} /></span>
              <span className="text-fg-muted">{row.count}</span>
            </div>
            <div data-testid="city-bar" className="h-2 bg-green-50 rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full"
                style={{ width: `${pct}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
