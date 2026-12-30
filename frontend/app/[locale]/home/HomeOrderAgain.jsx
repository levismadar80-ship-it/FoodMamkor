// @ts-check
"use client";

/**
 * Module:   HomeOrderAgain
 * Purpose:  The buyer's orders on the home page (MEH-4697, Sapir 16/12):
 *           the «להזמין שוב» shelf under the location buttons, one card per
 *           business she ordered from, and the «הזמנה פעילה» bar pinned to the
 *           bottom of the screen while an order is still running.
 * Does NOT: pick the orders (lib/home-orders.js) or read them
 *           (lib/use-home-orders.js). The cart is filled on the business page
 *           (lib/order-again.js `stashOrderAgain`, read by use-order-cart).
 * Related:  app/[locale]/order/[id]/OrderStatusClient.jsx `OrderAgain` (the
 *           same hand-off from the order page), my-orders/MyOrdersRow.jsx
 *           (the «X ועוד N» line), docs/decisions/ADR-046 (the shelf's place)
 * History:  MEH-4697 (creation)
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import ProductThumb from "@/components/ui/ProductThumb";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import useScrollAffordance, { ScrollArrows } from "@/hooks/useScrollAffordance";
import { trackEvent } from "@/lib/analytics";
import { isolate } from "@/lib/bidi";
import { stashOrderAgain } from "@/lib/order-again";
import { producerPath } from "@/lib/producer-path";
import { dayLabel, handoverOf, rangeEnds } from "@/lib/product-orders";

const CARD = "shrink-0 w-[160px] bg-background border border-border rounded-md overflow-hidden flex flex-col";
const THUMB_PX = 160;
const PLACEHOLDER_CARDS = 3;
// Key + value must match ORDER_AGAIN_HINT_KEY in lib/use-home-orders.js (tested).
export const ORDER_AGAIN_PREPAINT_SCRIPT =
  '(function(s){try{if(localStorage.getItem("token")&&localStorage.getItem("order_again_hint")==="1")s.hidden=false}catch(e){}})(document.currentScript.previousElementSibling)';
const LINK = "shrink-0 whitespace-nowrap text-sm font-medium text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded";

/** «לחם כוסמין ועוד 2», as «ההזמנות שלי» prints it. @param {any[]} items @param {any} t */
function whatLine(items, t) {
  const named = (items ?? []).filter((i) => i?.name?.trim());
  // A blank line still takes its row, so the card keeps the placeholder's height.
  if (!named.length) return "\u00a0";
  const more = named.length - 1;
  return more > 0 ? t("my_orders.items_more", { name: named[0].name.trim(), count: more }) : named[0].name.trim();
}

/** @param {{ order: any }} props */
function OrderAgainCard({ order }) {
  const t = useTranslations();
  const router = useRouter();
  const go = () => {
    // MEH-3794: status and line count only, never the order, business or account.
    trackEvent("order_again_clicked", { status: order.status, lines: order.items.length, from: "home" });
    stashOrderAgain(order.producer_id, order.items);
    router.push(/** @type {string} */ (producerPath({ id: order.producer_id })));
  };
  return (
    <div className={CARD} data-testid="home-order-again-card">
      <ProductThumb src={order.producer_image_url} name={order.producer_name} px={THUMB_PX} className="w-full h-[72px]" decorative />
      <div className="p-2.5 flex flex-col gap-1 flex-1">
        <p className="font-headline-md font-bold text-sm truncate own-direction text-text">{order.producer_name}</p>
        <p className="text-xs truncate text-fg-muted">{whatLine(order.items, t)}</p>
        <Button size="sm" variant="outlined" className="mt-auto self-start" onClick={go} data-testid="home-order-again-button">
          {t("order_again.button")}
        </Button>
      </div>
    </div>
  );
}

/**
 * ADR-046 #4: the «להזמין שוב» shelf. Nothing, and no held space, when she has
 * no finished order; empty card frames while the list loads for a browser
 * whose shelf had cards last visit (`reserve`).
 * @param {{ items: any[], reserve?: boolean, hydrated?: boolean }} props
 */
export function HomeOrderAgainShelf({ items, reserve = false, hydrated = true }) {
  const t = useTranslations();
  // 26/12: the scrollbar is hidden, so a mouse had no way to reach later cards.
  const affordance = useScrollAffordance();
  const { scrollRef } = affordance;
  const placeholder = !items.length && (reserve || !hydrated);
  if (!items.length && !placeholder) return null;
  // Server HTML: hidden; the script after it shows it before the first paint
  // when this browser is signed in and had a shelf last visit.
  const prepaint = placeholder && !hydrated;
  return (
    <>
      <section
        className="max-w-7xl mx-auto px-4 pt-4 pb-1"
        data-testid={placeholder ? "home-order-again-placeholder" : "home-order-again"}
        aria-busy={placeholder || undefined}
        hidden={prepaint || undefined}
        suppressHydrationWarning={prepaint || undefined}
      >
        <div className="flex items-baseline justify-between gap-4 mb-3">
          <SectionHeading>{t("order_again.button")}</SectionHeading>
          <Link href="/my-orders" className={LINK} data-testid="home-order-again-all">{t("home.order_again.all")}</Link>
        </div>
        <div className="relative">
        <ScrollArrows affordance={affordance} />
        <div ref={scrollRef} className="relative flex gap-4 overflow-x-auto pb-2 scrollbar-hide -mx-1 ps-1" data-testid="home-order-again-rail">
          {placeholder
            ? Array.from({ length: PLACEHOLDER_CARDS }, (_, i) => (
                <div key={i} aria-hidden="true" className={`${CARD} skeleton-reveal`}>
                  <SkeletonBlock as="div" tone="brand" className="w-full h-[72px]" />
                  {/* The card's own three rows, invisible: the same height. */}
                  <div className="p-2.5 flex flex-col gap-1">
                    <p className="font-headline-md font-bold text-sm invisible">&nbsp;</p>
                    <p className="text-xs invisible">&nbsp;</p>
                    <div className="min-h-touch" />
                  </div>
                </div>
              ))
            : items.map((o) => <OrderAgainCard key={o.id} order={o} />)}
        </div>
        </div>
      </section>
      {prepaint && <script dangerouslySetInnerHTML={{ __html: ORDER_AGAIN_PREPAINT_SCRIPT }} />}
    </>
  );
}

