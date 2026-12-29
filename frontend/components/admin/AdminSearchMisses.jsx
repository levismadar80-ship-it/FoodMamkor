// @ts-check
/**
 * Module:   AdminSearchMisses
 * Purpose:  The admin analytics card «חיפושים שלא מצאו כלום»: what people
 *           searched on the results page and got zero businesses for, last
 *           30 days, most frequent first. Tells Sapir which words the search
 *           does not know and which businesses to recruit; the towns chosen in
 *           those searches (MEH-4872) tell her where.
 * Does NOT: fetch. The rows come from `GET /admin/analytics` (`search_misses`,
 *           backend/app/services/admin_dashboard.py), read by the page.
 * History:  MEH-4098 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";

/** @param {{ rows?: Array<{ query: string, count: number, cities?: Array<{ city: string, count: number }> }> }} props */
export default function AdminSearchMisses({ rows = [] }) {
  const t = useTranslations("admin.analytics");
  return (
    <Card padding="lg">
      <Heading level={2} size={4} variant="sans">{t("search_misses")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("search_misses_hint")}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t("search_misses_empty")}</p>
      ) : (
        <ol className="space-y-1.5 text-sm">
          {rows.map((r) => (
            <li key={r.query} className="flex justify-between gap-3 border-b border-border pb-1.5">
              <div className="min-w-0">
                <bdi className="break-words">{r.query}</bdi>
                {(r.cities?.length ?? 0) > 0 && (
                  <p className="text-xs text-muted">
                    {t("search_misses_cities", { cities: r.cities?.map((c) => `${c.city} (${c.count})`).join(", ") ?? "" })}
                  </p>
                )}
              </div>
              <span className="text-muted shrink-0">{t("search_misses_count", { count: r.count })}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
