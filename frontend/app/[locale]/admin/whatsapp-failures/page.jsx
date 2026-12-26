// @ts-check
"use client";

/**
 * Admin: undelivered outbound WhatsApp messages — MEH-771 Chunk C.
 *
 * Reads GET /admin/whatsapp/failed and lists rows where Meta confirmed
 * the message did NOT reach the recipient (status: 'failed' or
 * 'window_expired'), or that Meta accepted over a day ago with no delivery
 * receipt since ('accepted' — stuck, MEH-2122 Chunk E), in the last 7 days. List-only — no resend / retry
 * actions in this chunk (intentional; see admin_whatsapp.py docstring).
 *
 * Mirrors the table+empty-state shape of /admin/category-requests with
 * no new visual design.
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { SkeletonList } from "@/components/Skeleton";
import WhatsappBlockedSection from "@/components/admin/WhatsappBlockedSection";
import AdminStamp from "@/components/admin/AdminStamp";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { whatsappKindName } from "@/lib/whatsapp-kind";
import DataTable from "@/components/ui/DataTable";
import StatePill from "@/components/ui/StatePill";

// The codes whose meaning is documented (WhatsApp Cloud API error codes); any
// other shows Meta's own words alone.
const KNOWN_REASONS = new Set([131026, 131042, 131047, 131048, 131049, 131050]);

/** Why it did not arrive: our words first, Meta's own line and code small under them.
 * @param {{ code?: number | null, message?: string | null }} props */
function FailureReason({ code, message }) {
  const t = useTranslations("admin.whatsapp_failures");
  const original = [code, message].filter(Boolean).join(" · ");
  if (!original) return <>—</>;
  return (
    <>
      {code && KNOWN_REASONS.has(Number(code)) && <span className="block text-text">{t(`reasons.${code}`)}</span>}
      <bdi dir="ltr" className="block text-2xs text-fg-muted">{original}</bdi>
    </>
  );
}

const STATUS_TONE = {
  failed: "error",
  window_expired: "error",
};

export default function AdminWhatsappFailuresPage() {
  const t = useTranslations("admin");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  // A failed read is an error with a retry, never the empty line: «nothing
  // here» on a queue nobody could read looks like good news.
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    api
      .get("/admin/whatsapp/failed")
      .then((r) => {
        // Anything but a list is a failed read too; it used to break the page.
        if (!Array.isArray(r.data)) throw new Error("not a list");
        setRows(r.data);
      })
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  if (loading) return <SkeletonList count={3} label={t("common.loading_f")} />;

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <PageTitle kind="tool">{t("whatsapp_failures.title")}</PageTitle>
        <p className="text-muted text-sm mt-1">{t("whatsapp_failures.subtitle")}</p>
      </div>

      {/* MEH-2122 Chunk E: a line above the table, only when stuck rows exist.
          Copy approved word for word by Sapir 10/11. */}
      {rows.some((r) => r.status === "accepted") && (
        <p data-testid="whatsapp-stuck-hint" className="text-sm text-fg-muted">
          {t("whatsapp_failures.stuck_hint")}
        </p>
      )}

      {loadFailed ? (
        <AdminLoadError
          testId="whatsapp-failures-load-error"
          message={t("whatsapp_failures.load_error")}
          onRetry={() => {
            setLoadFailed(false);
            setLoading(true);
            load();
          }}
        />
      ) : rows.length === 0 ? (
        <div className="bg-surface border border-border rounded-md p-8 text-center text-fg-muted">
          {t("whatsapp_failures.empty")}
        </div>
      ) : (
        // MEH-2426: -hidden clipped the status / error columns at 375 with no
        // way to reach them. Below md: one card per row (.table-stack).
        <AdminPagedList rows={rows}>
          {(shown) => (
            <DataTable
              columns={[
                t("whatsapp_failures.columns.phone"),
                t("whatsapp_failures.columns.kind"),
                t("whatsapp_failures.columns.status"),
                t("whatsapp_failures.columns.reason"),
                t("whatsapp_failures.columns.sent_at"),
                t("whatsapp_failures.columns.updated_at"),
              ]}
            >
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id}>
                      <td className="px-5 py-3 font-mono text-xs"><span dir="ltr">{row.to_phone}</span></td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.kind")}>{whatsappKindName(t, row.kind)}</td>
                      <td className="px-5 py-3" data-label={t("whatsapp_failures.columns.status")}>
                        <StatePill tone={STATUS_TONE[row.status]}>{t(`whatsapp_failures.status.${row.status}`)}</StatePill>
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.reason")}>
                        <div className="min-w-0"><FailureReason code={row.error_code} message={row.error_message} /></div>
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.sent_at")}>
                        <AdminStamp value={row.created_at} />
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.updated_at")}>
                        <AdminStamp value={row.updated_at} />
                      </td>
                    </tr>
                  ))}
                </tbody>
            </DataTable>
          )}
        </AdminPagedList>
      )}

      {/* MEH-3402 follow-up: staging only — renders nothing when empty. */}
      {!loadFailed && <WhatsappBlockedSection />}
    </div>
  );
}
