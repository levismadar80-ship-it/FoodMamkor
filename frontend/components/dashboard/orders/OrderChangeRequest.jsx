// @ts-check
"use client";

/**
 * Module:   OrderChangeRequest
 * Purpose:  On the order card: the customer asks to move an approved order to
 *           another time or address, with the two answers. The order changes
 *           only on «לאשר את השינוי».
 * Touches:  lib/order-ask-change.js answerChange.
 * Does NOT: tell the customer: the server does, either way.
 * Related:  OrderCard.jsx (draws it), OrdersBoard.jsx («מבקשים שינוי»),
 *           app/[locale]/order/[id]/OrderAskChange.jsx (the customer's side)
 * History:  MEH-4467 (creation; Sapir 29/12/2026)
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import { surfaceLook } from "@/components/ui/surface-look";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { showToast } from "@/lib/toast";
import { addressLine } from "@/lib/address-line";
import { isolate } from "@/lib/bidi";
import { detailToMessage } from "@/lib/errors";
import { answerChange, requestedTime } from "@/lib/order-ask-change";

/** @param {{ order: any, onChanged: (order: any) => void }} props */
export default function OrderChangeRequest({ order, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.change_request");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const locale = useLocale();
  const [busy, setBusy] = useState(/** @type {"yes" | "no" | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const asked = order.change_request;
  if (!asked) return null;
  const answer = async (/** @type {boolean} */ accept) => {
    if (busy) return;
    setBusy(accept ? "yes" : "no");
    setError(null);
    try {
      const answered = await answerChange(order, accept);
      // The block goes with the answer, so a line says what happened.
      showToast.success(t(accept ? "accepted" : "declined"));
      onChanged(answered);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed"));
    }
    setBusy(null);
  };
  const time = requestedTime(order, asked, locale);
  return (
    <div className={`${surfaceLook("warning", "row", "none")} space-y-3 p-3 text-sm text-text`} data-testid="order-change-request">
      <div className="space-y-1">
        <p className="font-semibold text-warning-800">{t("title")}</p>
        {time && <p>{t("time", { when: time })}</p>}
        {asked.address && <p className="break-words">{t("address", { address: isolate(addressLine(asked.address, order.delivery_city)) })}</p>}
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <ActionRow>
        {/* Not filled: the card's one filled button is its next step. */}
        <Button size="sm" variant="outlined" onClick={() => answer(true)} loading={busy === "yes"} disabled={busy === "no"} data-testid="order-change-request-yes">{t("accept")}</Button>
        <Button size="sm" variant="outlined" onClick={() => answer(false)} loading={busy === "no"} disabled={busy === "yes"} data-testid="order-change-request-no">{t("decline")}</Button>
      </ActionRow>
      <p className="text-xs text-fg-muted">{t("tells")}</p>
    </div>
  );
}
