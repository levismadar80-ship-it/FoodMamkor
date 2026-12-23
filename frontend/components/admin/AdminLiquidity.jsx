// @ts-check
/**
 * Module:   AdminLiquidity
 * Purpose:  The admin analytics card «פניות לבתי העסק השבוע»: per live
 *           business, page views and contacts in the last 7 days next to the
 *           7 days before, and whether it has an owner account. Fewest
 *           contacts first, so the businesses that get no demand are on top.
 * Does NOT: count. Numbers come from `GET /admin/analytics/liquidity`
 *           (backend/app/services/admin_liquidity.py), which reuses the
 *           owner dashboard's counting rules.
 * History:  MEH-4553 (creation). 20/12, refs MEH-2109: the week before is
 *           named under each number instead of in brackets.
 */
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import Heading from "@/components/ui/Heading";
import { SkeletonTable } from "@/components/Skeleton";

/** @typedef {{ id: string, name: string, city: string, has_owner: boolean, views: number, views_prev: number, contacts: number, contacts_prev: number }} Row */

/** @param {{ now: number, prev: number }} props */
function Pair({ now, prev }) {
  // Refs MEH-2109 (20/12): «13 (12)» did not say what the brackets were.
  // The week before now sits under the number, named.
  const t = useTranslations("admin.analytics");
  return (
    <span>
      {now}{" "}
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
    "dashboard.producer.analytics.kpi.views",
    "admin.analytics.liquidity_col_contacts",
    "admin.analytics.liquidity_col_owner",
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-fg-muted text-xs">
            {cols.map((col) => <th key={col} className="px-3 py-2 text-start font-medium">{t(col)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-border" data-testid="liquidity-row">
              <td className="px-3 py-2" data-label={t(cols[0])}><bdi>{r.name}</bdi></td>
              <td className="px-3 py-2 text-fg-muted" data-label={t(cols[1])}>{r.city || "—"}</td>
              <td className="px-3 py-2" data-label={t(cols[2])}><Pair now={r.views} prev={r.views_prev} /></td>
              <td className="px-3 py-2 font-semibold" data-label={t(cols[3])}><Pair now={r.contacts} prev={r.contacts_prev} /></td>
              <td className="px-3 py-2" data-label={t(cols[4])}>{t(r.has_owner ? "admin.analytics.liquidity_owner_yes" : "admin.analytics.liquidity_owner_no")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** @param {{ data: any, failed: boolean }} props */
function LiquidityBody({ data, failed }) {
  const t = useTranslations("admin");
  if (failed) return <p className="text-sm text-muted">{t("common.error_loading")}</p>;
  // One row per live business, so the table is taller than the screen: rows
  // that fill it while loading keep the cards below from jumping (CLS 0.5).
  if (!data) return <SkeletonTable rows={12} cols={5} label={t("common.loading")} />;
  const rows = /** @type {Row[]} */ (data.rows || []);
  if (rows.length === 0) return <p className="text-sm text-muted">{t("analytics.liquidity_empty")}</p>;
  const tot = data.totals;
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
      <LiquidityTable rows={rows} />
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
