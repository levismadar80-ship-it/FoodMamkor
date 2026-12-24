// @ts-check
"use client";

/**
 * Module:   producer/dashboard/share/page
 * Purpose:  «שיתוף» — the printable QR card and «ערכת שיתוף» on a page of
 *           their own, one tap from «כלים» (MEH-3749, Sapir's pick 23/11).
 *           Until then they filled most of the tools tab: 5,174px at 390.
 * Touches:  GET /producers/me (slug, images, categories, completeness for the
 *           QR card and the kit); GET /producers/me/dashboard (status).
 * Does NOT: build any card — it places them in three tabs and gates them
 *           (MEH-4467: «קישור ו־QR» · «פוסטים מוכנים» · «ביקורות»).
 * Related:  app/[locale]/producer/dashboard/tools/page.js (the «שיתוף» tile);
 *           qr-card/page.js (its back link returns here).
 * History:  MEH-2882 PR 1 (the section on the tools tab); MEH-3749 (moved here);
 *           MEH-3767 («הלינק שלי» moved here from the dashboard home, first);
 *           MEH-4467 (three tabs: one 4,483px column at 390 before).
 *
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import Button from "@/components/ui/Button";
import BusinessQrCard from "@/components/producer/BusinessQrCard";
import ShareKitSection from "@/components/producer/ShareKitSection";
import LinkEverywhere from "@/components/producer/LinkEverywhere";
import ReviewCardCanvas from "@/components/ReviewCardCanvas";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import HandoverWeekShareCard from "@/components/producer/HandoverWeekShareCard";
import VanityLinkCard from "@/components/producer/VanityLinkCard";
import { LockSimple } from "@phosphor-icons/react";
import { producerCompleteness } from "@/lib/producer-completeness";
import DashboardPage from "@/components/ui/DashboardPage";
import { SkeletonRows } from "@/components/Skeleton";

/**
 * Profile + status for the page; `error` is a failed load, kept apart from
 * "loading". A signed-out or non-producer visitor goes to /login.
 * @param {{ user: any, authLoading: boolean }} auth
 */
function useShareData({ user, authLoading }) {
  const router = useRouter();
  const [state, setState] = useState({ profile: null, status: null, error: false });
  const [attempt, setAttempt] = useState(0);
  // The router is read through a ref: its identity is not a reason to refetch.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      routerRef.current.push("/login");
      return;
    }
    Promise.all([api.get("/producers/me"), api.get("/producers/me/dashboard")])
      .then(([me, dash]) => setState({ profile: me.data, status: dash.data?.producer?.status ?? null, error: false }))
      .catch(() => setState({ profile: null, status: null, error: true }));
  }, [user, authLoading, attempt]);
  const retry = () => {
    setState((prev) => ({ ...prev, error: false }));
    setAttempt((count) => count + 1);
  };
  return { ...state, retry };
}

/**
 * «הלינק שלי» (MEH-3767, from the home): the link once the page is complete,
 * else why it is locked — sharing an incomplete page sends people to a thin
 * listing (MEH-964 1D share-gate). The page is already approved here.
 * @param {{ profile: any }} props
 */
function MyLink({ profile }) {
  const t = useTranslations("dashboard.producer");
  if (!profile.slug) return null;
  if (producerCompleteness(profile).missing.length === 0)
    return <VanityLinkCard slug={profile.slug} takesOrders={Boolean(profile.takes_site_orders)} />;
  return (
    <div data-testid="share-locked-hint" className="bg-surface border border-border rounded-lg p-5 flex items-center gap-3">
      <LockSimple size={18} className="text-fg-muted shrink-0" aria-hidden="true" />
      <p className="text-sm text-fg-muted">{t("states.share_locked")}</p>
    </div>
  );
}

const TABS = /** @type {const} */ (["link", "posts", "reviews"]);
const PREFIX = "share-tabs";

/**
 * One tab's panel. Every panel stays mounted and the others are `hidden`, as
 * on the orders page: a canvas that already drew is not drawn again.
 * @param {{ value: string, current: string, children: import("react").ReactNode }} props
 */
function SharePanel({ value, current, children }) {
  return (
    <div
      role="tabpanel"
      id={pillPanelId(PREFIX, value)}
      aria-labelledby={pillTabId(PREFIX, value)}
      data-testid={`share-panel-${value}`}
      hidden={value !== current}
      className="space-y-6"
    >
      {children}
    </div>
  );
}

