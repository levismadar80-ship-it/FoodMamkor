// @ts-check
"use client";

/**
 * Module:   producer/dashboard/tools/page
 * Purpose:  כלים tab of the producer dashboard hub (MEH-964 Phase 1, chunk
 *           1A). Launcher for the producer creation/manage tool routes:
 *           manage events / experiences / group buys / recipes + the reviews
 *           deep link.
 * Touches:  GET /producers/me (kind, for the Google and «שיתוף» tiles); GET /producers/me/dashboard (read — for producer.id used by the
 *           reviews deep link).
 * Does NOT: build any tool internals — each link points at its existing,
 *           already-shipped route. The grid markup below is byte-identical to
 *           its prior definition in producer/dashboard/page.js.
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (tab nav + UX gate);
 *           events/new/page.js, group-buys/page.js, recipes/page.js,
 *           settings/page.jsx (link targets).
 * History:  MEH-964 (relocation, chunk 1A); MEH-1102 (removed the עריכת
 *           פרופיל card — after MEH-1095 it pointed at /producer/dashboard/
 *           edit, a straight duplicate of the עריכה nav tab; /settings stays
 *           reachable via AccountSheet + ProfileCompletenessCard; added
 *           Phosphor icons + action-noun titles); MEH-1357 (removed the
 *           הצגת-העסק card — duplicate of the persistent "צפייה בדף" link now
 *           in the dashboard shell nav; reviews card marked candidate-to-move);
 *           MEH-1428 chunk 2 (RequestReviewCard under the grid, approved only);
 *           MEH-3641 (the «הפרופיל שלכם בגוגל» tile); MEH-3723 (that tile moved
 *           to the edit tab); MEH-3749 (the «שיתוף» section became a tile; its
 *           page is share/page.js); MEH-3785 (the «הטבה» tile in «להציע
 *           ללקוחות», its page moved out of עריכה); MEH-3787 (the «שיתוף»
 *           tile got its own group, «להביא לקוחות»); MEH-3526 (the «צוות
 *           להזמנות» card, StaffCard); MEH-4031 (recipes moved into «להביא
 *           לקוחות» and the one-tile «תוכן» group is gone); 29/11/2026 (the
 *           «מדריכים» group, OwnerGuidesCard, after the grid).
 *
 * Auth: producer-role guard via useAuth() — kept per-page until Phase 2.
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import PageTitle from "@/components/ui/PageTitle";
import { rescueBagsEnabled } from "@/lib/rescue";
import { useRouter } from "@/i18n/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ShoppingBagOpen, CalendarPlus, UsersThree, CookingPot, Star, ShareNetwork, Stamp, Tag } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import RequestReviewCard from "@/components/producer/RequestReviewCard";
import ToolGroupCard, { ToolRow } from "@/components/producer/ToolGroupCard";
import StaffCard from "@/components/dashboard/staff/StaffCard";
import OwnerGuidesCard from "@/components/producer/OwnerGuidesCard";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { SkeletonDashboardPage } from "@/components/Skeleton";

// MEH-3669: one look for every group heading and grid on the tab; the
// «שיתוף» heading below already used this h2.
const H2 = "font-headline-md text-lg font-bold text-text mb-4";
// MEH-4467: a group is one card with a row per tool (Shopify / Airbnb
// settings lists), not a tile per tool: at 390 the tab was 3,463px.
const GROUP = "max-w-xl bg-surface border border-border rounded-lg divide-y divide-border overflow-hidden";

// MEH-3753: the line on the «הזדמנויות» card, per producer status. Approved
// has none; an unknown status has none rather than a guess.
const LOCKED_LINE_KEY = {
  draft: "quick_links.locked_until_approved",
  pending: "quick_links.locked_until_approved",
  rejected: "quick_links.locked_rejected",
  inactive: "quick_links.locked_inactive",
};

export default function ProducerDashboardToolsPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const tShare = useTranslations("share");
  // MEH-3749: the «שיתוף» tile line reuses the two tools' names.
  const tFeat = useTranslations("business_features.items");
  const tNav = useTranslations("nav");
  // MEH-3669: «קבוצת רכישה» already lives here; reuse it (messages-hygiene-guard).
  const tPosts = useTranslations("producer.posts");
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState(null);
  // MEH-1777: a rejected fetch used to leave `data` null forever, and
  // `if (!data)` can't tell "still in flight" from "failed" apart — so it
  // rendered the loading string permanently. Same distinct-error +
  // retry-counter shape as dashboard/page.js's loadError/analyticsError.
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The owner profile's `kind` gates the Google and «שיתוף» tiles (an
  // organizer sees neither). A failed fetch only hides those two tiles; the
  // share page itself reports its own load error (MEH-3749).
  const [profile, setProfile] = useState(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    // Drawn together: the tiles that depend on the profile used to push the
    // others down when its answer came second (MEH-4467).
    Promise.allSettled([api.get("/producers/me/dashboard"), api.get("/producers/me")]).then(([dashboard, me]) => {
      setProfile(me.status === "fulfilled" ? me.value.data : null);
      setData(dashboard.status === "fulfilled" ? dashboard.value.data : null);
      setLoadError(dashboard.status === "rejected");
    });
  }, [user, authLoading, router, attempt]);

  if (authLoading || !user || user.role !== "producer") return null;

  const retry = () => {
    setLoadError(false); // the skeleton is back while it asks again
    setAttempt((n) => n + 1);
  };

  // The error branch precedes the loading branch so a failure never falls
  // through and reads as "loading" (MEH-956 precedent, dashboard/page.js).
  if (loadError) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12">
        <PageTitle kind="tool" className="mb-6">{t("nav.tools")}</PageTitle>
        <Card padding="xl"
          data-testid="tools-load-error"
          className="text-center"
          role="alert"
        >
          <p className="text-fg-muted mb-4">{t("section_errors.tools")}</p>
          <Button size="sm" onClick={retry}>
            {t("section_errors.retry_cta")}
          </Button>
        </Card>
      </div>
    );
  }

  if (!data) {
    return (
      <SkeletonDashboardPage label={t("loading_data")} />
    );
  }

  const { producer } = data;
  // MEH-2784: tools the server refuses to an unapproved business say so on
  // the tile, before the owner opens them. The tile stays a link so the
  // owner can still see what the tool is.
  const approved = producer.status === "approved";
  const isOrganizer = (profile?.kind ?? user?.producer_kind) === "organizer";
  const rescueOn = rescueBagsEnabled();
  // MEH-3753: the server refuses group buys and bags to every status but
  // approved (group_buys.py, rescue_writes.py), so every one of them gets a
  // line, each the one that is true for it: draft / pending wait for an
  // approval, rejected has to fix and resubmit, inactive is paused.
  const lockedKey = LOCKED_LINE_KEY[producer.status];
  const lockedLine = lockedKey && (
    <span data-testid="tool-locked-line" className="block text-xs font-medium text-warning-800 mt-1">
      {t(lockedKey)}
    </span>
  );

  return (
    <div className="max-w-5xl mx-auto px-4 py-12">
      {/* MEH-2429: every other dashboard page has an h1; this one had none, so
          a screen reader landed on a page with no heading. The visible text is
          the existing nav label — no new copy. */}
      <PageTitle kind="tool" className="mb-6">{t("nav.tools")}</PageTitle>
      {/* MEH-3669: grouped by what the owner came to do (Shopify / Open Food
          Network pattern; research in the card). The four offer tiles are two
          cards now, «אירועים» and «הזדמנויות» — the split the bottom nav shows
          customers (MEH-4461 split «הזדמנויות» into its two tools). The hrefs stay written here so DashboardPlacementGuard
          still counts tab + row = 2 taps.
          Earlier: MEH-1102 removed the עריכת פרופיל card (duplicate of the
          עריכה tab); MEH-1357 the «הצגת העסק באתר» card (duplicate of the
          shell's «צפייה בדף»); MEH-1405 the cards open the manage lists. */}
      <div data-testid="tools-grid">
        <section data-testid="tools-group-offer">
          <h2 className={H2}>{t("quick_links.groups.offer_heading")}</h2>
          <div className={GROUP}>
            <ToolGroupCard
              testId="tool-group-events"
              Icon={CalendarPlus}
              title={tNav("events")}
              sub={t("quick_links.groups.events_sub")}
              items={[
                { href: "/producer/dashboard/events", title: t("quick_links.manage_events.title"), sub: t("quick_links.manage_events.sub") },
                { href: "/producer/dashboard/experiences", title: t("quick_links.manage_experiences.title"), sub: t("quick_links.manage_experiences.sub") },
              ]}
            />
            {/* MEH-4461 (Sapir 8/12): group buys and surprise bags each get a
                tile of their own, one tap to the tool, as a product or an
                event has its own place in Shopify / Eventbrite; what customers
                bought through them is in «הזמנות». MEH-2649: bags are
                flag-gated (the route 404s while the pilot is off), so their
                tile is too. Copy: business_features (the /join tiles). */}
            {/* MEH-4467: an organizer sells nothing (ADR-036), so neither
                selling tile is offered to her. The server refuses her a group
                buy (group_buys.py, MEH-2459); rescue has no such check yet
                (MEH-4503 notes the gap), so this hide is UI only for bags. */}
            {!isOrganizer && (
              <ToolGroupCard
                testId="tool-group-group-buys"
                Icon={UsersThree}
                title={tFeat("group_buys.tile_title")}
                sub={tFeat("group_buys.tile_line")}
                items={[{ href: "/producer/dashboard/group-buys", title: t("quick_links.group_buys.title"), sub: t("quick_links.group_buys.sub") }]}
                footer={lockedLine}
              />
            )}
            {rescueOn && !isOrganizer && (
              <ToolGroupCard
                testId="tool-group-rescue"
                Icon={ShoppingBagOpen}
                title={tFeat("rescue_bags.tile_title")}
                sub={tFeat("rescue_bags.tile_line")}
                items={[{ href: "/producer/dashboard/rescue", title: t("quick_links.rescue.title"), sub: t("quick_links.rescue.sub") }]}
                footer={lockedLine}
              />
            )}
            {/* MEH-3785: «הטבה» lived in עריכה › מוצרים ומחירים while every
                other thing offered to customers is here (Shopify keeps
                discounts apart from products). No lock line: the offer saves
                on PUT /producers/me, open before approval like every edit
                card. Never an organizer — she had no products group either.
                MEH-4569: the same page now carries the business's updates on
                top, so the tile is «עדכונים והטבות». */}
            {!isOrganizer && (
              <ToolRow
                href="/producer/dashboard/offer"
                testId="tools-offer-tile"
                Icon={Tag}
                title={tPosts("page_title")}
                sub={tPosts("tile_sub")}
              />
            )}
            {/* Sapir 26/12/2026: a gift after a number of orders. Orders are
                counted, so never an organizer. */}
            {!isOrganizer && (
              <ToolRow
                href="/producer/dashboard/punch-card"
                testId="tools-punch-card-tile"
                Icon={Stamp}
                title={t("punch_card.title")}
                sub={t("punch_card.tile_sub")}
              />
            )}
          </div>
        </section>
        {/* MEH-2784 / MEH-1428: an unapproved business has no public page yet
            (producers.py:473 → 404) and the review-request endpoint 403s, so
            the whole group waits for approval. MEH-3107: the tile opens the
            dashboard's own reviews page. */}
        {approved && (
          <section data-testid="tools-group-reviews" className="mt-8">
            <h2 className={H2}>{t("quick_links.groups.reviews_heading")}</h2>
            <div className={GROUP}>
              <ToolRow
                href="/producer/dashboard/reviews"
                Icon={Star}
                title={t("quick_links.reviews.title")}
                sub={t("quick_links.reviews.sub")}
              />
            </div>
            <div className="max-w-xl">
              <RequestReviewCard />
            </div>
          </section>
        )}
        {/* MEH-3787: «שיתוף» is how a business brings customers in, not
            content, so it gets a group of its own (Sapir 24/11), as Shopify
            keeps Marketing apart from Content. MEH-4031: recipes bring
            customers in too, and a «תוכן» group with one tile was a heading
            over a single card (Smadar 29/11), so recipes moved here and the
            group shows to every business; the share tile keeps its gate. */}
        <section data-testid="tools-group-reach" className="mt-8">
          <h2 className={H2}>{t("quick_links.groups.reach_heading")}</h2>
          <div className={GROUP}>
            {approved && profile && profile.kind !== "organizer" && (
              /* MEH-3749: the QR card and «ערכת שיתוף» moved to a page of
                 their own (Sapir 23/11); this tile is its one entry. The line
                 is two existing tool names, so no new copy. */
              <ToolRow
                href="/producer/dashboard/share"
                testId="tools-share-tile"
                Icon={ShareNetwork}
                title={tShare("quiet_label")}
                sub={`${tFeat("qr_code.tile_title")} · ${tFeat("share_cards.tile_title")}`}
              />
            )}
            {/* MEH-590: producer recipes. MEH-3723: «הפרופיל בגוגל» moved to
                the edit tab's hub (GoogleProfileHubTile). */}
            <ToolRow
              href="/producer/dashboard/recipes"
              Icon={CookingPot}
              title={t("quick_links.recipes.title")}
              sub={t("quick_links.recipes.sub")}
            />
          </div>
        </section>
        {/* MEH-3526: who handles the orders. One-time setup, so «כלים», last;
            the card hides itself while on-site ordering is off. */}
        {!isOrganizer && (
          <div className="max-w-xl">
            <StaffCard />
          </div>
        )}
      </div>
      {/* 29/11/2026: the business guides in one place (Sapir chose this
          placement; Wolt / DoorDash / Airbnb keep a learning library beside
          the tips at the point of action). Open before approval: the guides
          are public pages. Outside «tools-grid» on purpose: they are reading,
          not tools, and the grid's link count is the tools count. Refs MEH-3429. */}
      <section data-testid="tools-group-guides" className="mt-8 max-w-xl">
        <OwnerGuidesCard isOrganizer={isOrganizer} />
      </section>

    </div>
  );
}
