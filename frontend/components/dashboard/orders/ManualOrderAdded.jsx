// @ts-check
"use client";

/**
 * Module:   ManualOrderAdded
 * Purpose:  Right after the owner adds an order she took by phone or
 *           WhatsApp (MEH-4200): «ההזמנה נוספה לרשימה», and the
 *           ready message with the order page's link: «שליחה בוואטסאפ» to
 *           that customer, or «העתקת ההודעה» (ShareMessageActions).
 * Touches:  reads the order lib/added-order.js holds (addOwnerOrder puts it
 *           there) and forgets it once the notice leaves the screen. Sends
 *           nothing: the owner sends the WhatsApp from her own phone.
 * Does NOT: show an order that is not on the loaded list, or anything after
 *           a reload.
 * Related:  lib/added-order.js, lib/order-sheet.js addOwnerOrder,
 *           OrderCard.jsx («נוספה ידנית»)
 * History:  MEH-4200 (creation).
 */

import { useEffect, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";

import InlineMessage from "@/components/ui/InlineMessage";
import ShareMessageActions from "@/components/ShareMessageActions";
import {
  forgetAddedOrderSoon,
  keepAddedOrder,
  peekAddedOrder,
  subscribeAddedOrder,
} from "@/lib/added-order";

const NONE_ON_SERVER = () => null;

/** @param {{ orders: any[] | null | undefined }} props */
export default function ManualOrderAdded({ orders }) {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  // An external store, not state read once: the tab may be a kept page shown
  // again, whose state was set before the add.
  const added = useSyncExternalStore(subscribeAddedOrder, peekAddedOrder, NONE_ON_SERVER);
  useEffect(() => {
    if (!added) return undefined;
    keepAddedOrder();
    return forgetAddedOrderSoon;
  }, [added]);
  const order = added && orders?.find((o) => o.id === added.id);
  if (!added || !order) return null;
  const link = `${window.location.origin}/${locale}/order/${order.id}#t=${encodeURIComponent(added.token)}`;
  const text = t("manual_link_text", { name: order.customer_name, link });
  return (
    <InlineMessage as="div" tone="success" variant="box" className="space-y-3 rounded-md px-4 py-3" data-testid="manual-order-added">
      <p>{t("manual_added")}</p>
      <ShareMessageActions text={text} phone={order.customer_phone} testIdPrefix="manual-order" />
    </InlineMessage>
  );
}
