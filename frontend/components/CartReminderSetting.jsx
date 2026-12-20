// @ts-check
"use client";

/**
 * Module:   CartReminderSetting
 * Purpose:  The «תזכורת על הזמנה שלא נשלחה» switch on /settings → profile
 *           (Refs MEH-4069): the one place to turn the cart reminder on or off
 *           without starting an order.
 * Touches:  GET / PUT / DELETE /users/me/cart-reminder.
 * Does NOT: send anything (backend services/cart_reminder.py).
 * States:   loading → reserved line · off / on → the switch · an unverified
 *           address → the switch is off and disabled with its reason · a
 *           failed save → the switch goes back and an error line shows.
 * Related:  components/public/OrderSheetCartReminder.jsx (the same opt-in in
 *           the order sheet)
 * History:  Refs MEH-4069 (creation, 14/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Switch from "@/components/ui/Switch";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonBlock } from "@/components/Skeleton";
import Heading from "@/components/ui/Heading";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useUserApi } from "@/lib/use-api";

export default function CartReminderSetting() {
  const t = useTranslations("settings.profile.cart_reminder");
  // One sentence for a failed save, shared with the order sheet's box.
  const tSheet = useTranslations("producer.detail.order_sheet");
  const { user } = /** @type {any} */ (useAuth());
  const verified = user?.email_verified !== false;
  const { data, mutate } = useUserApi("/users/me/cart-reminder");
  const [failed, setFailed] = useState(false);
  const on = Boolean(data?.on);

  const toggle = () => {
    const next = !on;
    setFailed(false);
    mutate({ on: next }, { revalidate: false });
    (next ? api.put("/users/me/cart-reminder") : api.delete("/users/me/cart-reminder")).catch(() => {
      mutate({ on }, { revalidate: false });
      setFailed(true);
    });
  };

  return (
    <section className="bg-surface border border-border rounded-lg p-6" data-testid="settings-cart-reminder">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Heading level={2} variant="sans" id="cart-reminder-heading" className="!text-base mb-1">{t("heading")}</Heading>
          <p className="text-sm text-fg-muted">{verified ? t("body") : t("needs_verified")}</p>
        </div>
        {data ? (
          <Switch
            checked={on && verified}
            disabled={!verified}
            onClick={toggle}
            aria-labelledby="cart-reminder-heading"
            data-testid="settings-cart-reminder-switch"
          />
        ) : (
          <SkeletonBlock className="h-6 w-11 rounded-full" />
        )}
      </div>
      {failed && <InlineMessage tone="error" className="mt-3">{tSheet("cart_reminder_error")}</InlineMessage>}
    </section>
  );
}
