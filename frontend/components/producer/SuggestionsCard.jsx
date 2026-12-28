// @ts-check
"use client";

/**
 * Module:   SuggestionsCard
 * Purpose:  MEH-4614 — «הצעות בשבילכם» on the insights page, under the numbers:
 *           up to three next steps worked out from those numbers
 *           (lib/insight-suggestions.js), each with one tap that leads to it.
 *           Hidden when no rule holds.
 * Does NOT: decide the rules (insight-suggestions), or remember a dismissal:
 *           a suggestion leaves once its numbers change.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point).
 * History:  MEH-4614 (creation).
 */

import { useTranslations } from "next-intl";
import { Lightbulb } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import Button, { buttonLook } from "@/components/ui/Button";
import { buildSuggestions } from "@/lib/insight-suggestions";

const HREF = {
  edit: "/producer/dashboard/edit",
  reviews: "/producer/dashboard/reviews",
};

/**
 * @param {{ analytics: any, onShare?: (() => void) | null }} props
 */
export default function SuggestionsCard({ analytics, onShare = null }) {
  const t = useTranslations("dashboard.producer.analytics.suggestions");
  const items = buildSuggestions(analytics, { canShare: Boolean(onShare) });
  if (items.length === 0) return null;

  return (
    <Card as="section" padding="lg" data-testid="insights-suggestions">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-3">
        <Lightbulb size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <ul className="space-y-4">
        {items.map((s) => (
          <li key={s.id} data-testid={`insights-suggestion-${s.id}`}>
            <p className="text-sm text-text mb-2">{t(`${s.id}.text`, s.values)}</p>
            {s.action === "share" && onShare ? (
              <Button variant="outlined" size="sm" onClick={onShare}>
                {t(`${s.id}.action`)}
              </Button>
            ) : (
              <LocaleLink href={HREF[s.action] ?? HREF.edit} className={buttonLook("outlined", "sm")}>
                {t(`${s.id}.action`)}
              </LocaleLink>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
