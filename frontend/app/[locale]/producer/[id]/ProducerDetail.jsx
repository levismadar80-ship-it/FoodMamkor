// @ts-check
"use client";

import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import { MAP_REFERRER } from "@/lib/map-view-state";

import LoadFailedPage from "@/components/LoadFailedPage";
import Breadcrumb from "@/components/Breadcrumb";
import ImageGallery from "@/components/ImageGallery";
import ProducerUpdatesButton from "@/components/ProducerUpdatesButton";
// MEH-1306: owner-only per-section pencil (self-gating, 0 DOM non-owner).
import BusinessLogo from "@/components/BusinessLogo";
import Card from "@/components/ui/Card";
import OwnerSectionEditLink from "@/components/OwnerSectionEditLink";
import SectionAnchorNav from "@/components/SectionAnchorNav";
import { useAuth } from "@/lib/auth-context";
import { ownsBusiness } from "@/lib/own-business"; // MEH-3691
import useOrderSheetOpen from "@/lib/use-order-sheet-open"; // MEH-4002
import { useOwnerOrderMenu, usePreviewMode } from "@/lib/preview-mode"; // MEH-3746

import { BusinessChatDraftProvider, showsBusinessChat } from "./components/BusinessChatPrompt";
import AssistantSidebar from "./components/AssistantSidebar";
import ContactCard, { HandoverLine } from "./components/ContactCard";
import HowToGetLine from "./components/HowToGetLine";
import OtherBusinesses from "./components/OtherBusinesses";
import OwnerEditBar from "./components/OwnerEditBar";
import ProducerHeader from "./components/ProducerHeader";
import ProducerSections from "./components/ProducerSections";
import StickyContactBar from "./components/StickyContactBar";
import OrderBar, { takesSiteOrdersFirst } from "@/components/public/OrderBar";
import PendingAlerts from "@/components/public/PendingAlerts";
import { trackEvent } from "@/lib/analytics";
import { useOrderCart } from "@/lib/use-order-cart";
import { useProducerData } from "./hooks/useProducerData";
import { useProducerActivities } from "./hooks/useProducerActivities";
import { useNextHandover } from "./hooks/useNextHandover";
import { useStickyBar } from "./hooks/useStickyBar";
import { buildShareUrl, getRenderableImages } from "./lib/producer-format";
import { categoryHref } from "@/lib/region-pages"; // MEH-4605
import { getSectionNavItems } from "./lib/section-nav";
import { isOnVacation } from "@/lib/availability";
import useIsraelToday from "@/lib/use-israel-today";
import { revealSection } from "./lib/reveal-section";
import BackLink from "@/components/ui/BackLink";
import { SkeletonDetail } from "@/components/Skeleton";
import { scrollBehavior } from "@/lib/reduced-motion";

// MEH-3216 stage 5c: loaded only when a buyer opens it, so a business page
// that takes no orders carries none of the form's code.
const OrderSheet = dynamic(windowChunk(() => import("@/components/public/OrderSheet"), "OrderSheet"), { ssr: false, loading: WindowLoading });

// Layout effect on the client, plain effect on the server (no layout there).
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Nothing to draw: the read failed (with a retry), or there is no such business. */
function NoProducer({ failed, onRetry }) {
  const t = useTranslations();
  if (failed) return <LoadFailedPage testid="producer-load-failed" onRetry={onRetry} />;
  return (
    <div className="max-w-4xl mx-auto px-4 py-12 text-center text-fg-muted">
      {t("producer.detail.not_found")}
    </div>
  );
}

// The page's column. The photo from md is the one thing wider than it.
const PAGE_WIDTH = "max-w-6xl mx-auto px-4 w-full";
// The photo's height from md (ImageGallery, and the alerts panel under the
// bell). On a short laptop it gives way, so the products are on the screen.
const COVER_HEIGHT = "[--cover-h:20rem] lg:[--cover-h:clamp(18rem,44vh,25rem)]";
// 60px beside the name on a phone; from md 96px on the photo, where the
// page's column starts.
const LOGO =
  "max-md:!h-[60px] max-md:!w-[60px] md:absolute md:bottom-full md:start-[max(1rem,calc(50%-35rem))] md:z-10 md:mx-1 md:mb-7 md:ring-4 md:ring-surface";

