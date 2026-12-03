// @ts-check
"use client";

/**
 * Module:   ManualOrderAdded
 * Purpose:  Right after the owner adds an order she took by phone or
 *           WhatsApp (MEH-4200): «ההזמנה נוספה לרשימה», and the
 *           ready message with the order page's link: «שליחה בוואטסאפ» to
 *           that customer, or «העתקת ההודעה» (ShareMessageActions).
 * Touches:  reads and then clears `#added=<id>&t=<token>` (lib/order-sheet.js
 *           addOwnerOrder puts it there). Sends nothing: the owner sends the
 *           WhatsApp from her own phone, if she wants to.
 * Does NOT: show an order that is not on the loaded list (a reload after the
 *           hash was cleared shows nothing).
 * Related:  lib/order-sheet.js addOwnerOrder, OrderCard.jsx («נוספה ידנית»)
 * History:  MEH-4200 (creation).
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import InlineMessage from "@/components/ui/InlineMessage";
import ShareMessageActions from "@/components/ShareMessageActions";

/**
 * The id and token the add left in the hash, or null.
 * @param {string} hash
 */
export function readAdded(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const id = params.get("added");
  const token = params.get("t");
  return id && token ? { id, token } : null;
}

/** @param {{ orders: any[] | null | undefined }} props */
export default function ManualOrderAdded({ orders }) {
  const t = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  // Read once, on the first client render. The list loads after it, so the
  // server render and the first client render are both empty (no mismatch).
  const [added] = useState(() => (typeof window === "undefined" ? null : readAdded(window.location.hash)));
  useEffect(() => {
    // The token stays out of the address bar (a shared screenshot, history).
    if (added) window.history.replaceState(null, "", window.location.pathname + window.location.search);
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
