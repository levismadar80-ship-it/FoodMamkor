// @ts-check
"use client";

/**
 * Module:   NotLiveNote
 * Purpose:  The line above an owner's events or recipes that says why the site
 *           does not show them yet: her business is not approved, was returned,
 *           or is paused. Each status has the sentence that is true for it.
 * Does NOT: decide what the site shows (services/offer_supply.py), or appear
 *           for an approved business, an unknown status or a signed-out visitor.
 * Related:  dashboard/events/page.js, dashboard/events/new/page.js,
 *           dashboard/recipes/page.js.
 * History:  MEH-3753 (the events list); MEH-4467 (one owner, recipes and the
 *           new-event form added).
 */

import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";
import Notice from "@/components/ui/Notice";
import { useAuth } from "@/lib/auth-context";

/** @type {Record<string, string>} */
const KEY_OF_STATUS = {
  draft: "pending_note",
  pending: "pending_note",
  rejected: "rejected_note",
  inactive: "inactive_note",
};

/** @param {{ namespace: string, testId: string }} props  `namespace` holds the three sentences */
export default function NotLiveNote({ namespace, testId }) {
  const t = useTranslations(namespace);
  const { user } = useAuth();
  const key = KEY_OF_STATUS[user?.producer_status ?? ""];
  if (!key) return null;
  return (
    <Notice as="p" tone="warning" data-testid={testId} role="status" className="mb-4">
      {t.rich(key, {
        contact: (chunks) => <Link href="/contact?topic=business" className="font-semibold">{chunks}</Link>,
      })}
    </Notice>
  );
}
