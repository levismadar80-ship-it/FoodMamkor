// @ts-check
/**
 * Module:   AdminAgentUsage
 * Purpose:  The admin analytics card «סוכני AI באתר»: how many questions AI
 *           assistants (Claude, ChatGPT, …) asked the site's MCP servers for
 *           people in the last 30 days, by assistant and by kind of question,
 *           and how many calls it left out (the admin server, scripts and
 *           unknown clients; our uptime checks are not counted at all). Tells Sapir whether assistants use the site
 *           before more is built for them.
 * Does NOT: fetch. The numbers come from `GET /admin/analytics`
 *           (`agent_usage`, backend/app/services/agent_usage.py), read by the
 *           page. It does not decide what counts: the backend does.
 * History:  07/12/2026, refs MEH-2109 (creation).
 *           12/12/2026, refs MEH-2109: questions, not every request. The
 *           card showed 14,392 «פניות» in 5 days, most of them protocol
 *           traffic and our own uptime check.
 */
"use client";

import { useLocale, useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import { formatEventDate } from "@/lib/format-date";

/**
 * @typedef {{ name: string, count: number }} UsageRow
 * @typedef {{
 *   questions?: number, active_days?: number, since?: string | null,
 *   assistants?: UsageRow[], tools?: UsageRow[],
 *   left_out?: { ours?: number, other?: number },
 * }} Usage
 * @param {{ usage?: Usage }} props
 */
export default function AdminAgentUsage({ usage = {} }) {
  const t = useTranslations("admin.analytics");
  const locale = useLocale();
  const assistants = usage.assistants || [];
  const tools = usage.tools || [];
  const ours = usage.left_out?.ours || 0;
  const other = usage.left_out?.other || 0;
  /** @param {string} name */
  const toolLabel = (name) => (t.has(`agent_usage_tools.${name}`) ? t(`agent_usage_tools.${name}`) : name);
  return (
    <div className="bg-surface border border-border rounded-md p-5">
      <Heading level={2} size={4} variant="sans">{t("agent_usage")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("agent_usage_hint")}</p>
      {assistants.length === 0 ? (
        <p className="text-sm text-muted">{t("agent_usage_empty")}</p>
      ) : (
        <>
          <p className="text-sm mb-3">
            {t("agent_usage_total", { count: usage.questions || 0, days: usage.active_days || 0 })}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <UsageList title={t("agent_usage_by_client")} rows={assistants} ltr />
            <UsageList title={t("agent_usage_by_tool")} rows={tools.map((r) => ({ ...r, name: toolLabel(r.name) }))} />
          </div>
        </>
      )}
      {ours > 0 && <p className="text-xs text-muted mt-3">{t("agent_usage_left_out_ours", { count: ours })}</p>}
      {other > 0 && <p className="text-xs text-muted mt-1">{t("agent_usage_left_out_other", { count: other })}</p>}
      {usage.since && (
        <p className="text-xs text-muted mt-1">
          {t("agent_usage_since", { date: formatEventDate(usage.since, locale, { day: "numeric", month: "long" }) })}
        </p>
      )}
    </div>
  );
}

/** @param {{ title: string, rows: UsageRow[], ltr?: boolean }} props */
function UsageList({ title, rows, ltr = false }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted mb-1.5">{title}</p>
      <ol className="space-y-1.5 text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex justify-between gap-3 border-b border-border pb-1.5">
            <bdi className="min-w-0 break-words" dir={ltr ? "ltr" : undefined}>{r.name}</bdi>
            <span className="text-muted shrink-0">{r.count}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
