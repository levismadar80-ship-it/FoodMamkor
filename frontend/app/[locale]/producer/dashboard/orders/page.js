// @ts-check
"use client";

/**
 * Module:   dashboard/orders
 * Purpose:  «הזמנות» — the business's on-site orders (the ones to
 *           answer first, then the lists, every action), and in their own tabs the products, the settings with
 *           the hand-over hours, and what the customers receive.
 *           Placement approved 14/11 (option B: a dashboard tab with a counter).
 * Touches:  GET /producers/me/order-settings · GET /producers/me/order-windows
 *           · GET /producers/me/product-orders · GET /producers/me (only for
 *           order_window, to prefill an empty week). Once ordering is set up
 *           (on, with a hand-over window) the two settings cards start closed.
 * Does NOT: exist while ordering is off on the server: the settings route
 *           answers 404 and this page renders the site's 404. No build flag.
 * Related:  components/dashboard/orders/* · lib/product-orders.js ·
 *           DashboardLayoutClient.jsx (the tab) · lib/use-orders-tab.js
 * History:  MEH-3316 (creation; stage 4 of MEH-3216) · settings start closed
 *           once set up, 18/11 · MEH-3216 gaps: the products card (its own
 *           read, GET /producers/me/products/ordering) · MEH-3561 (customers card)
 *           · MEH-3746 (the link to the order preview beside the title)
 *           · MEH-3752 («ספרו לנו איך אתם מקבלים הזמנות»: one draft for the
 *           three setup cards, each saved with its own button)
 *           · MEH-4011 («איך מזמינים אצלכם?» above the setup cards; before
 *           setup, the answer her category suggests fills them)
 *           · MEH-3526 (order staff: the orders board alone; the settings,
 *           windows, products and customers routes are the owner's)
 *           · MEH-4200 («הוספת הזמנה» → /orders/new, and the «נוספה» line)
 *           · MEH-4375 (four tabs: הזמנות · מוצרים · הגדרות · הודעות ללקוחות;
 *           OrdersSections.jsx owns which is open)
 *           · 23/12/2026 (orders to answer come first, OrdersWaiting.jsx)
 *           · MEH-4651 (the ring toggle; in «הגדרות» for owners since MEH-3816)
 *           · MEH-4650 (the «new order» Web Push switch under the header)
 *           · MEH-4464 (the owner's group buys and bags join «היום» /
 *           «הסתיימו»: lib/owner-tool-items.js)
 */

import PageTitle from "@/components/ui/PageTitle";
import { useCallback, useEffect, useState } from "react";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bell, Eye, PencilSimpleLine, Plus } from "@phosphor-icons/react";

import Button, { buttonLook } from "@/components/ui/Button";
import ManualOrderAdded from "@/components/dashboard/orders/ManualOrderAdded"; // MEH-4200
import FormFillBox from "@/components/FormFillBox";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonList } from "@/components/Skeleton";
import OrderSetupChecklist from "@/components/dashboard/orders/OrderSetupChecklist";
import OrderProductsCard from "@/components/dashboard/orders/OrderProductsCard";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import { afterNotice, pageDelivery } from "@/lib/order-delivery-terms";
import OrderStyleQuestion from "@/components/dashboard/orders/OrderStyleQuestion";
import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import OrderDestinationsCard from "@/components/dashboard/orders/OrderDestinationsCard";
import { orderGroups } from "@/lib/order-scope";
import OrdersWaiting from "@/components/dashboard/orders/OrdersWaiting";
import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import OrdersViewSwitch from "@/components/dashboard/orders/OrdersViewSwitch";
import OrderPrepList from "@/components/dashboard/orders/OrderPrepList";
import OrderCustomersCard from "@/components/dashboard/orders/OrderCustomersCard";
import OrderMonthCard from "@/components/dashboard/orders/OrderMonthCard";  // Refs MEH-3962
import OrderCalendarFeedCard from "@/components/dashboard/orders/OrderCalendarFeedCard"; // Refs MEH-3962
import OrderCustomerMessagesCard from "@/components/dashboard/orders/OrderCustomerMessagesCard";
import OrderWeekShareCard from "@/components/dashboard/orders/OrderWeekShareCard";
import WhatsAppGreetingCard from "@/components/dashboard/orders/WhatsAppGreetingCard";
import StaffLeave from "@/components/dashboard/orders/StaffLeave";
import SettingRow, { SettingRows } from "@/components/dashboard/orders/SettingRow"; // MEH-4821
import OrdersPushRow from "@/components/dashboard/orders/OrdersPushRow"; // MEH-4650
import { OrdersSectionTabs, SectionPanel, useOrdersSection } from "@/components/dashboard/orders/OrdersSections"; // MEH-4375
import api from "@/lib/api";
import useOrdersLive from "@/lib/use-orders-live";
import { isRingOn, playOrderRing, setRingOn, unlockOrderRing } from "@/lib/order-ring"; // MEH-4651
import Switch from "@/components/ui/Switch";
import { useAuth } from "@/lib/auth-context";
import { Link } from "@/i18n/navigation";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { ORDERS_CHANGED_EVENT, isSetUp, loadOrders, loadSettings, loadWindows } from "@/lib/product-orders";
import { ORDER_STYLES, defaultStyleId, styleOf } from "@/lib/order-style";
import { prepayLink } from "@/lib/payment-info"; // MEH-4199
import { withChangedOrder } from "@/lib/punch-card";
import { loadProductsOrdering } from "@/lib/orderable-products";
import { loadOwnerToolItems, loadStaffToolItems, toolLists } from "@/lib/owner-tool-items"; // MEH-4464, MEH-4461
import { loadPrepList } from "@/lib/daily-stock-owner";

