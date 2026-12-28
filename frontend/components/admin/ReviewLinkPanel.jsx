// @ts-check
"use client";

/**
 * Module:   ReviewLinkPanel
 * Purpose:  On an APPROVED business's admin edit page, mint the business's
 *           «request a review» link so the admin can send it to the owner
 *           ready-made (MEH-4026) — the same link the owner gets from
 *           RequestReviewCard on her dashboard.
 * Touches:  POST /admin/producers/{id}/review-link
 *           (backend admin_review_link.py) — a fresh 30-day token per click,
 *           no DB write.
 * Does NOT: send the link (the admin pastes it into WhatsApp herself), or
 *           build it — services/review_invite.py does, for both routes.
 * Related:  components/admin/DraftPreviewLinkPanel.jsx (the shape this copies) ·
 *           components/producer/RequestReviewCard.jsx (the owner's side).
 * History:  MEH-4026 (creation).
 */

import { useTranslations } from "next-intl";
import api from "@/lib/api";
import AdminLinkPanel from "@/components/admin/AdminLinkPanel";

// MEH-4026: only the title and intro are this panel's own words. The rest
// («יצירת קישור», copy, copied, expires, error…) are the claim panel's
// generic link-panel strings, read from its namespace rather than copied
// (messages-hygiene-guard.sh fails a copied string).
const OWN_KEYS = new Set(["title", "intro"]);

export default function ReviewLinkPanel({ producerId }) {
  const own = useTranslations("admin.producers.review_link");
  const shared = useTranslations("admin.producers.claim");
  /** @param {string} key @param {object} [values] */
  const translate = (key, values) =>
    OWN_KEYS.has(key) ? own(key, values) : shared(key, values);
  return (
    <AdminLinkPanel
      mint={() => api.post(`/admin/producers/${producerId}/review-link`)}
      t={translate}
      testid="review-link"
    />
  );
}
