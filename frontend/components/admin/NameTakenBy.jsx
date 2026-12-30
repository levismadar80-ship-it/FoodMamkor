// @ts-check
/**
 * Module:   NameTakenBy
 * Purpose:  On a waiting name request, the other businesses that already have
 *           the requested name, or when nobody has it, one close to it. Each is
 *           a link to its edit page. Admin only.
 * Does NOT: decide what is close (services/producer_duplicates.py
 *           names_are_close) or stop an approval: the admin decides.
 * Related:  app/[locale]/admin/name-change-requests/page.js · AdminMatchLine.jsx
 *           (a business that shares a phone or an email, with its owner).
 * History:  MEH-1872 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";

const SHOWN = 3;

/**
 * @param {{ businesses?: { id: string, name: string, status: string, same: boolean }[] }} props
 */
export default function NameTakenBy({ businesses = [] }) {
  const t = useTranslations("admin.name_change_requests");
  const tMore = useTranslations("admin.producers.form.duplicate");
  const tStatus = useTranslations("admin.producers.status_label");
  if (!businesses.length) return null;
  const taken = businesses.filter((b) => b.same);
  const listed = taken.length ? taken : businesses;
  const more = listed.length - SHOWN;
  return (
    <div data-testid="name-taken-by">
      <p className="text-sm font-semibold text-fg-muted mb-1">
        {taken.length ? t("taken_label") : t("similar_label")}
      </p>
      <ul className="space-y-1 text-sm text-text">
        {listed.slice(0, SHOWN).map((b) => (
          <li key={b.id}>
            <Link href={`/admin/producers/${b.id}/edit`} className="tap-area font-medium underline">
              {b.name}
            </Link>
            {tStatus.has(b.status) && <span className="text-muted"> · {tStatus(b.status)}</span>}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-sm text-muted">{tMore("more", { count: more })}</p>}
    </div>
  );
}
