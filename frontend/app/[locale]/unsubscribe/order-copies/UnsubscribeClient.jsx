// @ts-check
"use client";

// MEH-4429: stop a business's order copies to this inbox (the link in
// every order copy email to an extra destination).

import { useTranslations } from "next-intl";
import EmailLinkUnsubscribe from "@/components/EmailLinkUnsubscribe";

/**
 * MEH-4429: stop a business's order copies to this inbox. The landing itself
 * is components/EmailLinkUnsubscribe.jsx (MEH-3464). No success CTA: the
 * reader is a staff inbox, not the business's owner, so there is no screen
 * of theirs to send them to.
 *
 * @param {{ token: string }} props
 */
export default function OrderCopiesUnsubscribe({ token }) {
  const t = useTranslations("order_copies_unsubscribe");
  return (
    <EmailLinkUnsubscribe
      token={token}
      t={t}
      endpoint="/order-destinations/unsubscribe"
      retryTestid="order-copies-unsubscribe-retry"
    />
  );
}
