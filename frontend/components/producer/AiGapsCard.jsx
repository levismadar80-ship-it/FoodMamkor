// @ts-check
"use client";

/**
 * Module:   AiGapsCard
 * Purpose:  MEH-4616 — «שאלות שעוזרי AI לא מוצאים להן תשובה» on the insights
 *           page, under «עוזרי AI הציגו אתכם»: the common questions about a
 *           food business that the card an AI assistant reads leaves empty,
 *           with one link to fill them in. Hidden when nothing is missing.
 * Does NOT: work out the gaps (backend services/agent_gaps.py, from the same
 *           card the MCP server serves), or claim an assistant asked these
 *           exact words: the tools carry no question text.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           AiAppearancesCard (the card above it).
 * History:  MEH-4616 (creation).
 */

import { z } from "zod";
import { useTranslations } from "next-intl";
import { Question } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import { buttonLook } from "@/components/ui/Button";
import SmallTitle from "@/components/ui/SmallTitle";

const KEYS = ["hours", "delivery", "products", "prices", "kashrut", "story"];
const Gaps = z.array(z.string()).catch([]);

/**
 * The gaps this card lists; empty → the card renders nothing. Exported so
 * the insights page can tell AiVisibilityCard the list is already on screen.
 * @param {unknown} gaps
 * @returns {string[]}
 */
export function shownGapKeys(gaps) {
  return Gaps.parse(gaps ?? []).filter((k) => KEYS.includes(k));
}

/**
 * @param {{ gaps?: unknown, opened?: number }} props
 */
export default function AiGapsCard({ gaps, opened = 0 }) {
  const t = useTranslations("dashboard.producer.analytics.agent_gaps");
  const keys = shownGapKeys(gaps);
  if (keys.length === 0) return null;

  return (
    <Card as="section" padding="lg" data-testid="insights-ai-gaps">
      <Heading level={2} size={3} className="flex items-center gap-1.5 mb-1">
        <Question size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-4" data-testid="insights-ai-gaps-intro">
        {opened > 0 ? t("intro_opened", { count: opened }) : t("intro")}
      </p>
      <ul className="space-y-3 mb-4">
        {keys.map((k) => (
          <li key={k} data-testid={`insights-ai-gap-${k}`}>
            <SmallTitle>{t(`${k}.question`)}</SmallTitle>
            <p className="text-xs text-fg-muted">{t(`${k}.missing`)}</p>
          </li>
        ))}
      </ul>
      <LocaleLink href="/producer/dashboard/edit" className={buttonLook("outlined", "sm")}>
        {t("action")}
      </LocaleLink>
    </Card>
  );
}