// Classes of the hero's parts. With no photo the business is one card under the masthead.
function heroLook(hasImages, overPhoto) {
  if (!hasImages) {
    return { page: "pt-1.5 md:pt-4", crumbs: "mb-3", hero: PAGE_WIDTH, pencil: "", strip: "", card: "mt-4", row: "" };
  }
  return {
    page: "",
    crumbs: "py-3",
    hero: `px-4 md:px-0 ${COVER_HEIGHT}`,
    pencil: "md:absolute md:top-3 md:end-[calc(max(0.75rem,50%-35rem)+9.5rem)] md:z-20 md:rounded-full md:bg-surface-card",
    strip: "md:relative md:border-b md:border-border md:bg-surface-card",
    card: `${overPhoto ? "-mt-11" : "mt-4"} md:contents`,
    row: "md:mx-auto md:max-w-6xl md:items-center md:px-4 md:py-5",
  };
}

/** Room under the last row for the bar that floats there. @param {number} cartCount @param {boolean} siteOrders @param {number | null | undefined} minimum */
function roomForBar(cartCount, siteOrders, minimum) {
  if (cartCount > 0) return minimum ? "pb-36" : "pb-24";
  return siteOrders ? "pb-24 lg:pb-6" : "pb-6";
}

const columns = (/** @type {boolean} */ side) => (side ? "lg:grid-cols-[1fr_320px]" : "");

/** @param {boolean} siteOrders @param {{ pending: boolean, text: string | null } | null} next */
const hasClockLine = (siteOrders, next) => siteOrders && Boolean(next?.pending || next?.text);

/** When it is handed over, or how when no order is taken on the site. On a phone the clock line is in ContactCard.
 *  @param {{ producer: any, siteOrders: boolean, next: any }} props */
function WhenLine({ producer, siteOrders, next }) {
  if (!siteOrders) return <HowToGetLine producer={producer} />;
  return <HandoverLine next={next} className="hidden md:flex" data-testid="next-handover-wide" />;
}

/**
 * Producer detail page (docs/archive/ALL_PAGES_DESIGN.md עמוד 2).
 *
 * Layout: two-column on desktop — main info on the right (RTL leading),
 * sticky contact card on the left. Contact card stays visible while the
 * user scrolls through description/delivery/reviews.
 * Mobile: single column, contact card inlines after the header.
 *
 * Refactored in MEH-407 Phase 2.1 — body lives across hooks/, lib/,
 * components/. This file is now compose-only.
 *
 * `activitiesFixed` (MEH-4181): the draft preview hands its own lists in
 * `initialActivities` and the public reads must not replace them — /events
 * leaves a draft's events out, so the refresh would empty the section.
 *
 * `initialReviewsPage` (MEH-4452): page 1 of the reviews, for the
 * reviews list (rows + rating bars in the first frame); null → the list reads
 * it in the browser, as before.
 *
 * `initialOtherBusinesses` (MEH-4452): the similar + nearby rows, read on the
 * server so the band below the fine print is in the first frame; null → the
 * browser reads them (useProducerData).
 *
 * `initialCategoryTotals` (MEH-4605): national business count per category
 * id, read on the server ([slug]/page.js), so the category links name the
 * category page when it exists; null → /producers?category=<id>.
 *
 * @param {{ initialCategoryTotals?: Record<string, number> | null, initialOtherBusinesses?: { similar: any[], nearby: any[] } | null, initialProducer?: object | null, initialActivities?: { events: any[], experiences: any[], groupBuys: any[] } | null, activitiesFixed?: boolean, fetchPath?: string | null, initialReviewsPage?: object | null }} props
 */
