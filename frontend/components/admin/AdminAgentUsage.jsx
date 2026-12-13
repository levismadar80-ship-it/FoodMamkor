// @ts-check
/**
 * Module:   AdminAgentUsage
 * Purpose:  The admin analytics card «סוכני AI באתר»: how many times AI
 *           assistants (Claude, ChatGPT, …) called the site's MCP servers in
 *           the last 30 days, by assistant and by tool. Tells Sapir whether
 *           assistants use the site before more is built for them.
 * Does NOT: fetch. The numbers come from `GET /admin/analytics`
 *           (`agent_usage`, backend/app/services/agent_usage.py), read by the
 *           page.
 * History:  07/12/2026, refs MEH-2109 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";

/**
 * @typedef {{ name: string, count: number }} UsageRow
 * @param {{ usage?: { requests?: number, active_days?: number, clients?: UsageRow[], tools?: UsageRow[] } }} props
 */
export default function AdminAgentUsage({ usage = {} }) {
  const t = useTranslations("admin.analytics");
  const clients = usage.clients || [];
  const tools = usage.tools || [];
  return (
    <div className="bg-surface border border-border rounded-md p-5">
      <Heading level={2} size={4} variant="sans">{t("agent_usage")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("agent_usage_hint")}</p>
      {clients.length === 0 ? (
        <p className="text-sm text-muted">{t("agent_usage_empty")}</p>
      ) : (
        <>
          <p className="text-sm mb-3">
            {t("agent_usage_total", { count: usage.requests || 0, days: usage.active_days || 0 })}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <UsageList title={t("agent_usage_by_client")} rows={clients} />
            <UsageList title={t("agent_usage_by_tool")} rows={tools} empty={t("agent_usage_no_tools")} />
          </div>
        </>
      )}
    </div>
  );
}

/** @param {{ title: string, rows: UsageRow[], empty?: string }} props */
function UsageList({ title, rows, empty }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted mb-1.5">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ol className="space-y-1.5 text-sm">
          {rows.map((r) => (
            <li key={r.name} className="flex justify-between gap-3 border-b border-border pb-1.5">
              <bdi className="min-w-0 break-words" dir="ltr">{r.name}</bdi>
              <span className="text-muted shrink-0">{r.count}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
