// @ts-check
"use client";

/**
 * Module:   OrderThanks
 * Purpose:  MEH-4867 — on the buyer's page of an order she received, one tap
 *           that sends the business a private thank-you, and the line that
 *           replaces the button once it was sent. While she can also review,
 *           both stand in one row under one line that tells them apart
 *           (Sapir 27/12). The line asks «איך היה?» and not «אהבתם?»: a review
 *           is never asked for from happy customers only.
 * Does NOT: decide which orders can be thanked (`can_thank`, backend
 *           services/product_order_thanks.py), publish anything, or send the
 *           request itself — OrderStatusClient's `run` does, one at a time.
 * Related:  ./OrderStatusClient.jsx, lib/buyer-order.js (thankBusiness).
 * History:  MEH-4867 (creation, 26/12/2026).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { focusIt } from "./OrderAnswer";

/** @param {{ order: any, busy: boolean, error?: string | null, review?: import("react").ReactNode, onThank: () => Promise<boolean> }} props */
export default function OrderThanks({ order, busy, error = null, review = null, onThank }) {
  const t = useTranslations("order_status.thanks");
  const [sentNow, setSentNow] = useState(false);
  if (order.thanked) {
    return (
      // The button it replaces held the focus.
      <InlineMessage tone="success" size="inherit" ref={sentNow ? focusIt : null} tabIndex={-1} data-testid="order-thanks-sent">
        {t("sent")}
      </InlineMessage>
    );
  }
  if (!order.can_thank) return null;
  const send = async () => {
    if (await onThank()) setSentNow(true);
  };
  return (
    <div className="space-y-3" data-testid="order-thanks">
      <p id="order-thanks-ask" className="text-text">{t(review ? "ask_both" : "ask")}</p>
      <ActionRow>
        {review}
        <Button variant="outlined" busy={busy} onClick={send} aria-describedby="order-thanks-ask" data-testid="order-thanks-send">
          {t("send")}
        </Button>
      </ActionRow>
      {/* Here, not under the item list: on a phone that is off the screen. */}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
