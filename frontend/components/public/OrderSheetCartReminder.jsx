// @ts-check
"use client";

/**
 * Module:   OrderSheetCartReminder
 * Purpose:  The opt-in to one reminder email about an order she started and
 *           did not send (Refs MEH-4069), in the order sheet of a signed-in
 *           buyer whose email is verified.
 * Touches:  GET / PUT / DELETE /users/me/cart-reminder (saved at the tick, not
 *           with the order: the box is for the order she may not send).
 * Does NOT: send or schedule anything (backend services/cart_reminder.py).
 *           Hidden from a guest, an unverified address, and once the reminder
 *           is already on (switched off in /settings or from the email).
 * States:   loading → nothing · on already → nothing · off → the box ·
 *           ticked → stays shown, ticked · a failed save → the box goes back
 *           and an error line shows.
 * Related:  components/public/OrderSheet.jsx, components/CartReminderSetting.jsx
 * History:  Refs MEH-4069 (creation, 14/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import api from "@/lib/api";
import { useOptionalAuth } from "@/lib/auth-context";
import { useApi } from "@/lib/use-api";

export const CART_REMINDER_PATH = "/users/me/cart-reminder";

export default function OrderSheetCartReminder() {
  const t = useTranslations("producer.detail.order_sheet");
  const user = /** @type {any} */ (useOptionalAuth())?.user ?? null;
  const verified = Boolean(user) && user.email_verified !== false;
  // useApi, not useUserApi: the order sheet also renders without the
  // AuthProvider (useOptionalAuth); a guest never sends the read.
  const { data } = useApi(verified ? CART_REMINDER_PATH : null, { dedupingInterval: 0 });
  const [checked, setChecked] = useState(/** @type {boolean | null} */ (null));
  const [failed, setFailed] = useState(false);
  // Shown only while the server says off; a tick here keeps it on screen.
  if (!verified || !data || (data.on && checked === null)) return null;

  /** @param {boolean} on */
  const change = (on) => {
    setChecked(on);
    setFailed(false);
    (on ? api.put(CART_REMINDER_PATH) : api.delete(CART_REMINDER_PATH)).catch(() => {
      setChecked(!on);
      setFailed(true);
    });
  };

  return (
    <div className="space-y-1">
      <Checkbox
        className="flex items-start gap-2 text-sm text-text"
        checked={checked ?? false}
        onChange={(e) => change(e.target.checked)}
        data-testid="order-sheet-cart-reminder"
      >
        {t("cart_reminder_label")}
      </Checkbox>
      <p className="text-xs text-fg-muted ps-7">{t("cart_reminder_hint")}</p>
      {failed && <InlineMessage tone="error">{t("cart_reminder_error")}</InlineMessage>}
    </div>
  );
}