/** «איסוף ביום שישי 18.12, 12:00–13:00», the order page's own line. @param {any} order @param {any} t @param {string} locale */
function whenLine(order, t, locale) {
  const h = handoverOf(order);
  const day = dayLabel(h.start, locale);
  if (order.fulfilment === "shipping") return t("order_status.when_shipping", { day });
  if (h.open) return t("order_status.when_day", { day });
  const key = order.fulfilment === "delivery" ? "order_status.when_delivery" : "order_status.when_pickup_no_address";
  return t(key, { day, ...rangeEnds(h.start, h.end) });
}

/** Published on <html> while the bar is shown; BackToTop reads it. */
export const BAR_CLEARANCE_VAR = "--active-order-bar-clearance";

/**
 * The «הזמנה פעילה» bar: one running order → its page; more → «ההזמנות שלי».
 * Fixed above the phone's BottomNav and the chat launcher, bottom centre on
 * desktop (Uber Eats / DoorDash keep a running order in view the same way).
 * @param {{ orders: any[] }} props
 */
export function HomeActiveOrderBar({ orders }) {
  const t = useTranslations();
  const locale = useLocale();
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Out of the way at the end of the page, as BackToTop is (MEH-2417): the
  // footer's links and the page's last lines are never under the bar.
  const [footerInView, setFooterInView] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.IntersectionObserver === "undefined") return undefined;
    const footer = document.querySelector("footer[data-site-footer]");
    if (!footer) return undefined;
    const io = new window.IntersectionObserver((entries) => setFooterInView(Boolean(entries.at(-1)?.isIntersecting)));
    io.observe(footer);
    return () => io.disconnect();
  }, []);
  const shown = orders.length > 0 && !footerInView;
  // While shown, publish the room it takes (its height + 12px) as
  // --active-order-bar-clearance on <html>, the --chat-fab-clearance pattern:
  // BackToTop adds it on a phone, so it stacks above the bar instead of
  // covering «לפרטים». Hidden or gone → the var is removed (0).
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!shown || !el) return undefined;
    const write = () => root.style.setProperty(BAR_CLEARANCE_VAR, `${el.offsetHeight + 12}px`);
    write();
    const ro = typeof window.ResizeObserver === "undefined" ? null : new window.ResizeObserver(write);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty(BAR_CLEARANCE_VAR);
    };
  }, [shown]);
  if (!shown) return null;
  const one = orders.length === 1 ? orders[0] : null;
  const statusKey = one ? `my_orders.status.${one.status}` : null;
  const text = one
    ? [t("home.active_order.label"), isolate(one.producer_name), statusKey && t.has(statusKey) ? t(statusKey) : null, whenLine(one, t, locale)]
        .filter(Boolean)
        .join(" · ")
    : t("home.active_order.many", { count: orders.length });
  return (
    // The wrapper is placed and measured (a plain element takes the ref, no
    // forwardRef needed); the link inside is the action, a pill like every
    // action (DESIGN.md § Shapes, ActionShapeGuard).
    <div
      ref={ref}
      // rtl-ok: left-1/2 -translate-x-1/2 is the horizontal-centre idiom.
      // eslint-disable-next-line no-restricted-syntax -- rtl-ok horizontal centre (rtl.md exceptions)
      className="vv-pin fixed z-sticky-bar inset-x-3 bottom-[calc(var(--bottom-nav-clearance,calc(4.5rem+env(safe-area-inset-bottom,0px)))+16px+var(--cookie-banner-h,0px)+var(--chat-fab-clearance,0px))] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[min(680px,calc(100vw-26rem))] md:bottom-[calc(1.5rem+var(--cookie-banner-h,0px))]"
    >
    <Link
      href={one ? `/order/${one.id}` : "/my-orders"}
      data-testid="home-active-order-bar"
      className="flex items-center gap-3 rounded-full bg-primary text-white px-5 py-3 min-h-touch shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary"
    >
      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-current text-green-300 shrink-0" />
      <span className="flex-1 min-w-0 text-sm font-medium line-clamp-2">{text}</span>
      <span className="shrink-0 text-sm font-bold">{t(one ? "home.active_order.details" : "home.active_order.all")}</span>
    </Link>
    </div>
  );
}
