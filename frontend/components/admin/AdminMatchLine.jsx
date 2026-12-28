// @ts-check
/**
 * Module:   AdminMatchLine
 * Purpose:  One line about another business that shares a phone, email,
 *           Instagram, website or Facebook with this one: a link to its edit
 *           page, its status, «no owner» or the owner's email, and why it
 *           matched. Admin only.
 * Does NOT: decide what matches (services/business_identity.py) or offer any
 *           action; the caller puts its own controls beside it.
 * Related:  AdminDuplicateMatches.jsx (create form) · AdminIdentityMatchesPanel.jsx
 *           (edit page) · app/[locale]/admin/producers/AdminDraftTwin.jsx (reason labels).
 * History:  MEH-3885 (moved out of AdminDuplicateMatches, rule of two, MEH-3612).
 */
"use client";

import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";

/**
 * @param {{ match: { id: string, name: string, status?: string | null,
 *   owner_email?: string | null, reasons: string[] } }} props
 */
export default function AdminMatchLine({ match }) {
  const t = useTranslations("admin.producers.form.duplicate");
  const tReason = useTranslations("admin.producers.table.draft_twin.reasons");
  const tStatus = useTranslations("admin.producers.status_label");
  const parts = [
    match.status && tStatus.has(match.status) ? tStatus(match.status) : null,
    match.owner_email ? null : t("no_owner"),
    match.reasons.filter((r) => tReason.has(r)).map((r) => tReason(r)).join(", "),
  ].filter(Boolean);
  return (
    <span className="text-sm">
      <Link href={`/admin/producers/${match.id}/edit`} className="tap-area font-medium underline">
        {match.name || t("open")}
      </Link>
      <span className="text-muted">
        {" · "}
        {parts.join(" · ")}
        {match.owner_email && (
          <>
            {" · "}
            {t("owner_prefix")} <bdi dir="ltr">{match.owner_email}</bdi>
          </>
        )}
      </span>
    </span>
  );
}
