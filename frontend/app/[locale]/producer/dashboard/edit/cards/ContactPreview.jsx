"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/ContactPreview
 * Purpose:  Show the owner, while she edits «ערוצי קשר», the business page's
 *           contact card exactly as customers will see it: the big primary
 *           button and the channel circles, from the UNSAVED form.
 * Does NOT: decide anything about the card: it renders the public ContactCard
 *           itself, so the preview cannot drift from the page. Nothing in it
 *           acts: `inert` keeps every link out of reach (no WhatsApp, no
 *           dialler, no click counted), and preview mode stops the circles.
 * Related:  ./ContactChannelsCard.jsx (the one caller) ·
 *           app/[locale]/producer/[id]/components/ContactCard.jsx ·
 *           lib/preview-mode.js.
 * History:  MEH-3999 (creation; Ariel Power could not tell what each field did) ·
 *           MEH-3999 follow-up (a switch that shows the page with site orders,
 *           MEH-4001's «להזמנה», and a link to turn them on; Sapir 29/11) ·
 *           MEH-1522 (`inert: ""` was dropped by the React 19 the site ships,
 *           so the preview was clickable; now INERT_PRESENT, lib/inert-attr.js).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import Switch from "@/components/ui/Switch";
import { loadSettings } from "@/lib/product-orders";
import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { INERT_PRESENT } from "@/lib/inert-attr";

const ORDERS_HREF = "/producer/dashboard/orders";

/**
 * Whether this server takes site orders at all: the same read the dashboard
 * tab makes (GET /producers/me/order-settings, 404 = off → null). Any failure
 * reads as "off", so the preview never offers what the server would refuse.
 */
function useSiteOrdersAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let live = true;
    loadSettings()
      .then((settings) => live && setAvailable(settings !== null))
      .catch(() => live && setAvailable(false));
    return () => {
      live = false;
    };
  }, []);
  return available;
}

/**
 * The switch and the link under the preview — only for a business that does
 * not take orders yet, on a server that has them. The switch needs a product:
 * with none, the page has nothing to order (takesSiteOrdersFirst), so it would
 * change nothing.
 * @param {{ on: boolean, onToggle: () => void, hasProducts: boolean }} props
 */
function OrdersTry({ on, onToggle, hasProducts }) {
  const t = useTranslations("dashboard.producer.contact_channels");
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3" data-testid="contact-preview-orders">
      {hasProducts && (
        <div className="flex items-center justify-between gap-3">
          <span id="contact-preview-orders-label" className="text-sm text-text">
            {t("preview_orders_toggle")}
          </span>
          <Switch checked={on} onClick={onToggle} aria-labelledby="contact-preview-orders-label" data-testid="contact-preview-orders-switch" />
        </div>
      )}
      <Link
        href={ORDERS_HREF}
        data-testid="contact-preview-orders-link"
        className="min-h-touch inline-flex items-center rounded text-sm font-medium text-action-primary underline underline-offset-4 hover:no-underline focus-ring"
      >
        {t("preview_orders_link")}
      </Link>
    </div>
  );
}

/**
 * The producer the card is drawn from. `takesSiteOrdersFirst` reads only the
 * length of `products`, so the live count wins: a product added in this visit
 * gets one stand-in, and the last one deleted empties the list.
 * @param {Record<string, any>} producer @param {boolean} ordersOn @param {number} count
 */
function previewProducer(producer, ordersOn, count) {
  const takes = ordersOn || Boolean(producer?.takes_site_orders);
  let products = producer?.products ?? [];
  if (count === 0) products = [];
  else if (products.length === 0) products = [{ id: "preview" }];
  // MEH-4261: the switch is a look at the page with ordering on; otherwise the
  // owner read's own answer, so the preview matches her public page.
  const slotOpen = ordersOn || Boolean(producer?.order_slot_open);
  return { ...producer, takes_site_orders: takes, order_slot_open: slotOpen, products };
}

/** @param {{ producer: Record<string, any>, productsCount?: number | null }} props */
export default function ContactPreview({ producer, productsCount = null }) {
  const t = useTranslations("dashboard.producer.contact_channels");
  const available = useSiteOrdersAvailable();
  const [tryOrders, setTryOrders] = useState(false);
  const count = productsCount ?? producer?.products?.length ?? 0;
  // An organizer has no orders tab (use-orders-tab.js), so nothing to offer.
  const offerTry = available && producer?.kind !== "organizer" && !producer?.takes_site_orders;
  const shown = previewProducer(producer, offerTry && tryOrders, count);
  return (
    <section
      aria-labelledby="contact-preview-heading"
      className="mb-5 rounded-lg border border-border bg-background p-3"
      data-testid="contact-preview"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p id="contact-preview-heading" className="text-sm font-medium text-text">
          {t("preview_heading")}
        </p>
        <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-fg-muted">{t("preview_live")}</span>
      </div>
      {/* MEH-3999: inert — a look, not a working button. MEH-1522: the value
          comes from lib/inert-attr.js, the one that React 19 renders. */}
      <div inert={INERT_PRESENT}>
        <PreviewModeProvider>
          <ContactCard producer={shown} />
        </PreviewModeProvider>
      </div>
      <p className="mt-2 text-xs text-fg-muted">{t("preview_note")}</p>
      {offerTry && (
        <OrdersTry on={tryOrders} onToggle={() => setTryOrders((v) => !v)} hasProducts={count > 0} />
      )}
    </section>
  );
}
