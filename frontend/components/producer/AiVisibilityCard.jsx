// @ts-check
"use client";

/**
 * Module:   AiVisibilityCard
 * Purpose:  AI-visibility test — «האם הבינה המלאכותית ממליצה עליכם?» on the
 *           insights page, in the layout Sapir approved (14/12/2026): (1) in
 *           how many of the customer questions Gemini and Claude recommended
 *           the business («X מתוך N», not a percentage), with the change from
 *           the previous test; (2) one question where it was named and one
 *           where it was not; (3) the businesses named instead; (4) up to
 *           three steps from the unanswered questionnaire items. Hidden for
 *           every business that was not in the test.
 * Does NOT: run the test or read answers (backend services/ai_visibility*.py,
 *           summary in /producers/me/analytics «ai_visibility»), or show on
 *           the public page: a low number there could hurt the business.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           AiGapsCard (what to fill in, right above it).
 * History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»;
 *           layout and wording 14/12).
 */

import { z } from "zod";
import { useTranslations } from "next-intl";
import { ChatsCircle } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import { buttonLook } from "@/components/ui/Button";

const MODELS = /** @type {const} */ (["gemini", "claude"]);
// Questionnaire gaps that have a step on the card (backend ai_visibility._GAP_QUESTIONS).
const STEP_KEYS = [
  "kosher",
  "prices",
  "delivery_fee",
  "allergens",
  "ingredients",
];
const MAX_STEPS = 3;

const Count = z.number().int().nonnegative();
const Model = z.object({ questions_hit: Count, questions: Count });
const Question = z.object({
  id: z.string().max(40),
  text: z.string().max(200),
  kind: z.string().max(20).catch(""),
  mentioned: Count,
  said: z.string().max(300).catch(""),
});
const Summary = z.object({
  models: z.record(z.string(), Model.passthrough()).catch({}),
  questions: z.array(Question.passthrough()).catch([]),
  questions_hit: Count.catch(0),
  questions_counted: Count.catch(0),
  previous_questions_hit: Count.nullable().catch(null),
  top_competitors: z.array(z.string().max(60)).catch([]),
  answers: Count.catch(0),
  gaps: z.array(z.string()).catch([]),
});

/** @param {Record<string, any>} record @param {string} key */
const pick = (record, key) => (Object.hasOwn(record, key) ? record[key] : null); // eslint-disable-line security/detect-object-injection -- own keys only

/**
 * @param {{ visibility?: unknown, gapsCardShown?: boolean }} props
 *   gapsCardShown — AiGapsCard is already listing the page's missing details
 *   right above this card, so the steps (frozen at test time, like Google
 *   Business Profile «Performance») are left out: one list, not three.
 */
export default function AiVisibilityCard({ visibility, gapsCardShown = false }) {
  const t = useTranslations("dashboard.producer.analytics.ai_visibility");
  const parsed = Summary.safeParse(visibility);
  if (!parsed.success || parsed.data.answers === 0) return null;
  const summary = parsed.data;
  // Only discovery questions are counted (backend summarize_answers): a brand
  // question names the business, a gap question may not fit it.
  const counted = summary.questions.filter(
    (question) => question.kind === "discovery",
  );
  const total = summary.questions_counted || counted.length;
  const models = MODELS.flatMap((name) => {
    const row = pick(summary.models, name);
    return row ? [{ name, hit: row.questions_hit, of: row.questions }] : [];
  });
  const change =
    summary.previous_questions_hit === null
      ? null
      : summary.questions_hit - summary.previous_questions_hit;
  const hit = counted.find((question) => question.mentioned > 0);
  const miss = counted.find((question) => question.mentioned === 0);
  const steps = gapsCardShown
    ? []
    : summary.gaps.filter((gap) => STEP_KEYS.includes(gap)).slice(0, MAX_STEPS);
  // Name only the models that answered in this test (review item 8).
  const ran = models.length === 1 ? models[0].name : "both";

  return (
    <Card as="section" padding="lg"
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
      <p
        className="text-sm text-text mb-1"
        data-testid="insights-ai-visibility-result"
      >
        {t("result", { hit: summary.questions_hit, total, models: ran })}
      </p>
      {change === null || change === 0 ? null : (
        <p className="text-xs text-fg-muted mb-1">
          {t(change > 0 ? "change_up" : "change_down", {
            count: Math.abs(change),
          })}
        </p>
      )}
      <ul className="flex flex-wrap gap-x-4 text-xs text-fg-muted mb-4">
        {models.map(({ name, hit: modelHit, of }) => (
          <li key={name} data-testid={`insights-ai-visibility-${name}`}>
            {t(`model.${name}`, { hit: modelHit, total: of })}
          </li>
        ))}
      </ul>

      {hit ? (
        <div className="mb-3" data-testid="insights-ai-visibility-hit">
          <p className="text-xs text-fg-muted">{t("example_hit")}</p>
          <p className="text-sm font-semibold text-text">{hit.text}</p>
          {hit.said ? (
            <p className="text-xs text-text mt-0.5">&quot;{hit.said}&quot;</p>
          ) : null}
        </div>
      ) : null}
      {miss ? (
        <div className="mb-3" data-testid="insights-ai-visibility-miss">
          <p className="text-xs text-fg-muted">{t("example_miss")}</p>
          <p className="text-sm font-semibold text-text">{miss.text}</p>
        </div>
      ) : null}

      {summary.top_competitors.length > 0 ? (
        <p
          className="text-xs text-fg-muted mb-3"
          data-testid="insights-ai-visibility-competitors"
        >
          {t("competitors", {
            names: summary.top_competitors.slice(0, 3).join(", "),
          })}
        </p>
      ) : null}

      {steps.length > 0 ? (
        <>
          <p className="text-sm font-semibold text-text mb-1">
            {t("steps_title")}
          </p>
          <ol
            className="list-decimal ps-5 space-y-1 mb-4 text-sm text-text"
            data-testid="insights-ai-visibility-steps"
          >
            {steps.map((gap) => (
              <li key={gap}>{t(`steps.${gap}`)}</li>
            ))}
          </ol>
          <LocaleLink
            href="/producer/dashboard/edit"
            className={buttonLook("outlined", "sm")}
          >
            {t("action")}
          </LocaleLink>
        </>
      ) : null}
    </Card>
  );
}
