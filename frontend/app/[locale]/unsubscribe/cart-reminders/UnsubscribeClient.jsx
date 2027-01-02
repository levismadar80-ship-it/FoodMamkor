// @ts-check
"use client";

// Refs MEH-4069: turn off the cart reminder email (the link at the foot of
// every reminder, and its one-click header lands here too).

import { useTranslations } from "next-intl";
import EmailLinkUnsubscribe from "@/components/EmailLinkUnsubscribe";

// The weekly summary's own landing already words these; reused, not copied.
const SHARED = new Set(["loading", "cta_home"]);

/**
 * The landing itself is components/EmailLinkUnsubscribe.jsx (MEH-3464).
 *
 * @param {{ token: string }} props
 */
export default function CartRemindersUnsubscribe({ token }) {
  const tCart = useTranslations("cart_reminder_unsubscribe");
  const tWeekly = useTranslations("weekly_summary_unsubscribe");
  /** @param {string} key */
  const t = (key) => (SHARED.has(key) ? tWeekly(key) : tCart(key));
  return (
    <EmailLinkUnsubscribe
      token={token}
      t={t}
      endpoint="/cart-reminders/unsubscribe"
      successCta={{ href: "/settings?tab=emails", labelKey: "cta_settings" }}
      retryTestid="cart-reminders-unsubscribe-retry"
    />
  );
}
