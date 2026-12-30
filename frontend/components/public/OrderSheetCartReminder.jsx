// @ts-check
"use client";

/**
 * Module:   OrderSheetCartReminder
 * Purpose:  The opt-in to one reminder email about an order she started and
 *           did not send (Refs MEH-4069), in the order sheet and on /cart,
 *           for a signed-in buyer whose email is verified.
 * Touches:  GET / PUT / DELETE /users/me/cart-reminder (saved at the tick, not
 *           with the order: the box is for the order she may not send), then
 *           the carts she has now (lib/saved-cart-server.js): the server keeps
 *           carts only with her consent, so those in hand were not sent yet.
 * Does NOT: send or schedule anything (backend services/cart_reminder.py).
 *           Hidden from a guest, an unverified address, and once the reminder
 *           is already on (switched off in /settings or from the email).
 * States:   loading → nothing · on already → nothing · off → the box ·
 *           ticked → stays shown, ticked · a failed save → the box goes back
 *           and an error line shows.
 * Related:  components/public/OrderSheet.jsx, app/[locale]/cart/CartClient.jsx, components/CartReminderSetting.jsx
 * History:  Refs MEH-4069 (creation, 14/12/2026; /cart 30/12/2026)
 */

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import { trackEvent } from "@/lib/analytics";
import api from "@/lib/api";
import { useOptionalAuth } from "@/lib/auth-context";
import { errorMessage } from "@/lib/errors";
import { mirrorCart } from "@/lib/saved-cart-server";
import SHARED from "@/lib/server-constants.json";
import { useApi } from "@/lib/use-api";

// The reminder is about a cart changed in the last two days (backend
// services/cart_reminder.py TOO_OLD), so an older one on /cart is not sent.
const TWO_DAYS_MS = 48 * 60 * 60 * 1000;
const CART_REMINDER_PATH = "/users/me/cart-reminder";
// The key of the wording below: the server records only what this page showed.
const WORDING = SHARED.cart_reminder_consent_versions.order_sheet;

/**
 * The same box and wording in both places, so one consent version.
 * @param {{ carts: { producerId: string, picks: Record<string, number>, at?: number }[], place: "order_sheet" | "cart" }} props
 */
export default function OrderSheetCartReminder({ carts, place }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tError = useTranslations("error");
  const user = /** @type {any} */ (useOptionalAuth())?.user ?? null;
  const verified = Boolean(user) && user.email_verified !== false;
  // useApi, not useUserApi: the order sheet also renders without the
  // AuthProvider (useOptionalAuth); a guest never sends the read.
  const { data } = useApi(verified ? CART_REMINDER_PATH : null, { dedupingInterval: 0 });
  const [checked, setChecked] = useState(/** @type {boolean | null} */ (null));
  const [failed, setFailed] = useState("");
  const sending = useRef(false); // MEH-4467: one change at a time, as in CartReminderSetting.jsx
  // Shown only while the server says off; a tick here keeps it on screen.
  if (!verified || !data || (data.on && checked === null)) return null;

  /** @param {boolean} on */
  const change = (on) => {
    if (sending.current) return;
    sending.current = true;
    setChecked(on);
    setFailed("");
    const call = on
      ? api.put(`${CART_REMINDER_PATH}?wording=${WORDING}`).then(() => {
        const since = Date.now() - TWO_DAYS_MS;
        carts.filter(({ at }) => at === undefined || at > since).forEach(({ producerId, picks }) => mirrorCart(producerId, picks));
        trackEvent("cart_reminder_ticked", { place });
      })
      : api.delete(CART_REMINDER_PATH);
    call.catch((err) => {
      setChecked(!on);
      setFailed(err?.response?.status === 409 ? errorMessage(err, tError) : t("cart_reminder_error"));
    }).finally(() => {
      sending.current = false;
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
      {failed && <InlineMessage tone="error">{failed}</InlineMessage>}
    </div>
  );
}
