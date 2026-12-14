// @ts-check
"use client";

/**
 * Module:   AiVisibilityCard
 * Purpose:  AI-visibility test — «איך הצ׳אטים עונים עליכם» on the insights
 *           page: how often Gemini and Claude named the business when asked
 *           customer questions about its category and area, where it stood
 *           in their list, what they said, who they named instead and where
 *           they took the information from. Hidden for every business that
 *           was not in the test.
 * Does NOT: run the test or read answers (backend services/ai_visibility*.py,
 *           summary in /producers/me/analytics «ai_visibility»), or show on
 *           the public page: a low number there could hurt the business.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           AiGapsCard (what to fill in, right above it).
 * History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
 */

import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { ChatsCircle } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import { buttonLook } from "@/components/ui/Button";
import { dateTimeFormat } from "@/lib/intl-cache";

const MODELS = /** @type {const} */ (["gemini", "claude"]);
const DATE = { day: "numeric", month: "numeric" };
const Count = z.number().int().nonnegative();
const Model = z.object({
  answers: Count,
  mentioned: Count,
  rate_pct: z.number().min(0).max(100),
  avg_position: z.number().nullable().catch(null),
});
const Q = z.object({
  id: z.string().max(40),
  text: z.string().max(200),
  kind: z.string().max(20),
  mentioned: Count,
  answers: Count,
  said: z.string().max(300).catch(""),
});
const Summary = z.object({
  models: z.record(z.string(), Model).catch({}),
  questions: z.array(Q).catch([]),
  top_competitors: z.array(z.string().max(60)).catch([]),
  top_sources: z.array(z.string().max(80)).catch([]),
  answers: Count.catch(0),
  gaps: z.array(z.string()).catch([]),
  checked_at: z.string().catch(""),
});

/**
 * @param {{ visibility?: unknown }} props
 */
export default function AiVisibilityCard({ visibility }) {
  const t = useTranslations("dashboard.producer.analytics.ai_visibility");
  const locale = useLocale();
  const parsed = Summary.safeParse(visibility);
  if (!parsed.success || parsed.data.answers === 0) return null;
  const s = parsed.data;
  const models = MODELS.flatMap((name) => {
    const row = Object.hasOwn(s.models, name) ? s.models[name] : null; // eslint-disable-line security/detect-object-injection -- name from MODELS
    return row ? [{ name, row }] : [];
  });
  const date = s.checked_at
    ? dateTimeFormat(
        locale,
        /** @type {Intl.DateTimeFormatOptions} */ (DATE),
      ).format(new Date(s.checked_at))
    : "";

  return (
    <section
      className="bg-surface border border-border rounded-lg p-5"
      data-testid="insights-ai-visibility"
    >
      <Heading
        level={2}
        size={3}
        className="flex items-center gap-1.5 font-bold mb-1"
      >
        <ChatsCircle
          size={18}
          aria-hidden="true"
          className="text-primary shrink-0"
        />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-4">
        {t("intro", { count: s.questions.length, date })}
      </p>

      <ul className="grid grid-cols-2 gap-3 mb-4">
        {models.map(({ name, row }) => {
          return (
            <li
              key={name}
              className="rounded-md bg-surface-card p-3"
              data-testid={`insights-ai-visibility-${name}`}
            >
              <p className="text-xs text-fg-muted">{t(`model.${name}`)}</p>
              <p className="text-2xl font-bold text-text">{row.rate_pct}%</p>
              <p className="text-xs text-fg-muted">
                {row.avg_position
                  ? t("position", { position: row.avg_position })
                  : t("rate_label")}
              </p>
            </li>
          );
        })}
      </ul>

      <ul className="space-y-3 mb-4">
        {s.questions.map((question) => (
          <li
            key={question.id}
            data-testid={`insights-ai-visibility-q-${question.id}`}
          >
            <p className="text-sm font-semibold text-text">{question.text}</p>
            <p className="text-xs text-fg-muted">
              {question.mentioned > 0
                ? t("question_hit", {
                    mentioned: question.mentioned,
                    answers: question.answers,
                  })
                : t("question_miss")}
            </p>
            {question.said ? (
              <p className="text-xs text-text mt-0.5">«{question.said}»</p>
            ) : null}
          </li>
        ))}
      </ul>

      {s.top_competitors.length > 0 ? (
        <p
          className="text-xs text-fg-muted mb-2"
          data-testid="insights-ai-visibility-competitors"
        >
          {t("competitors", { names: s.top_competitors.join(", ") })}
        </p>
      ) : null}
      {s.top_sources.length > 0 ? (
        <p
          className="text-xs text-fg-muted mb-4"
          data-testid="insights-ai-visibility-sources"
        >
          {t("sources", { names: s.top_sources.join(", ") })}
        </p>
      ) : null}

      {s.gaps.length > 0 ? (
        <LocaleLink
          href="/producer/dashboard/edit"
          className={buttonLook("outlined", "sm")}
        >
          {t("action")}
        </LocaleLink>
      ) : null}
    </section>
  );
}
