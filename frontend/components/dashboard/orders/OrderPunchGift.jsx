// @ts-check
"use client";

/**
 * Module:   OrderPunchGift
 * Purpose:  On the business's order card: this customer filled her
 *           «כרטיסייה», here is the gift, and a button that says it was
 *           handed over (with an undo for a mis-tap).
 * Touches:  POST /producers/me/product-orders/{id}/punch-gift (lib/punch-card.js).
 * Does NOT: show a card that is not full: the business has nothing to do
 *           about it here. Does NOT call `onChanged` with the answer for
 *           another order: the mark sits on the order that FILLED the card,
 *           which is usually an earlier one than the order on screen.
 * Related:  backend/app/services/product_order_punch.py owner_card
 * History:  Sapir 26/12/2026 (the Shopify comparison, item 4).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Gift } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { isolate } from "@/lib/bidi";
import { detailToMessage } from "@/lib/errors";
import { markPunchGift } from "@/lib/punch-card";

// The customer is about to stand at the counter. On an order already handed
// over only the one that filled the card asks, or every past order would.
const ASKS_IN = new Set(["confirmed", "ready"]);

/** @param {any} order @returns {string | null} the order to mark, when a gift waits */
function giftToGive(order) {
  const gift = order.punch_card?.gift_order_id ?? null;
  return gift && (ASKS_IN.has(order.status) || gift === order.id) ? gift : null;
}

/** @param {{ order: any, onChanged: (order: any) => void }} props */
export default function OrderPunchGift({ order, onChanged }) {
  const t = useTranslations("dashboard.producer.punch_card.order");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const tRescue = useTranslations("rescue.dashboard");
  // The order marked from this card, so it can be taken back until a reload.
  const [marked, setMarked] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const done = marked ?? (order.punch_gift_at ? order.id : null);
  const waiting = done ? null : giftToGive(order);
  // An older mark cannot be undone: a later card was closed after it.
  const canUndo = marked !== null || order.punch_card?.last_gift_order_id === order.id;
  if (!done && !waiting) return null;

  const press = async (/** @type {string} */ id, /** @type {boolean} */ given) => {
    setBusy(true);
    setError("");
    try {
      const saved = await markPunchGift(id, given);
      setMarked(given ? id : null);
      if (id === order.id) onChanged({ ...order, punch_gift_at: saved.punch_gift_at, punch_card: saved.punch_card });
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="order-punch-gift">
      {waiting && (
        <p className="flex items-start gap-2 text-sm font-medium text-text">
          <Gift size={18} aria-hidden="true" className="shrink-0 mt-0.5 text-primary" />
          <span className="min-w-0 break-words">{t("due", { reward: isolate(order.punch_card.reward) })}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
        {done ? (
          <>
            <span className="text-sm font-medium text-primary" data-testid="punch-gift-given">{`✓ ${t("given")}`}</span>
            {canUndo && (
              <Button variant="text" size="sm" loading={busy} onClick={() => press(done, false)} data-testid="punch-gift-undo">
                {tRescue("unmark_paid")}
              </Button>
            )}
          </>
        ) : (
          <Button variant="outlined" size="sm" loading={busy} onClick={() => press(/** @type {string} */ (waiting), true)} data-testid="punch-gift-mark">
            {t("mark")}
          </Button>
        )}
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </div>
  );
}
