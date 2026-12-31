// @ts-check
"use client";

// Refs MEH-4069: stop the «איך היה?» email (the link at its foot, and
// its one-click header lands here too).

import { useTranslations } from "next-intl";
import EmailLinkUnsubscribe from "@/components/EmailLinkUnsubscribe";

// The weekly summary's own landing already words these; reused, not copied.
const SHARED = new Set(["loading", "cta_home"]);

/**
 * The landing itself is components/EmailLinkUnsubscribe.jsx (MEH-3464).
 *
 * @param {{ token: string }} props
 */
export default function ReviewRequestsUnsubscribe({ token }) {
  const tReview = useTranslations("review_request_unsubscribe");
  const tWeekly = useTranslations("weekly_summary_unsubscribe");
  /** @param {string} key */
  const t = (key) => (SHARED.has(key) ? tWeekly(key) : tReview(key));
  return (
    <EmailLinkUnsubscribe
      token={token}
      t={t}
      endpoint="/review-requests/unsubscribe"
      retryTestid="review-requests-unsubscribe-retry"
    />
  );
}
