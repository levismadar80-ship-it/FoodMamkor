// @ts-check
"use client";

/**
 * Module:   PresenceCheck
 * Purpose:  The free presence check on /join/check (MEH-4407): an intro, then
 *           eleven tap questions one per screen, then the result
 *           (PresenceResult). Everything stays in the browser.
 * Touches:  PostHog only (`presence_check_completed`, through trackEvent,
 *           which sends nothing without cookie consent).
 * Does NOT: score (lib/presence-check.js does) or save answers. The intro is
 *           the whole server HTML; the server reads no query (`?q=` is only the
 *           question's history entry, lib/use-history-step.js).
 * Related:  app/[locale]/join/check/page.js · lib/presence-check.js ·
 *           docs/features/presence-check.md.
 * History:  MEH-4407 (creation).
 */

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import PresenceResult from "@/components/join/PresenceResult";
import { trackEvent } from "@/lib/analytics";
import { QUESTIONS, scorePresence } from "@/lib/presence-check";
import PageTitle from "@/components/ui/PageTitle";
import { useHistoryStep } from "@/lib/use-history-step";

const INTRO = -1;

/**
 * After a screen swap the tapped button is gone and focus falls to <body>:
 * move it to the new screen's heading so keyboard and screen-reader users
 * keep their place (MEH-4407 review). Runs after React commits the swap.
 */
function focusHeading() {
  requestAnimationFrame(() => {
    document.getElementById("presence-q-title")?.focus({ preventScroll: true });
  });
}

/** @param {{ onStart: () => void }} props */
function Intro({ onStart }) {
  const t = useTranslations("presence_check");
  return (
    <div className="text-center" data-testid="presence-intro">
      <p className="mb-3 text-sm font-medium text-accent">{t("eyebrow")}</p>
      <PageTitle kind="hero" className="mb-4 text-balance">{t("h1")}</PageTitle>
      <p className="mx-auto mb-4 max-w-xl leading-relaxed text-text/85" data-testid="presence-why">{t("why")}</p>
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
        <p className="mb-2 text-sm text-fg-muted" data-testid="presence-progress" data-current={index + 1}>
          {t("progress", { current: index + 1, total: QUESTIONS.length })}
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-primary/10" aria-hidden="true">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <Heading level={2} id="presence-q-title" tabIndex={-1} className="mb-6 text-balance focus:outline-none">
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
      <Button variant="text" className="mt-6" onClick={onBack} leadingIcon={<ArrowRight size={18} aria-hidden="true" className="ltr:rotate-180" />} data-testid="presence-back">
        {t("back")}
      </Button>
    </section>
  );
}

export default function PresenceCheck() {
  const [step, setStep] = useState(INTRO);
  // Sapir 22/12: each question is a history entry, so the phone's own Back
  // returns to the previous question instead of leaving the check.
  const stepTo = useHistoryStep({ key: "q", step, setStep });
  const [answers, setAnswers] = useState(/** @type {Record<string, string>} */ ({}));
  const answeredStep = useRef(/** @type {number | null} */ (null));
  // However the question changed (a tap, «חזרה», the phone's Back), the one
  // now on screen has not been answered in this visit to it.
  useLayoutEffect(() => {
    answeredStep.current = null;
  }, [step]);

  // The phone's Back after «restart» returns to the result: the one that was
  // there, not a score for the answers restart has just cleared.
  const [finished, setFinished] = useState(/** @type {Record<string, string>} */ ({}));

  /** @param {string} questionId @param {string} answerId */
  const answer = (questionId, answerId) => {
    // A second tap before the re-render would answer the same step twice
    // and send the completion event twice.
    if (answeredStep.current === step) return;
    answeredStep.current = step;
    const next = { ...answers, [questionId]: answerId };
    setAnswers(next);
    const nextStep = step + 1;
    if (nextStep === QUESTIONS.length) {
      setFinished(next);
      const { score, band } = scorePresence(next);
      trackEvent("presence_check_completed", { score, band });
    }
    stepTo(nextStep);
    window.scrollTo({ top: 0 });
    focusHeading();
  };

  /** @param {number} to */
  const goTo = (to) => {
    stepTo(to);
    focusHeading();
  };

  const restart = () => {
    setAnswers({});
    goTo(0);
    window.scrollTo({ top: 0 });
  };

  if (step === INTRO) return <Intro onStart={() => goTo(0)} />;
  if (step >= QUESTIONS.length) return <PresenceResult answers={finished} onRestart={restart} />;
  return <Question key={step} index={step} answers={answers} onAnswer={answer} onBack={() => goTo(step - 1)} />;
}
