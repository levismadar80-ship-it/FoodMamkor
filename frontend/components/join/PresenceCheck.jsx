// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import PresenceResult from "@/components/join/PresenceResult";
import { trackEvent } from "@/lib/analytics";
import { QUESTIONS, scorePresence } from "@/lib/presence-check";

/**
 * Module:   PresenceCheck
 * Purpose:  The free presence check on /join/check (MEH-4407): an intro, then
 *           eight tap questions one per screen, then the result
 *           (PresenceResult). Everything stays in the browser.
 * Touches:  PostHog only (`presence_check_completed`, through trackEvent,
 *           which sends nothing without cookie consent).
 * Does NOT: score (lib/presence-check.js does), save answers, or change the
 *           URL. The intro is the whole server HTML; nothing reads the query.
 * Related:  app/[locale]/join/check/page.js · lib/presence-check.js ·
 *           docs/features/presence-check.md.
 * History:  MEH-4407 (creation).
 */

const INTRO = -1;

/** @param {{ onStart: () => void }} props */
function Intro({ onStart }) {
  const t = useTranslations("presence_check");
  return (
    <div className="text-center" data-testid="presence-intro">
      <p className="mb-3 text-sm font-medium text-accent">{t("eyebrow")}</p>
      <Heading level={1} variant="hero" className="mb-4 text-balance">{t("h1")}</Heading>
      <p className="mx-auto mb-8 max-w-xl leading-relaxed text-text/85">{t("lead")}</p>
      <Button size="lg" onClick={onStart} data-testid="presence-start">{t("start")}</Button>
    </div>
  );
}

/**
 * @param {{ index: number, answers: Record<string, string>,
 *   onAnswer: (questionId: string, answerId: string) => void, onBack: () => void }} props
 */
function Question({ index, answers, onAnswer, onBack }) {
  const t = useTranslations("presence_check");
  const q = QUESTIONS[index];
  const example = t(`q.ai.example.${answers.type || "other"}`);
  const percent = Math.round((index / QUESTIONS.length) * 100);
  return (
    <section data-testid="presence-question" data-question={q.id} aria-labelledby="presence-q-title">
      <div className="mb-6">
        <p className="mb-2 text-sm text-fg-muted" data-testid="presence-progress">
          {t("progress", { current: index + 1, total: QUESTIONS.length })}
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-primary/10" aria-hidden="true">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <Heading level={2} id="presence-q-title" className="mb-6 text-balance">
        {t(`q.${q.id}.title`, { example })}
      </Heading>
      <ul className="flex flex-col gap-3">
        {q.answers.map((a) => (
          <li key={a.id}>
            <Button
              variant={answers[q.id] === a.id ? "primary" : "outlined"}
              size="lg"
              className="w-full !justify-start text-start"
              aria-pressed={answers[q.id] === a.id}
              onClick={() => onAnswer(q.id, a.id)}
              data-testid={`presence-answer-${a.id}`}
            >
              {t(`q.${q.id}.a.${a.id}`)}
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="text" className="mt-6" onClick={onBack} leadingIcon={<ArrowRight size={18} aria-hidden="true" />} data-testid="presence-back">
        {t("back")}
      </Button>
    </section>
  );
}

export default function PresenceCheck() {
  const [step, setStep] = useState(INTRO);
  const [answers, setAnswers] = useState(/** @type {Record<string, string>} */ ({}));

  /** @param {string} questionId @param {string} answerId */
  const answer = (questionId, answerId) => {
    const next = { ...answers, [questionId]: answerId };
    setAnswers(next);
    const nextStep = step + 1;
    if (nextStep === QUESTIONS.length) {
      const { score, band } = scorePresence(next);
      trackEvent("presence_check_completed", { score, band });
    }
    setStep(nextStep);
    window.scrollTo({ top: 0 });
  };

  const restart = () => {
    setAnswers({});
    setStep(0);
    window.scrollTo({ top: 0 });
  };

  if (step === INTRO) return <Intro onStart={() => setStep(0)} />;
  if (step >= QUESTIONS.length) return <PresenceResult answers={answers} onRestart={restart} />;
  return <Question index={step} answers={answers} onAnswer={answer} onBack={() => setStep(step - 1)} />;
}