const Skeleton = /** @type {any} */ (SkeletonList);

/** MEH-3526: what order staff see — the orders, nothing the owner sets up.
 * MEH-4461: and today's bag and group-buy codes, to hand over («נמסר»). */
async function loadStaff() {
  const [orders, tools, prep] = await Promise.all([loadOrders(), loadStaffToolItems(), loadPrepList().catch(() => /* a failed read: the prep card reads it itself */ null)]);
  return { staff: true, orders, tools, prep: prep && { orders, days: prep } };
}

/** Everything the page shows, in one round. `settings: null` = ordering off. */
async function loadAll() {
  const settings = await loadSettings();
  if (settings === null) return { settings: null };
  // MEH-4451: the products come in the same round. «מה חסר» above the tabs
  // waits for their count, and when the products card fetched them itself
  // the checklist landed ~0.9 s later and pushed the tabs down (CLS 0.21,
  // mobile). A failed read leaves `products` null and the card retries it.
  const [{ windows, deliveryPriced, pickupPoints, deliveryZones }, orders, me, products, tools, prep] = await Promise.all([
    loadWindows(),
    loadOrders(),
    api.get("/producers/me").then((res) => res.data).catch(() => /* no profile: no business name, pay link or page terms on the orders page; lib/api.js reported a 5xx */ null),
    loadProductsOrdering().catch(() => /* a failed read leaves products null and the card retries it */ null),
    // MEH-4464: her group buys and bags on «היום» / «הסתיימו»; a failed read = none.
    loadOwnerToolItems(),
    // «מה להכין» sits above the lists: read later, it pushed them down 0.4 s
    // after they were drawn (CLS 0.15, mobile). A failed read = the card reads it.
    loadPrepList().catch(() => /* a failed read: the prep card reads it itself */ null),
  ]);
  const setUp = isSetUp(settings, windows);
  // MEH-3931: the name and page link for «מה יש השבוע».
  const business = me ? { name: me.name, slug: me.slug, id: me.id, kind: me.kind } : null; // MEH-4503: kind → an organizer's link is /organizers/{slug}
  // MEH-4011: before setup, the answer her category suggests fills the cards.
  const suggested = setUp || styleOf(settings, windows) ? null : { ...ORDER_STYLES[defaultStyleId(me?.categories)] };
  // MEH-4199: her prepay link, for the payment reminder on each order card.
  const payLink = prepayLink(me?.payment_info);
  return { settings, windows, deliveryPriced, pickupPoints, deliveryZones, orders, products, orderWindow: me?.order_window ?? null, pageTerms: pageDelivery(me), setUp, business, suggested, payLink, tools, prep: prep && { orders, days: prep } };
}