/**
 * The tab a link asked for (`?tab=posts`), else the first. A guide or a
 * message can open «ביקורות» directly, and a reload keeps the tab she was on,
 * because a pick replaces the URL's ?tab (the orders page's pattern; it adds
 * no history entry, so Back still leaves the page).
 * Reads the URL, so call it on the client only.
 */
function askedTab() {
  const asked = new URLSearchParams(window.location.search).get("tab");
  return asked && /** @type {readonly string[]} */ (TABS).includes(asked) ? asked : "link";
}

/**
 * @param {boolean} ready the panels exist
 * @returns {[string, (next: string) => void]}
 */
function useShareTab(ready) {
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  // Chosen once, when the data arrives (set during render, so no frame shows
  // the wrong tab).
  if (ready && picked === null) setPicked(askedTab());
  const select = (/** @type {string} */ next) => {
    setPicked(next);
    const qp = new URLSearchParams(window.location.search);
    qp.set("tab", next);
    window.history.replaceState(null, "", `${window.location.pathname}?${qp}${window.location.hash}`);
  };
  return [picked ?? "link", select];
}

export default function ProducerDashboardSharePage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const tShare = useTranslations("share");
  const tEvents = useTranslations("dashboard.producer.manage_events");
  const { user, loading: authLoading } = useAuth();
  const { profile, status, error, retry } = useShareData({ user, authLoading });
  const [tab, setTab] = useShareTab(Boolean(profile));

  // An organizer has nothing to share here (the section never showed for one).
  useEffect(() => {
    if (profile?.kind === "organizer") router.replace("/producer/dashboard/tools");
  }, [profile, router]);

  if (authLoading || !user || user.role !== "producer") return null;

  return (
    <DashboardPage template="overview" data-testid="share-page" back={{ href: "/producer/dashboard/tools", label: tEvents("back_to_tools") }} title={tShare("quiet_label")}>
      {error && (
        <div role="alert" data-testid="share-page-error" className="bg-surface border border-border rounded-lg p-5 text-center">
          <p className="text-fg-muted mb-3">{t("section_errors.profile")}</p>
          <Button variant="primary" size="sm" onClick={retry}>
            {t("section_errors.retry_cta")}
          </Button>
        </div>
      )}
      {!error && !profile && <SkeletonRows count={2} lines={4} rowClassName="bg-surface border border-border rounded-lg p-5" className="space-y-4" label={t("loading_data")} />}
      {/* Nothing to share before the page is public (an unapproved page 404s). */}
      {profile && status !== "approved" && profile.kind !== "organizer" && (
        <p data-testid="share-page-locked" className="text-sm font-medium text-warning-800">
          {t("quick_links.locked_until_approved")}
        </p>
      )}
      {profile && status === "approved" && profile.kind !== "organizer" && (
        <div className="space-y-4" data-testid="share-page-content">
          <PillTabs
            label={t("share_tabs.aria")}
            idPrefix={PREFIX}
            value={tab}
            onChange={setTab}
            // «ביקורות» reuses the quick-link's label (one key per string).
            tabs={TABS.map((value) => ({
              value,
              label: value === "reviews" ? t("quick_links.reviews.title") : t(`share_tabs.${value}`),
            }))}
          />
          <SharePanel value="link" current={tab}>
            <MyLink profile={profile} />
            <BusinessQrCard
              producer={profile}
              isComplete={producerCompleteness(profile).missing.length === 0}
              isApproved
              isOrganizer={false}
            />
            {/* LinkEverywhere sat inside the kit's card until MEH-4467: same card here. */}
            <div className="bg-surface border border-border rounded-lg p-5 [&>*:first-child]:mt-0 [&>*:first-child]:pb-0 [&>*:first-child]:border-b-0">
              <LinkEverywhere producer={profile} />
            </div>
          </SharePanel>
          <SharePanel value="posts" current={tab}>
            <HandoverWeekShareCard business={profile} />
            <ShareKitSection profile={profile} />
          </SharePanel>
          <SharePanel value="reviews" current={tab}>
            <div className="bg-surface border border-border rounded-lg px-5 pb-5 [&>*:first-child]:mt-0 [&>*:first-child]:border-t-0">
              <ReviewCardCanvas producer={profile} />
            </div>
          </SharePanel>
        </div>
      )}
    </DashboardPage>
  );
}
