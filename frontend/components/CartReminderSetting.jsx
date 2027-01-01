// @ts-check
"use client";

/**
 * Module:   CartReminderSetting
 * Purpose:  The «מייל פרסומת על הזמנה שלא שלחתם» switch on /settings → profile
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

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";

import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import Switch from "@/components/ui/Switch";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { trackEvent } from "@/lib/analytics";
import { errorMessage } from "@/lib/errors";
import { SkeletonBlock } from "@/components/Skeleton";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import SHARED from "@/lib/server-constants.json";
import { useUserApi } from "@/lib/use-api";

// The key of the wording below: the server records only what this page showed.
const WORDING = SHARED.cart_reminder_consent_versions.settings;

export default function CartReminderSetting() {
  const t = useTranslations("settings.profile.cart_reminder");
  const { user } = /** @type {any} */ (useAuth());
  const verified = user?.email_verified !== false;
  const tError = useTranslations("error");
  const { data, error, isValidating, mutate } = useUserApi("/users/me/cart-reminder");
  const [failed, setFailed] = useState("");
  // MEH-4467: a second tap while the first is out would send «on» and «off» at
  // once, and whichever the server ends with is not what the switch shows.
  const sending = useRef(false);
  const on = Boolean(data?.on);
  const readFailed = Boolean(error) && !data && !isValidating;

  const toggle = () => {
    if (sending.current) return;
    sending.current = true;
    const next = !on;
    setFailed("");
    mutate({ on: next }, { revalidate: false });
    (next ? api.put(`/users/me/cart-reminder?wording=${WORDING}`).then(() => trackEvent("cart_reminder_ticked", { place: "settings" })) : api.delete("/users/me/cart-reminder")).catch((err) => {
      mutate({ on }, { revalidate: false });
      setFailed(err?.response?.status === 409 ? errorMessage(err, tError) : t("error"));
    }).finally(() => {
      sending.current = false;
    });
  };

  return (
    <Card as="section" padding="xl" data-testid="settings-cart-reminder">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Heading level={2} size={3} variant="sans" className="mb-1" id="cart-reminder-heading">
            {t("heading")}
          </Heading>
          <p className="text-sm text-fg-muted">{verified ? `${t("body")} ${t("limits")}` : t("needs_verified")}</p>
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
          !readFailed && <SkeletonBlock className="h-6 w-11 shrink-0 rounded-full" />
        )}
      </div>
      {readFailed && (
        <ListLoadError
          message={errorMessage(error, tError)}
          onRetry={() => mutate()}
          testId="cart-reminder-load-error"
          className="py-3"
        />
      )}
      {failed && <InlineMessage tone="error" className="mt-3">{failed}</InlineMessage>}
    </Card>
  );
}