export default function OrdersPage() {
  const t = useTranslations("dashboard.producer.orders");
  const tGuard = useTranslations("dashboard.producer.unsaved_guard");
  // MEH-4467: the settings and the hours warn before she leaves unsaved
  // edits, as the edit tab does.
  const [dirtyCards, setDirtyCards] = useState(/** @type {Record<string, boolean>} */ ({}));
  const reportDirty = useCallback((/** @type {string} */ key, /** @type {boolean} */ dirty) =>
    setDirtyCards((old) => (Boolean(old[key]) === dirty ? old : { ...old, [key]: dirty })), []);
  useUnsavedGuard(Object.values(dirtyCards).some(Boolean), tGuard("confirm"));
  // MEH-3526: the layout already sends staff here and nowhere else.
  const { user } = useAuth();
  const staffOf = user?.role !== "producer" ? user?.staff_of ?? null : null;
  const [data, setData] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);

  const [attempt, setAttempt] = useState(0);
  // MEH-3216: what the «מה חסר» checklist needs beyond the settings.
  const [products, setProducts] = useState(/** @type {{ orderable: number, total: number } | null} */ (null));
  const [windowsCount, setWindowsCount] = useState(/** @type {number | null} */ (null));
  // MEH-3931: a product switched on, off or sold out re-reads «מה יש השבוע».
  const [productsSeen, setProductsSeen] = useState(0);
  const countProducts = useCallback((/** @type {any[]} */ rows) => {
    setProducts({ orderable: rows.filter((p) => p.is_orderable).length, total: rows.length });
    setProductsSeen((n) => n + 1);
  }, []);
  // A failed products read counts as none, so the step points to «עריכה».
  const noProducts = useCallback(() => setProducts({ orderable: 0, total: 0 }), []);
  // MEH-3752: the last order-setup draft; each card fills from it and opens.
  const [draft, setDraft] = useState(/** @type {Record<string, unknown> | null} */ (null));
  // MEH-4011: her answer to «איך מזמינים אצלכם?» (a new object per tap).
  const [style, setStyle] = useState(/** @type {any} */ (null));

  useEffect(() => {
    let live = true;
    (staffOf ? loadStaff() : loadAll())
      .then((loaded) => live && setData(loaded))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt, staffOf]);
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  // MEH-3964: an open tab picks up a new order; the layout's badge and
  // «(N) » title prefix follow through ORDERS_CHANGED_EVENT, as replace() does.
  const fresh = useCallback((/** @type {any[]} */ orders) => {
    setData((/** @type {any} */ old) => (old ? { ...old, orders } : old));
    window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
  }, []);
  useOrdersLive(data?.orders ?? null, fresh);
  // MEH-4651: read after mount (localStorage), so the server render stays "off".
  const [ring, setRing] = useState(false);
  const [push, setPush] = useState(/** @type {boolean | null} */ (null));
  useEffect(() => {
    const on = isRingOn();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is unknown on the server; one sync after mount keeps hydration equal
    setRing(on);
    if (!on) return undefined;
    // After a reload the browser holds audio until her next tap on the page:
    // the first tap anywhere unlocks it, so the chime is not silent.
    // Only these count as a gesture (pointerdown does not on a tablet), and
    // the listener stays until the context really runs.
    const UNLOCK_EVENTS = ["click", "touchend", "keydown"];
    const stop = () => UNLOCK_EVENTS.forEach((e) => window.removeEventListener(e, unlock));
    const unlock = () => {
      unlockOrderRing().then((running) => {
        if (running) stop();
      });
    };
    UNLOCK_EVENTS.forEach((e) => window.addEventListener(e, unlock));
    return stop;
  }, []);
  const toggleRing = () => {
    const next = !ring;
    // This click is the gesture the browser wants; the sample chime plays
    // once the context runs.
    const unlocked = unlockOrderRing();
    setRingOn(next);
    setRing(next);
    if (next) unlocked.then((running) => running && playOrderRing());
  };

  if (data && data.settings === null) notFound();
  // Until ordering is set up the settings are the first thing to do, so they
  // start open; after, closed (isSetUp). Decided at load only (loadAll), so
  // saving never snaps a card shut under her hand.
  const setUp = Boolean(data?.setUp);
  // MEH-4467: the board holds closed orders too, so empty is «no order yet»:
  // nothing to sort or search, and before setup no month to sum up.
  const noOrders = data?.orders?.length === 0;
  // MEH-4464: «הזמנות» holds group buys and bags too, so a business that
  // sells through those opens on its list, not on the site-ordering setup.
  const raw = data?.tools;
  const hasTools = Boolean(raw && raw.groupBuys.length + raw.bagsToday.length + raw.bagsHistory.length);
  // MEH-4375: which tab is open. Staff get no tabs (the orders only).
  const tabs = useOrdersSection(Boolean(data?.settings), setUp || hasTools);
  // MEH-4011: only her tap fills the cards; the category suggestion is a
  // «מומלץ» mark and nothing else (auto-confirm never turns on from a guess).
  const shownStyle = style;
  const folded = setUp && !draft && !style;
  const replace = (/** @type {any} */ updated) => {
    window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
    return setData((/** @type {any} */ old) => ({
      ...old,
      orders: withChangedOrder(old.orders, updated),
    }));
  };

  const waits = Boolean(data?.orders?.some((/** @type {any} */ o) => o.status === "pending"));

  // MEH-3752: the one-time setup helpers, beside the cards they fill. A draft
  // or an answer opens those cards.
  const fillRow = data?.settings && (
    <SettingRow key="fill" icon={PencilSimpleLine} title={t("style.title")} state={t("style.row_state")} open={!setUp} data-testid="order-fill">
      <OrderStyleQuestion picked={shownStyle?.id ?? styleOf(data.settings, data.windows)} suggested={data.suggested?.id ?? null} onPick={setStyle} filled={Boolean(shownStyle)} />
      <FormFillBox form="order_setup" title={t("fill.title")} intro={t("fill.intro")} onDraft={(next) => setDraft({ ...next })} />
    </SettingRow>
  );
  const setupCards = data?.settings && (
    <SettingRows title={t("rows.taking")} data-testid="orders-rows-taking">
      {/* Before setup the answer that fills the rest comes first. */}
      {!setUp && fillRow}
      <OrderSettingsCard key="settings" settings={data.settings} onSaved={(settings) => setData({ ...data, settings, pageTerms: afterNotice(data.pageTerms, data.settings, settings) })} collapsed={folded} draft={draft} style={shownStyle} page={data.pageTerms} reportDirty={reportDirty} />
      <OrderWindowsCard key="windows" windows={data.windows} deliveryPriced={data.deliveryPriced} pickupPoints={data.pickupPoints} deliveryZones={data.deliveryZones} timeMode={data.settings.time_mode} orderWindow={data.orderWindow} collapsed={folded} onSaved={(saved) => setWindowsCount(saved.length)} draft={draft} style={shownStyle} reportDirty={reportDirty} />
      {setUp && fillRow}
    </SettingRows>
  );

  // MEH-4651: the sound while this page is open; MEH-4650: Web Push to this phone.
  const alertSwitches = (
    <>
      <div className="flex items-center gap-3" data-testid="orders-ring-row">
        <Switch checked={ring} onClick={toggleRing} aria-labelledby="orders-ring-label" data-testid="orders-ring-toggle" />
        <span id="orders-ring-label" className="text-sm text-text">{t("ring_toggle")}</span>
      </div>
      <OrdersPushRow onState={setPush} />
    </>
  );
  const alertState = [
    t(ring ? "rows.ring_on" : "rows.ring_off"),
    push === null ? null : t(push ? "rows.push_on" : "rows.push_off"),
  ].filter(Boolean).join(" ");

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6" data-testid="orders-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        {/* Sapir 01/01/2027: the page's one action in its title row, as on the
            other tool screens. MEH-4200: an order she took by phone, WhatsApp
            or at the stall goes on the same list; before ordering is set up
            the form has no slot to offer. Outlined while an order waits, so
            «לאשר» is the one filled button on the screen. */}
        {!staffOf && setUp && (
          <Link href="/producer/dashboard/orders/new" className={buttonLook(waits ? "outlined" : "primary", "sm")} data-testid="manual-order-add">
            <Plus size={18} aria-hidden="true" />
            {t("manual_add")}
          </Link>
        )}
      </div>
      {/* MEH-3816 (design sweep #27): the owner's two alert switches live in
          «הגדרות», as Shopify and Wolt Merchant keep alerts out of the order
          list; on a phone they pushed the tabs and the list below the fold.
          Staff have no tabs, so theirs stay here. */}
      {staffOf && alertSwitches}
      {staffOf && (
        <div className="flex flex-wrap items-center gap-x-3">
          <p data-testid="orders-staff-note" className="text-sm text-fg-muted">{t("staff_note", { name: staffOf.name })}</p>
          {/* MEH-4242: the server route existed with no button. */}
          <StaffLeave name={staffOf.name} />
        </div>
      )}
      {failed && (
        <div className="space-y-2">
          <InlineMessage tone="error">{t("load_error")}</InlineMessage>
          <Button variant="outlined" size="sm" onClick={retry}>{t("retry")}</Button>
        </div>
      )}
      {!data && !failed && <Skeleton count={3} testId="orders-loading" />}
      {data?.staff && (
        <>
          <OrdersWaiting orders={data.orders} onChanged={replace}>
            {/* Daily stock (27/11): the week's «מה להכין», above the lists. */}
            <OrderPrepList orders={data.orders} initial={data.prep} onChanged={replace} />
            <OrdersBoard orders={data.orders} onChanged={replace} tools={toolLists(data.tools)} handOver />
          </OrdersWaiting>
        </>
      )}
      {data?.settings && tabs.section && (
        <>
          {/* Before setup «מה חסר» is the guide, so it stays above the tabs;
              a step opens the tab its card is in (onGo). */}
          <OrderSetupChecklist
            settings={data.settings}
            windowsCount={windowsCount ?? data.windows.length}
            orderableCount={products?.orderable ?? data.products?.filter((/** @type {any} */ p) => p.is_orderable).length ?? null}
            hasProducts={Boolean(products?.total ?? data.products?.length)}
            onGo={tabs.go}
          />
          <OrdersSectionTabs current={tabs.section} onChange={tabs.select} />
          <SectionPanel value="orders" current={tabs.section}>
            {/* Right after an add its notice comes before everything, the
                waiting orders too: it answers what she just did. */}
            <ManualOrderAdded orders={data.orders} />
            <OrdersWaiting orders={data.orders} onChanged={replace} payLink={data.payLink}>
              {/* Daily stock (27/11): the week's «מה להכין», above the lists. */}
              <OrderPrepList orders={data.orders} initial={data.prep} onChanged={replace} />
              {/* Refs MEH-3962: the lists, or the orders by day / week / month. */}
              <OrdersViewSwitch orders={data.orders} onChanged={replace} payLink={data.payLink} tools={toolLists(data.tools)} bare={noOrders} canPractice={setUp && !staffOf} />
              {/* Refs MEH-3962: «סיכום החודש» — the owner's cost, never staff's.
                  Selling only group buys or bags: the orders file alone. */}
              {!staffOf && <OrderMonthCard filesOnly={!setUp && noOrders} />}
            </OrdersWaiting>
          </SectionPanel>
          <SectionPanel value="products" current={tabs.section}>
            {/* MEH-3216 gaps: «אזל כרגע» and the daily switches. */}
            <OrderProductsCard setUp={setUp} initial={data.products} onChange={countProducts} onError={noProducts} draft={draft} />
            {/* MEH-3931: «מה יש השבוע», once ordering is set up; a link to an
                off ordering would open a page that takes no orders. */}
            {setUp && <OrderWeekShareCard business={data.business} refresh={productsSeen} />}
          </SectionPanel>
          <SectionPanel value="settings" current={tabs.section}>
            <div className="flex flex-wrap items-center gap-x-5" data-testid="orders-settings-links">
              {/* MEH-3746: the order form as a buyer sees it, before ordering is on. */}
              <ToolGuideLink
                href="/producer/dashboard/orders/preview"
                label={<><Eye size={16} aria-hidden="true" />{t("preview_link")}</>}
                testId="orders-preview-link"
              />
              {/* MEH-3981: how ordering works, in plain words (/join/orders). */}
              <ToolGuideLink href={ORDERS_GUIDE_PATH} testId="orders-guide-link" />
            </div>
            {setupCards}
            {!staffOf && (
              <SettingRows title={t("rows.alerts")} data-testid="orders-rows-alerts">
                <SettingRow icon={Bell} title={t("rows.new_order")} state={alertState} data-testid="orders-alerts">{alertSwitches}</SettingRow>
                {/* MEH-4432: it reads its list only once «הגדרות» is open, so
                    the orders page load gains no request. */}
                <OrderDestinationsCard active={tabs.section === "settings"} groups={orderGroups({ windows: data.windows, points: data.pickupPoints, ships: data.settings.shipping_enabled })} />
                {/* Refs MEH-3962: her orders in her own calendar app. */}
                {setUp && <OrderCalendarFeedCard />}
              </SettingRows>
            )}
          </SectionPanel>
          <SectionPanel value="messages" current={tabs.section}>
            {/* MEH-4034: «מה הלקוחות מקבלים» — closed; read on first open. */}
            <OrderCustomerMessagesCard />
            {/* MEH-4573: the greeting to paste into WhatsApp Business, with
                the order link; only once ordering is set up. */}
            {setUp && <WhatsAppGreetingCard business={data.business} />}
          </SectionPanel>
          <SectionPanel value="customers" current={tabs.section}>
            {/* MEH-3561: who ordered and who came back, with a CSV download.
                MEH-4464 (Sapir 8/12): a tab of its own, as Shopify and Square
                keep customers apart from orders. */}
            <OrderCustomersCard />
          </SectionPanel>
        </>
      )}
    </div>
  );
}
