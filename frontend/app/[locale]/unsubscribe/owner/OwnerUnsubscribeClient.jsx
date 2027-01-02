// @ts-check
"use client";

/**
 * Notifications audit 10/12: stop one category of owner emails (tips,
 * business-info reminders, new-review alerts) from the link at the end of
 * the email. Purpose: the landing of /unsubscribe/owner.
 */

import { useTranslations } from "next-intl";
import EmailLinkUnsubscribe from "@/components/EmailLinkUnsubscribe";

// The categories a business can stop (backend services/owner_email_prefs.py
// KINDS). `kind` in the address only picks the heading; what is stopped is
// read from the signed token on the server.
const KINDS = new Set(["tips", "info_reminders", "customer_activity", "order_reminders"]);
// The weekly summary's own landing already words these; reused, not copied.
const SHARED = new Set(["loading", "error_title", "cta_home"]);

/**
 * Notifications audit 10/12/2026: stop one category of owner emails.
 * REUSES: unsubscribe/weekly/UnsubscribeClient.jsx (components/EmailLinkUnsubscribe).
 *
 * @param {{ token: string, kind: string }} props
 */
export default function OwnerUnsubscribeClient({ token, kind }) {
  const tOwner = useTranslations("owner_email_unsubscribe");
  const tWeekly = useTranslations("weekly_summary_unsubscribe");
  /** @param {string} key */
  const tt = (key) => {
    if (SHARED.has(key)) return tWeekly(key);
    if (key !== "success_title") return tOwner(key);
    return KINDS.has(kind) ? tOwner(`title_${kind}`) : tOwner("success_title");
  };
  return (
    <EmailLinkUnsubscribe
      token={token}
      t={tt}
      endpoint="/owner-emails/unsubscribe"
      retryTestid="owner-unsubscribe-retry"
    />
  );
}
