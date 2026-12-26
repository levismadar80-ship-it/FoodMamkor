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
import { useTranslations, useLocale } from "next-intl";
import { formatEventDate } from "@/lib/format-date";
import api from "@/lib/api";
import { SkeletonList } from "@/components/Skeleton";
import WhatsappBlockedSection from "@/components/admin/WhatsappBlockedSection";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { whatsappKindName } from "@/lib/whatsapp-kind";

const STATUS_COLORS = {
  failed: "bg-danger-100 text-danger-800",
  window_expired: "bg-warning-100 text-warning-800",
};

export default function AdminWhatsappFailuresPage() {
  const t = useTranslations("admin");
  const locale = useLocale();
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
            <div className="bg-surface border border-border rounded-md overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-background text-fg-muted text-xs">
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.phone")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.kind")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.status")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.error_code")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.error_message")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.sent_at")}</th>
                    <th className="px-5 py-2 text-start font-medium">{t("whatsapp_failures.columns.updated_at")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id} className="border-t border-border hover:bg-background/50">
                      <td className="px-5 py-3 font-mono text-xs"><span dir="ltr">{row.to_phone}</span></td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.kind")}>{whatsappKindName(t, row.kind)}</td>
                      <td className="px-5 py-3" data-label={t("whatsapp_failures.columns.status")}>
                        <span
                          className={`inline-block whitespace-nowrap text-xs font-medium px-2 py-0.5 rounded-full ${
                            STATUS_COLORS[row.status] || "bg-background-alt text-fg-muted"
                          }`}
                        >
                          {t(`whatsapp_failures.status.${row.status}`)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted font-mono" data-label={t("whatsapp_failures.columns.error_code")}>
                        {row.error_code ?? "—"}
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.error_message")}>
                        <span dir="auto">{row.error_message || "—"}</span>
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.sent_at")}>
                        {row.created_at
                          ? formatEventDate(row.created_at, locale, {
                              day: "numeric",
                              month: "numeric",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
                      </td>
                      <td className="px-5 py-3 text-xs text-fg-muted" data-label={t("whatsapp_failures.columns.updated_at")}>
                        {row.updated_at
                          ? formatEventDate(row.updated_at, locale, {
                              day: "numeric",
                              month: "numeric",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminPagedList>
      )}

      {/* MEH-3402 follow-up: staging only — renders nothing when empty. */}
      {!loadFailed && <WhatsappBlockedSection />}
    </div>
  );
}
