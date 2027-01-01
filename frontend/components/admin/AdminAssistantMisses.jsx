// @ts-check
/**
 * Module:   AdminAssistantMisses
 * Purpose:  The admin analytics card that lists the topics the site assistant
 *           could not answer about the site, most asked first, so Sapir knows
 *           what to write or teach it next.
 * Does NOT: fetch, and never has a question's text: the server keeps a topic
 *           and a count (`assistant_misses` of `GET /admin/analytics`,
 *           backend/app/services/unanswered_topics.py).
 * Related:  components/admin/AdminSearchMisses.jsx (the same list, for search).
 * History:  MEH-4821 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";

/** @param {{ rows?: Array<{ topic: string, asked: number }> }} props */
export default function AdminAssistantMisses({ rows = [] }) {
  const t = useTranslations("admin.analytics");
  return (
    <Card padding="lg">
      <Heading level={2} size={4} variant="sans">{t("assistant_misses")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("assistant_misses_hint")}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{t("assistant_misses_empty")}</p>
      ) : (
        <ol className="space-y-1.5 text-sm">
          {rows.map((r) => (
            <li key={r.topic} className="flex justify-between gap-3 border-b border-border pb-1.5">
              <span className="min-w-0 break-words">{t(`assistant_topics.${r.topic}`)}</span>
              <span className="text-muted shrink-0">{t("search_misses_count", { count: r.asked })}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