export default function ProducerDetail({ initialProducer = null, initialActivities = null, activitiesFixed = false, fetchPath = null, initialOtherBusinesses = null, initialReviewsPage = null, initialCategoryTotals = null }) {
  const params = useParams();
  const { user } = useAuth();
  const t = useTranslations();
  const locale = useLocale();
  const today = useIsraelToday();
  // MEH-1414: "חזרה למפה" renders only when this page was reached from /map
  // (MapProducerCard appends ?from=map). Read from window in an effect — not
  // useSearchParams — for the same reason useProducerData.js:113 does: this
  // route is ISR-static and a render-time search-param read would need a
  // Suspense boundary; an effect also cannot mismatch hydration (MEH-517).
  // MEH-3019: before paint, so a map arrival
  // never paints «→ חזרה» for a frame before «חזרה למפה» replaces it.
  // MEH-3856: null until that read — the server HTML and the first client
  // render then carry the row marked data-from-map-only, which globals.css
  // shows only when the inline flags script saw ?from=map. A link opened
  // fresh on a phone so has the row from the first paint, instead of the row
  // pushing the gallery down after hydration. After the read it is a plain
  // true / false, so a later in-app visit never relies on the stale flag.
  const [fromMap, setFromMap] = useState(/** @type {boolean | null} */ (null));
  useIsomorphicLayoutEffect(() => {
    setFromMap(new URLSearchParams(window.location.search).get("from") === MAP_REFERRER);
  }, []);

  const { producer, loading, failed, retry, attempt, similarProducers, nearbyProducers, setReviewsCount } = useProducerData({
    params,
    fetchPath,
    initialProducer,
    initialOtherBusinesses,
  });
  // MEH-3819: events, experiences and group buys, read together. The client
  // route (/producer/<id>, no server data) reads them alongside the producer
  // by the id in the URL, and waits for them before painting (below).
  const activities = useProducerActivities({
    producerId: activitiesFixed ? null : producer?.id ?? (initialProducer || fetchPath ? null : params?.id),
    // MEH-3836: recipes are read by slug, so they start once the producer is in.
    slug: producer ? (producer.slug ?? "") : null,
    initial: initialActivities,
    attempt, // «נסו שוב» reads the lists again too: they failed with the page
  });
  const events = activities.events;
  // MEH-3819: the client route shows the loading line until its activities
  // answer, so the sections (and the inline contact card) mount one render
  // AFTER `producer` is set. Effects that look up DOM in the sections key on
  // this, not on `producer`, or they run against the loading line, find
  // nothing, and never run again (the sticky bar stayed parked in WebKit).
  const painted = Boolean(producer) && !loading && (Boolean(initialProducer) || activities.ready);
  const { inlineCTARef, isBarVisible } = useStickyBar({
    producerId: painted ? producer.id : null,
    buttonKey: painted && takesSiteOrdersFirst(producer),
  });
  // MEH-3216 stage 5b: the buyer's picks, shared by the product rows and the
  // order bar. Reads the menu only for a business that takes orders.
  const orderCart = useOrderCart(producer);
  const nextHandover = useNextHandover(orderCart);
  // MEH-3691 (04/12): the business's own account does not buy from itself
  // (the order route answers 403), so on its own page it gets no «הוספה»,
  // no order bar and no sheet, and a line to add an order in the dashboard.
  // Her own order preview and «הוספת הזמנה» (MEH-3746 · MEH-4200) keep the
  // cart: there the sheet quotes and sends on her own routes, not the buy route.
  const isOwner = ownsBusiness(user, producer?.id);
  const ownerOrderMenu = useOwnerOrderMenu();
  const noCart = isOwner && !ownerOrderMenu;
  const isPreview = usePreviewMode();
  const cartCount = noCart ? 0 : orderCart.count;
  // MEH-4002: shuts when the cart empties («−» on the last line in the sheet).
  const [orderSheetOpen, setOrderSheetOpen] = useOrderSheetOpen(cartCount, orderCart.openRequests);

  // MEH-1693: the post-save AlertPrefsPanel is owned HERE, not by either heart.
  // The page has two hearts on different surfaces — the hero overlay circle
  // (ImageGallery, mobile) and the quiet row (ProducerHeader, desktop) — and
  // they are siblings, so this is their only common ancestor. Both call
  // openAlerts; ProducerHeader renders the single panel (its mount sits in
  // normal flow, clear of both the pinned row and the absolute hero overlay).
  // One owner ⇒ exactly one panel in the DOM regardless of which heart fired.
  const [alertsOpen, setAlertsOpen] = useState(false);
  const openAlerts = useCallback(() => setAlertsOpen(true), []);
  const closeAlerts = useCallback(() => setAlertsOpen(false), []);
  // MEH-2526 → MEH-2562: the panel reads prefs once, on mount; a write from an
  // updates bell bumps its key so it re-reads. Lifted here from ProducerHeader
  // because the bell now has two mounts (hero circle on mobile, quiet row on
  // desktop). `updatesSignal` also re-reads the OTHER mount after a write, so
  // the two never disagree after a resize.
  const [panelKey, setPanelKey] = useState(0);
  const remountPanel = useCallback(() => setPanelKey((k) => k + 1), []);
  const updatesSignal = `${alertsOpen}:${panelKey}`;

  // MEH-1306: deep-link landing for the edit tab's "view on page" links. The
  // sections mount only after the client fetch resolves, so the browser's
  // native hash scroll fires before #section-* exists — re-apply it once the
  // producer has rendered (mirror of edit/page.js applyHash, load-time only;
  // later same-page hash clicks scroll natively because the target exists).
  useEffect(() => {
    if (!painted) return;
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash.startsWith("section-")) return;
    requestAnimationFrame(() => {
      revealSection(hash, { behavior: scrollBehavior(), block: "start" });
    });
  }, [painted]);

  // MEH-3819: the client route paints once its activity lists answered too,
  // so they never land above the reviews and delivery a moment later. A
  // server-rendered page (initialProducer) never waits here: it would trade
  // its server HTML for the loading line.
  // MEH-3836: the loading and not-found lines carry their own keys, so the
  // page below MOUNTS a new root instead of React reusing the loading line's
  // <div> and re-classing it from max-w-4xl to max-w-6xl. A reused node that
  // grows from 896 to 1152 px counts as a layout shift of the whole first
  // screen (CLS 0.13 on every /producer/<id> load, MEH-3809 guard); a new
  // node is an insertion, which CLS does not count.
  if (loading || (producer && !painted)) {
    return (
      // data-route-loader: the footer waits (globals.css), so the page's
      // arrival does not push it down in view.
      <div key="loading" data-route-loader="">
        <SkeletonDetail width="max-w-6xl" label={t("producer.detail.loading_fresh")} />
      </div>
    );
  }

  if (!producer) return <NoProducer key="no-producer" failed={failed} onRetry={retry} />;

  const shareUrl = buildShareUrl(producer);
  const navItems = getSectionNavItems(producer, t, { today, locale });
  // MEH-291 — enum-first with legacy fallback during the overlap.
  // MEH-1854 — routed through the shared helper so all surfaces agree.
  const isVacation = isOnVacation(producer);
  // MEH-815: imageless profiles render the Tinted Masthead hero (name as h1);
  // ProducerHeader omits its own name h1 in that case to keep the name singular.
  // MEH-1121 (Task D): blank/whitespace image entries are filtered out so a
  // producer with only empty strings is treated as imageless — hasImages and
  // the gallery prop below both derive from this one list (single owner).
  const images = getRenderableImages(producer.images);
  const hasImages = images.length > 0;
  const siteOrders = takesSiteOrdersFirst(producer);
  // 27/12 (Sapir, «כרטיס אחד על התמונה»): on a phone the business card covers
  // the photo's last 44px. Not over the owner's pencil, which
  // stands under the photo.
  const overPhoto = hasImages && !isOwner;
  const look = heroLook(hasImages, overPhoto);
  const sideColumn = showsBusinessChat(producer, isPreview);
  const primaryCategory = producer.categories?.[0];
  // MEH-4605: one target for the breadcrumb crumb and the header meta line.
  const primaryCategoryHref = primaryCategory
    ? categoryHref(primaryCategory, initialCategoryTotals?.[String(primaryCategory.id)])
    : null;

  // MEH-2593: ImageGallery's phone hero bleeds out of this px-4 with a
  // matching -mx-4 — change the two together. MEH-2592: so does the
  // OtherBusinesses band.
  return (
    <div
      key="page"
      // MEH-3216 stage 5b: room under the last row for the order bar, which
      // shows on every width (the contact bar is phone-only and IO-driven).
      className={`${look.page} ${roomForBar(cartCount, siteOrders, orderCart.menu?.min_order_agorot)}`}
      data-testid="producer-detail-root"
    >
      {/* MEH-1209: owner-only edit entry — renders above the h1 (which lives in
          the Tinted Masthead for imageless profiles and in ProducerHeader
          otherwise), in-flow, above the fold. Self-gates on ownership; a
          non-owner viewer gets 0 DOM, so there is no reserved space / CLS. */}
      <div className={PAGE_WIDTH}>
      <OwnerEditBar producer={producer} />
      {/* Sapir 15/12 (MEH-3080, from her preview): no «→ חזרה» button on any
          page; the browser's Back and the site navigation do that, and the
          scroll / filter return logic is unchanged. «חזרה למפה» stays, as a
          round arrow on the photo's start corner (Sapir 22/12: the row it
          had took a line and did not look good); shown only on an arrival
          from the map, in place from the first paint (MEH-3856's
          html[data-from-map] flag, globals.css).
          The location trail (desktop only, components/Breadcrumb.jsx) is back
          since 15/12; it draws nothing for a business with no category. */}
      <div data-testid="producer-breadcrumb-block">
        <Breadcrumb
          className={look.crumbs}
          items={[
            ...(primaryCategory
              ? [{ href: primaryCategoryHref, label: categoryLabel(t, primaryCategory) }]
              : []),
            { label: producer.name },
          ]}
        />
      </div>
      </div>

      <BusinessChatDraftProvider producerId={producer.id}>
      {/* 28/12 (Sapir, «שם על תמונה רחבה»): from md the photo is as wide as the
          screen, the logo and the name stand on it (ProducerHeader), and the
          facts and the contact are a strip under it. On a phone it is one card
          that covers the photo's end. */}
      <div className={look.hero} data-testid="producer-hero">
      {/* Gallery — MEH-1306: wrapped with the stable section id (deep-link
          target of the edit tab's view-link) + an owner-only pencil row below
          it (→ #images card). Non-owners get an empty zero-height flex div —
          no reserved space, no CLS. */}
      <div id="section-images" className="md:relative scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]">
        {/* MEH-1843: verificationDocType + verifiedAt feed the masthead seal's
            popover body, which must read word-for-word the same as BadgeRow's
            hero chip popover — both render on this page. Without them the
            masthead falls back to the generic sentence while the hero chip
            shows the doc-type-specific one: two different claims, one page. */}
        <ImageGallery
          images={images}
          producerId={producer.id}
          producerName={producer.name}
          logoUrl={producer.logo_url}
          verified={producer.verification_tier === "verified"}
          verificationDocType={producer.verification_doc_type}
          verifiedAt={producer.verified_at}
          shareUrl={shareUrl}
          onFavorited={openAlerts}
          video={producer.video} // MEH-339
          backButton={
            fromMap !== false && (
              <span className="flex" data-from-map-only={fromMap === null ? "" : undefined}>
                {/* MEH-3085: /map restores the camera the visitor left on its
                    own (lib/map-view-state.js). */}
                <BackLink variant="overlay" href="/map" data-testid="back-to-map" label={t("producer.detail.back_to_map")} />
              </span>
            )
          }
          updatesButton={
            <ProducerUpdatesButton
              variant="gallery" businessAction
              producerId={producer.id}
              onOpenAlerts={openAlerts}
              onChanged={remountPanel}
              refreshSignal={updatesSignal}
            />
          }
        />
        <div className={`flex justify-end ${look.pencil}`}>
          <OwnerSectionEditLink producerId={producer.id} anchor="images" sectionKey="images" />
        </div>
      </div>

        {/* 27/12: the name, the facts and the contact are ONE white card. Under
            a wide photo `contents` drops its box and the strip is the ground;
            with no photo it lies under the masthead. No z-index, opacity or
            transform here: the header holds the fixed alerts sheet. */}
        <div className={look.strip} data-testid="business-strip">
        <Card
          className={`${look.card} relative shadow-sm [overflow-wrap:anywhere]`}
          data-testid="business-card"
        >
        <div className={`md:flex md:gap-10 ${look.row}`}>
        <div className="flex min-w-0 flex-1 gap-3">
        {hasImages && (
          <BusinessLogo url={producer.logo_url} size={96} loading="lazy" className={LOGO} />
        )}
        <div className="min-w-0 flex-1">
        <ProducerHeader
          producer={producer}
          isVacation={isVacation}
          primaryCategory={primaryCategory}
          primaryCategoryHref={primaryCategoryHref}
          hasImages={hasImages}
          alertsOpen={alertsOpen}
          onCloseAlerts={closeAlerts}
          panelKey={panelKey}
          clockLine={hasClockLine(siteOrders, nextHandover)}
        >
          <WhenLine producer={producer} siteOrders={siteOrders} next={nextHandover} />
        </ProducerHeader>
        </div>
        </div>
        {/* MEH-1691: the weekly order-acceptance strip that used to render
            here was removed — the order window is stated exactly once, as the
            derived status inside ProducerHeader's meta line. DO NOT re-add a
            second schedule render to this column (MEH-1305 A discipline). */}
        {/* The one contact block of the page — the IntersectionObserver
            target for useStickyBar. Must stay the first child after
            ProducerHeader so the sticky bar fires at the same scroll
            boundary as the pre-1146 inline CTA. */}
        {/* MEH-1306: section-contact anchors the contact. Owner-only pencil
            row above it (→ #contact-channels); non-owners get an empty
            zero-height flex div — no CLS. */}
        <div ref={inlineCTARef} id="section-contact" className={`md:w-72 md:shrink-0 lg:w-80 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]`}>
          <div className="flex justify-end">
            <OwnerSectionEditLink producerId={producer.id} anchor="contact-channels" sectionKey="contact" />
          </div>
          {/* MEH-1649: the closed-window note moved INSIDE ContactCard,
              directly under the primary CTA. Above the card it sat on the
              cream background, visually detached from the button it
              explains — the same defect Sapir reported on desktop. The
              earlier "never inside it" note here assumed the card's other
              content would separate the line from the CTA; under the button
              itself (above the FAQ chips) it is adjacent to exactly what it
              describes. */}
          <ContactCard producer={producer} isVacation={isVacation} inCard next={nextHandover} besideLogo={hasImages && Boolean(producer.logo_url)} />
        </div>
        </div>
        </Card>
        </div>
      </div>
      <div className={`${PAGE_WIDTH} grid grid-cols-1 ${columns(sideColumn)} gap-8 [overflow-wrap:anywhere]`} data-testid="producer-columns">
        {/* ================= Main column ================= */}
        <div data-testid="producer-main-column">
          {/* MEH-1207: the section tabs. Pills are `<a href="#id">` landing via
              each section's own scroll-margin-top; the active one follows the
              scroll. Gates live in lib/section-nav.js and are asserted against
              the real ProducerSections render in SectionAnchorNav.test.jsx.
              MEH-4547 (Sapir 10/12): on desktop too, as Airbnb and Booking do;
              69-viewport-parity.spec.ts fails when one width loses it again.
              Sapir 23/12: here, right above the sections it leads to. It sat
              under the photo, so the business's name came after the tabs. */}
          <SectionAnchorNav
            items={navItems}
            ariaLabel={t("producer.detail.aria.tab_nav")}
            className="-mx-4 px-4 mt-1 lg:mt-6 lg:mx-0 lg:px-0"
          />
          <ProducerSections
            producer={producer}
            events={events}
            experiences={activities.experiences}
            groupBuys={activities.groupBuys}
            recipes={activities.recipes}
            isOwner={isOwner}
            onReviewsTotalChange={setReviewsCount}
            initialReviewsPage={initialReviewsPage}
            orderCart={noCart ? null : orderCart}
            onOpenOrder={() => setOrderSheetOpen(true)}
            ownerTakesOrders={noCart && Boolean(orderCart.menu)}
          />
        </div>

        {/* ================= Sticky side column: the assistant ================= */}
        {sideColumn && <AssistantSidebar producer={producer} />}
      </div>
      </BusinessChatDraftProvider>

      {/* MEH-2592: similar + nearby businesses — after the business's own fine
          print, full width below both columns, so the page finishes with the
          business before it points elsewhere. */}
      <div className={PAGE_WIDTH}>
      <OtherBusinesses
        producer={producer}
        similarProducers={similarProducers}
        nearbyProducers={nearbyProducers}
      />
      </div>

      {/* StickyContactBar — mobile only, IO-driven. MEH-3216 stage 5b: once
          the buyer picked a product, the order bar takes its place and keeps
          the contact button beside it as a round icon. */}
      {cartCount > 0 ? (
        <OrderBar
          producer={producer}
          count={orderCart.count}
          totalAgorot={orderCart.totalAgorot}
          minimumAgorot={orderCart.menu?.min_order_agorot}
          onOpen={() => {
            if (!ownerOrderMenu) trackEvent("order_form_opened"); // not the owner's own preview
            setOrderSheetOpen(true);
          }}
        />
      ) : (
        <StickyContactBar
          producer={producer}
          isVacation={isVacation}
          // «להזמנה» is not in the card, so on a phone the pill holds it from
          // the start. From md the products are on the first screen, and the
          // pill waits until the photo is gone.
          isBarVisible={siteOrders || isBarVisible}
          cardButtonGone={isBarVisible}
        />
      )}
      <PendingAlerts producerId={producer.id} userId={user?.id} />
      {orderSheetOpen && orderCart.menu && cartCount > 0 && (
        <OrderSheet
          producer={producer}
          menu={orderCart.menu}
          picks={orderCart.picks}
          onStale={orderCart.reload}
          onChange={orderCart.change}
          onClose={() => setOrderSheetOpen(false)}
        />
      )}
    </div>
  );
}
