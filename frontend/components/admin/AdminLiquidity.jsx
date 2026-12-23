// @ts-check
/**
 * Module:   AdminLiquidity
 * Purpose:  The admin analytics card «פניות לבתי העסק השבוע»: per live
 *           business, page views and contacts in the last 7 days next to the
 *           7 days before, and whether it has an owner account. Most
 *           contacts first; the businesses where nothing happened in both
 *           weeks are one closed line under the table (Sapir 23/12).
 * Does NOT: count. Numbers come from `GET /admin/analytics/liquidity`
 *           (backend/app/services/admin_liquidity.py), which reuses the
 *           owner dashboard's counting rules and sorts fewest first; the
 *           order on screen is set here.
 * History:  MEH-4553 (creation). 20/12, refs MEH-2109: the week before is
 *           named under each number instead of in brackets.
 */
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { CaretDown } from "@phosphor-icons/react";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { SkeletonTable } from "@/components/Skeleton";
import { collator } from "@/lib/intl-cache";
import { PAGE_ROWS } from "@/lib/use-paged";
import Heading from "@/components/ui/Heading";

/** @typedef {{ id: string, name: string, city: string, has_owner: boolean, views: number, views_prev: number, contacts: number, contacts_prev: number }} Row */

/** @param {Row} r */
const isActive = (r) => r.contacts + r.contacts_prev + r.views + r.views_prev > 0;

/** @param {Row} a @param {Row} b */
const mostContactsFirst = (a, b) =>
  b.contacts - a.contacts || b.views - a.views || collator("he").compare(a.name, b.name);

/** @param {{ now: number, prev: number, words: string }} props */
function Pair({ now, prev, words }) {
  // Refs MEH-2109 (20/12): «13 (12)» did not say what the brackets were.
  // The week before now sits under the number, named. A phone has no column
  // heading, so the number carries its word there («6 פניות»).
  const t = useTranslations("admin.analytics");
  return (
    <span>
      <span className="max-md:hidden">{now}</span>
      <span className="font-semibold text-sm text-text md:hidden">{words}</span>{" "}
      <span className="block text-xs font-normal text-fg-muted">{t("liquidity_prev", { count: prev })}</span>
    </span>
  );
}

/** @param {{ rows: Row[] }} props */
function LiquidityTable({ rows }) {
  // Full keys: «בית עסק» and «צפיות» reuse the strings other screens already have.
  const t = useTranslations();
  const cols = [
    "admin.kashrut.columns.producer",
    "admin.analytics.liquidity_col_city",
    "admin.analytics.liquidity_col_contacts",
    "dashboard.producer.analytics.kpi.views",
    "admin.analytics.liquidity_col_owner",
  ];
  return (
    <div className="overflow-x-auto">
      <table className="table-stack--compact w-full text-sm max-md:[&_tbody_tr]:px-0">
        <thead>
          <tr className="text-fg-muted text-xs">
            {cols.map((col) => <th key={col} className="px-3 py-2 text-start font-medium">{t(col)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border" data-testid="liquidity-row">
              <td className="px-3 py-2 max-md:font-semibold" data-cell="primary"><bdi>{r.name}</bdi></td>
              <td className="px-3 py-2 text-fg-muted" data-label={t(cols[1])} data-line="first" data-empty={r.city ? undefined : ""}>{r.city || "—"}</td>
              <td className="px-3 py-2 font-semibold" data-label={t(cols[2])} data-line="half">
                <Pair now={r.contacts} prev={r.contacts_prev} words={t("admin.analytics.liquidity_contacts", { count: r.contacts })} />
              </td>
              <td className="px-3 py-2" data-label={t(cols[3])} data-line="half">
                <Pair now={r.views} prev={r.views_prev} words={t("admin.analytics.liquidity_views", { count: r.views })} />
              </td>
              {/* A phone says it only when there is no owner account. */}
              <td className="px-3 py-2" data-label={t(cols[4])} data-line="first" data-empty={r.has_owner ? "" : undefined}>
                <span className="max-md:hidden">{t(r.has_owner ? "admin.analytics.liquidity_owner_yes" : "admin.analytics.liquidity_owner_no")}</span>
                {!r.has_owner && <span className="md:hidden">{t("admin.analytics.liquidity_no_owner")}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The businesses with four zeros: one closed line, names and cities inside.
 * @param {{ rows: Row[] }} props */
function QuietBusinesses({ rows }) {
  const t = useTranslations("admin.analytics");
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group mt-6 rounded-md border border-border px-3"
      data-testid="liquidity-quiet"
      onToggle={(e) => setOpen(/** @type {HTMLDetailsElement} */ (e.currentTarget).open)}
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {t("liquidity_quiet", { count: rows.length })}
        <CaretDown size={16} aria-hidden="true" className="shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      {open && (
        <AdminPagedList rows={rows}>
          {(shown) => (
            <ul className="divide-y divide-border border-t border-border text-sm">
              {shown.map((r) => (
                <li key={r.id} className="flex justify-between gap-3 py-2.5 md:justify-start" data-testid="liquidity-quiet-row">
                  <bdi className="min-w-0 break-words md:w-64">{r.name}</bdi>
                  <span className="shrink-0 text-fg-muted">{r.city}</span>
                </li>
              ))}
            </ul>
          )}
        </AdminPagedList>
      )}
    </details>
  );
}

/** @param {{ data: any, failed: boolean }} props */
function LiquidityBody({ data, failed }) {
  const t = useTranslations("admin");
  if (failed) return <p className="text-sm text-muted">{t("common.error_loading")}</p>;
  // As tall as a full page of rows, so the cards below do not jump when it lands.
  if (!data) return <SkeletonTable rows={PAGE_ROWS} cols={5} className="min-h-[80vh]" label={t("common.loading")} testId="liquidity-loading" />;
  const rows = /** @type {Row[]} */ (data.rows || []);
  if (rows.length === 0) return <p className="text-sm text-muted">{t("analytics.liquidity_empty")}</p>;
  const tot = data.totals;
  const active = rows.filter(isActive).sort(mostContactsFirst);
  const quiet = rows.filter((r) => !isActive(r));
  return (
    <>
      <p className="text-sm mb-3" data-testid="liquidity-summary">
        {t("analytics.liquidity_summary", {
          contacts: tot.contacts,
          prev: tot.contacts_prev,
          none: tot.no_contacts,
          noOwner: tot.no_owner,
        })}
      </p>
      {active.length === 0 ? (
        <p className="text-sm text-muted">{t("analytics.liquidity_none_active")}</p>
      ) : (
        <AdminPagedList rows={active}>{(shown) => <LiquidityTable rows={shown} />}</AdminPagedList>
      )}
      {quiet.length > 0 && <QuietBusinesses rows={quiet} />}
    </>
  );
}

export default function AdminLiquidity() {
  const t = useTranslations("admin");
  const [data, setData] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .get("/admin/analytics/liquidity")
      .then((r) => setData(r.data))
      .catch(() => setFailed(true));
  }, []);

  return (
    <section className="bg-surface border border-border rounded-md p-5" data-testid="admin-liquidity">
      <Heading level={2} size={4} variant="sans">{t("analytics.liquidity_title")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("analytics.liquidity_hint")}</p>
      <LiquidityBody data={data} failed={failed} />
    </section>
  );
}
