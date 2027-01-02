// @ts-check
"use client";

/**
 * Module:   admin/EmailStops
 * Purpose:  MEH-4069 — on /admin/emails: for each email nobody waits for (a
 *           review request, a cart, a holiday), how many left in 30 days, how
 *           many people stopped it and how many marked it as spam.
 * Does NOT: fetch, or show a person or a percentage (few customers yet, so a
 *           share would jump with every one of them).
 * Related:  backend/app/services/email_stops.py (what is counted).
 * History:  MEH-4069 (creation)
 */

import { useTranslations } from "next-intl";
import DataTable from "@/components/ui/DataTable";
import SectionHeading from "@/components/ui/SectionHeading";
import WhatsThis from "@/components/WhatsThis";
import { EMAIL_STOP_KINDS } from "@/lib/server-lists";

// While the counts load: the same table with empty cells, so the search under
// it does not jump down when they arrive.
const WAITING = EMAIL_STOP_KINDS.map((kind) => ({
  kind, sent: "\u00A0", stopped: "\u00A0", spam: "\u00A0",
}));
const COLUMNS = ["kind", "sent", "stopped", "spam"];

/** @typedef {{ kind: string, sent: number, stopped: number | null, spam: number }} StopRow */

/** @param {{ rows: StopRow[] | null, loading: boolean }} props */
export default function EmailStops({ rows: counted, loading }) {
  const t = useTranslations("admin.emails.stops");
  const rows = loading ? WAITING : counted;
  if (!rows?.length) return null;
  return (
    <section aria-labelledby="email-stops-title" aria-busy={loading} className="space-y-3">
      <div>
        <SectionHeading id="email-stops-title" size="tool">{t("title")}</SectionHeading>
        <WhatsThis content={t("note")} label={t("title")} testId="whats-this-email-stops" />
      </div>
      <DataTable columns={COLUMNS.map((column) => t(`columns.${column}`))}>
        <tbody>
          {rows.map((row) => (
            <tr key={row.kind}>
              <td className="px-4 py-3 font-medium" data-cell="primary">{t(`kinds.${row.kind}`)}</td>
              <td className="px-4 py-3 tabular-nums" data-label={t("columns.sent")}>{row.sent}</td>
              <td className="px-4 py-3 tabular-nums" data-label={t(`columns.${COLUMNS[2]}`)}>{row.stopped ?? t("not_counted")}</td>
              <td className="px-4 py-3 tabular-nums" data-label={t(`columns.${COLUMNS[3]}`)}>{row.spam}</td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </section>
  );
}
