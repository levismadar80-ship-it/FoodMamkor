// @ts-check
"use client";

/**
 * Module:   SuggestionsCard
 * Purpose:  MEH-4614 — «הצעות בשבילכם» on the insights page, under the numbers:
 *           up to three next steps worked out from those numbers
 *           (lib/insight-suggestions.js), each with one tap that leads to it.
 *           Hidden when no rule holds. Each has the ⋮ «לא רלוונטי לעסק שלנו»;
 *           a hidden one returns once its number doubled.
 * Touches:  PUT /producers/me/dismissed-hints (hooks/useDismissedHints.js).
 * Does NOT: decide the rules, or when a hidden one returns (insight-suggestions).
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point).
 * History:  MEH-4614 (creation); MEH-4821 (the ⋮, Sapir 01/01/2027).
 */

import { useTranslations } from "next-intl";
import { Lightbulb } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import Button, { buttonLook } from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import useDismissedHints from "@/hooks/useDismissedHints";
import { buildSuggestions, isSuggestionHint, suggestionHint } from "@/lib/insight-suggestions";

const HREF = {
  edit: "/producer/dashboard/edit",
  reviews: "/producer/dashboard/reviews",
};

/**
 * @param {{ analytics: any, producer?: any, onShare?: (() => void) | null }} props
 */
export default function SuggestionsCard({ analytics, producer = null, onShare = null }) {
  const t = useTranslations("dashboard.producer.analytics.suggestions");
  const tSave = useTranslations("settings.profile");
  const dh = useDismissedHints(producer);
  const items = buildSuggestions(analytics, { canShare: Boolean(onShare), hints: dh.hints });
  const justHid = isSuggestionHint(dh.lastHidden);
  // The «ביטול» line keeps the card up when the hide took its last suggestion.
  if (items.length === 0 && !justHid) return null;

  return (
    <Card as="section" padding="lg" data-testid="insights-suggestions">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-3">
        <Lightbulb size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      {items.length > 0 && <ul className="space-y-4">
        {items.map((s) => (
          <li key={s.id} data-testid={`insights-suggestion-${s.id}`}>
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 text-sm text-text mb-2">{t(`${s.id}.text`, s.values)}</p>
              <span className="-mt-3 -me-3 shrink-0">
                <DismissHintMenu item={t(`${s.id}.text`, s.values)} onDismiss={() => dh.hide(suggestionHint(s))} testId={`insights-hide-${s.id}`} />
              </span>
            </div>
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
      </ul>}
      {justHid && <DismissHintNotice text={t("hidden")} onUndo={dh.undo} testId="insights-suggestion-hidden" />}
      {dh.failed && <InlineMessage data-testid="insights-hide-error">{tSave("save_error_fallback")}</InlineMessage>}
    </Card>
  );
}
