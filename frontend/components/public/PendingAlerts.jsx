// @ts-check
"use client";
/**
 * Module:   PendingAlerts
 * Purpose:  Back from the sign-in: finishes the «לעדכן אותי» a guest tapped on
 *           a sold-out product or on a full order time, and says so. Before
 *           this she came back to the page, saw the same button and had to
 *           find it and tap again (MEH-4467).
 * Touches:  PUT /products/{id}/restock-request (askRestock) and
 *           PUT /producers/{id}/slot-alert, once, only when an ask is kept.
 * Does NOT: render anything. The full time sits in the order window, which is
 *           closed when she is back, so this lives on the page.
 * Related:  lib/pending-action.js, components/public/RestockControl.jsx,
 *           components/public/OrderSheetSlotAlert.jsx
 * History:  MEH-4467 (24/12/2026)
 */
import { useEffect } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { isUnverifiedEmailError, refusalText } from "@/lib/errors";
import { RESTOCK_INTENT, SLOT_ALERT_INTENT, consumePendingAction } from "@/lib/pending-action";
import { askRestock } from "@/lib/restock-requests";
import { showToast } from "@/lib/toast";
import { showVerifyEmailToast } from "@/lib/verify-email-toast";

/** @param {{ producerId: string, userId?: string | null }} props userId: null while signed out. */
export default function PendingAlerts({ producerId, userId = null }) {
  const t = useTranslations("restock");
  const tRoot = useTranslations();
  const tSheet = useTranslations("producer.detail.order_sheet");

  useEffect(() => {
    if (!userId || !producerId) return;
    /** @param {Promise<unknown>} asked @param {string} done */
    const say = (asked, done) => asked.then(
      () => showToast.success(done),
      (err) => (isUnverifiedEmailError(err) ? showVerifyEmailToast(t("needs_verified"), tRoot) : showToast.error(refusalText(err) ?? t("error"))),
    );
    // One-shot reads: a second run of this effect finds nothing.
    const restock = consumePendingAction(RESTOCK_INTENT, producerId);
    if (restock?.data?.productId) say(askRestock(producerId, restock.data.productId), t("waiting"));
    const slot = consumePendingAction(SLOT_ALERT_INTENT, producerId);
    if (slot?.data) say(api.put(`/producers/${producerId}/slot-alert`, slot.data), tSheet("slot_alert_waiting"));
  }, [userId, producerId, t, tRoot, tSheet]);

  return null;
}
