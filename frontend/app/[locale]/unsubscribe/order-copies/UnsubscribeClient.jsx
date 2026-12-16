// @ts-check
"use client";

// MEH-4429: stop a business's order copies to this inbox (the link in
// every order copy email to an extra destination).

import { useTranslations } from "next-intl";
import EmailLinkUnsubscribe from "@/components/EmailLinkUnsubscribe";

// The weekly summary's own landing already words these; reused, not copied.
const SHARED = new Set(["loading", "error_body", "cta_home"]);

/**
 * MEH-4429: stop a business's order copies to this inbox. The landing itself
 * is components/EmailLinkUnsubscribe.jsx (MEH-3464). No success CTA: the
 * reader is a staff inbox, not the business's owner, so there is no screen
 * of theirs to send them to.
 *
 * @param {{ token: string }} props
 */
export default function OrderCopiesUnsubscribe({ token }) {
  const tCopies = useTranslations("order_copies_unsubscribe");
  const tWeekly = useTranslations("weekly_summary_unsubscribe");
  /** @param {string} key */
  const t = (key) => (SHARED.has(key) ? tWeekly(key) : tCopies(key));
  return (
    <EmailLinkUnsubscribe
      token={token}
      t={t}
      endpoint="/order-destinations/unsubscribe"
      retryTestid="order-copies-unsubscribe-retry"
    />
  );
}
