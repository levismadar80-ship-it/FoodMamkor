// @ts-check
"use client";

/**
 * Module:   OrdersIntroCard
 * Purpose:  «חדש: הזמנות מראש מהחנות שלכם» — tells a business that on-site
 *           ordering exists and takes it to the «הזמנות» tab. Shown once, on
 *           the dashboard home, until she closes it, taps through, or turns
 *           ordering on. Copy approved word for word by Sapir 19/11.
 * Touches:  GET /producers/me/order-settings (404 = ordering off on this
 *           server → no card) · window.localStorage (the close).
 * Does NOT: decide the home slot's order — page.js does: welcome → first
 *           moment → this → «חדש במהמקור». Renders `fallback` whenever it
 *           has nothing to say, so the slot never goes empty because of it.
 * History:  MEH-3216 (creation) · MEH-3981 (link to /join/orders)
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Basket } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { loadSettings } from "@/lib/product-orders";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import Pressable from "@/components/ui/Pressable";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

export const ORDERS_INTRO_KEY = "mehamakor.orders_intro_closed";
const ORDERS_HREF = "/producer/dashboard/orders";

function wasClosed() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the screen it feeds renders only after the client has auth, so nothing server-painted changes (measured 0 on the dashboard, MEH-3858)
    return window.localStorage.getItem(ORDERS_INTRO_KEY) === "1";
  } catch {
    return false;
  }
}

function close() {
  try {
    window.localStorage.setItem(ORDERS_INTRO_KEY, "1");
  } catch {
    // Private mode: the card comes back next visit, nothing breaks.
  }
}

/**
 * `settings`: the answer of GET /producers/me/order-settings when the parent
 * already read it (MEH-3817: the dashboard home reads it before its first
 * paint, so the card is decided in that paint instead of being inserted above
 * the cards a moment later). `{ ok: true, value }` or `{ ok: false }`. Left
 * out, the card reads it itself.
 * @param {{ fallback?: import("react").ReactNode, settings?: { ok: boolean, value?: any } }} props
 */
export default function OrdersIntroCard({ fallback = null, settings }) {
  const t = useTranslations("dashboard.producer.orders.intro");
  const tGuide = useTranslations("join");
  const [show, setShow] = useState(
    /** @type {boolean | null} */ (
      settings === undefined ? null : !wasClosed() && settings.ok && Boolean(settings.value) && !settings.value?.enabled
    ),
  );
  useEffect(() => {
    if (settings !== undefined) return undefined;
    let live = true;
    // Closed before: no request, the same answer as "nothing to say".
    (wasClosed() ? Promise.resolve(null) : loadSettings())
      .then((settings) => live && setShow(Boolean(settings) && !settings?.enabled))
      .catch(() => live && setShow(false));
    return () => {
      live = false;
    };
    // Read once: a `settings` that arrives later is the parent's first-paint
    // answer, already used by the initial state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (show === null) return null;
  if (!show) return <>{fallback}</>;
  const dismiss = () => {
    close();
    setShow(false);
  };
  return (
    <Card as="section" tone="highlight" data-testid="orders-intro-card" aria-labelledby="orders-intro-heading" className="mb-6 space-y-2">
      <Heading level={2} size={4} id="orders-intro-heading" className="flex items-center gap-2">
        <Basket size={20} aria-hidden="true" className="shrink-0 text-primary" />
        {t("title")}
      </Heading>
      <p className="text-sm text-text">{t("body")}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          href={ORDERS_HREF}
          onClick={close}
          data-testid="orders-intro-cta"
          className="min-h-touch w-full sm:w-auto inline-flex items-center justify-center rounded-full px-4 bg-primary text-background text-sm font-medium hover:bg-primary-dark transition focus-ring"
        >
          {t("cta")}
        </Link>
        {/* MEH-3981: the explainer page, for a business that wants to read first. */}
        <Link href={ORDERS_GUIDE_PATH} data-testid="orders-intro-guide" className="min-h-touch inline-flex items-center px-2 rounded text-sm font-medium text-action-primary underline underline-offset-4 hover:no-underline focus-ring">
          {tGuide("guide_link")}
        </Link>
        <Pressable type="button" onClick={dismiss} data-testid="orders-intro-later" className="min-h-touch inline-flex items-center px-2 rounded text-sm text-fg-muted hover:text-text focus-ring">
          {t("later")}
        </Pressable>
      </div>
    </Card>
  );
}
