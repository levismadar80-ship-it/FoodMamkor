// @ts-check
"use client";

/**
 * Module:   PresenceCheck
 * Purpose:  The free presence check on /join/check (MEH-4407): an intro, then
 *           up to fourteen tap questions one per screen (lib/presence-flow.js
 *           skips those already answered), then the result (PresenceResult).
 *           The answers stay on this device; only a website link
 *           she chose to give is sent, to be read (PresenceOpening).
 * Touches:  PostHog only (`presence_check_started` with the kinds of places
 *           picked, `presence_check_question` for each question shown,
 *           `presence_check_completed`; never an answer to a question), through trackEvent, which sends nothing without cookie consent; localStorage through
 *           lib/presence-saved.js (an unfinished check, the last score).
 * Does NOT: score (lib/presence-check.js does). The intro is
 *           the whole server HTML; the server reads no query (`?q=` is only the
 *           question's history entry, lib/use-history-step.js).
 * Related:  app/[locale]/join/check/page.js · lib/presence-check.js ·
 *           docs/features/presence-check.md.
 * History:  MEH-4407 (creation).
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, Check } from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import { MARK, MARK_OFF, MARK_ON, TILE_OFF, TILE_ON } from "@/components/ui/ToggleChips";
import Heading from "@/components/ui/Heading";
import PresenceResult from "@/components/join/PresenceResult";
import { trackEvent } from "@/lib/analytics";
import { QUESTIONS, scorePresence } from "@/lib/presence-check";
import PageTitle from "@/components/ui/PageTitle";
import InlineMessage from "@/components/ui/InlineMessage";
import PresenceAskChatGpt from "@/components/join/PresenceAskChatGpt";
import PresenceMapsSearch from "@/components/join/PresenceMapsSearch";
import PresenceOpening from "@/components/join/PresenceOpening";
import { firstUnanswered, settledAnswers, stepFrom, stepPosition } from "@/lib/presence-flow";
import { clearProgress, readScore, saveProgress, saveScore, useSavedProgress } from "@/lib/presence-saved";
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

/** @typedef {import("@/components/join/PresenceOpening").Start} Start */
/** @type {Pick<Start, "places" | "suggested" | "origin">} */
const NO_START = { places: [], suggested: {}, origin: {} };
// The questions she can look up on Google Maps before answering.
const MAPS_QUESTIONS = ["maps", "photos"];

/** @param {{ last: Start | null, canResume: boolean, onStart: (start: Start) => void, onResume: () => void, onForget: () => void }} props */
function Intro({ last, canResume, onStart, onResume, onForget }) {
  const t = useTranslations("presence_check");
  return (
    <div className="sm:text-center" data-testid="presence-intro">
      <p className="mb-3 text-sm font-medium text-accent">{t("eyebrow")}</p>
      <PageTitle kind="hero" id="presence-q-title" tabIndex={-1} className="mb-4 text-balance focus:outline-none">{t("h1")}</PageTitle>
      <p className="sm:mx-auto mb-4 max-w-read leading-relaxed text-text/85" data-testid="presence-why">{t("why")}</p>
      <p className="sm:mx-auto mb-8 max-w-read leading-relaxed text-text/85">{t("lead")}</p>
      <PresenceOpening last={last} quiet={canResume} onStart={onStart} />
      {/* Known only in the browser, so it comes last: nothing above it moves (MEH-3857). */}
      {canResume && (
        <section className="mx-auto mt-6 max-w-md rounded-lg bg-primary/5 p-4" data-testid="presence-resume" aria-label={t("resume.title")}>
          <p className="mb-3 font-medium">{t("resume.title")}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={onResume} data-testid="presence-resume-go">{t("resume.go")}</Button>
            <Button variant="text" onClick={onForget} data-testid="presence-resume-forget">{t("resume.forget")}</Button>
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * @param {{ index: number, answers: Record<string, string>, settled: Record<string, string>,
 *   suggested: Record<string, string>, name: string, onName: (name: string) => void, note: string, notice: string, onAnswer: (questionId: string, answerId: string) => void, onBack: () => void }} props
 */
function Question({ index, answers, settled, suggested, name, onName, note, notice, onAnswer, onBack }) {
  const t = useTranslations("presence_check");
  const q = QUESTIONS[index];
  const example = t(`q.ai.example.${answers.type || "other"}`, { area: t("q.ai.area.mine") });
  const { current, total } = stepPosition(index, settled);
  const percent = Math.round(((current - 1) / total) * 100);
  // MEH-4407 prefill: her own answer wins; a suggestion is only pre-selected
  // until she taps it or another one.
  const chosen = answers[q.id] ?? suggested[q.id];
  const marked = !answers[q.id] && Boolean(suggested[q.id]);
  return (
    <section data-testid="presence-question" data-question={q.id} aria-labelledby="presence-q-title">
      <div className="mb-6">
        <p className="mb-2 text-sm text-fg-muted" data-testid="presence-progress" data-current={current}>
          {t("progress", { current, total })}
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-primary/10" aria-hidden="true">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
      </div>
      {notice && <InlineMessage size="sm" className="mb-4" data-testid="presence-scan-failed">{notice}</InlineMessage>}
      <Heading level={2} id="presence-q-title" tabIndex={-1} className={`${marked ? "mb-2" : "mb-6"} text-balance focus:outline-none`}>
        {t(`q.${q.id}.title`, { example })}
      </Heading>
      {marked && (
        <p className="mb-6 text-sm text-fg-muted" data-testid="presence-suggested">{note}</p>
      )}
      {MAPS_QUESTIONS.includes(q.id) && <PresenceMapsSearch name={name} onName={onName} />}
      {q.id === "ai" && <PresenceAskChatGpt type={answers.type || "other"} />}
      <ul className="flex flex-col gap-3">
        {q.answers.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={`flex min-h-14 w-full items-center gap-3 rounded-lg border px-4 py-3 text-start font-medium text-text transition focus-ring ${chosen === a.id ? TILE_ON : TILE_OFF}`}
              aria-pressed={chosen === a.id}
              onClick={() => onAnswer(q.id, a.id)}
              data-testid={`presence-answer-${a.id}`}
            >
              <span aria-hidden="true" className={`${MARK} ${chosen === a.id ? MARK_ON : MARK_OFF}`}>{chosen === a.id && <Check size={14} weight="bold" />}</span>
              {t(`q.${q.id}.a.${a.id}`)}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Button variant="text" onClick={onBack} leadingIcon={<ArrowRight size={18} aria-hidden="true" className="ltr:rotate-180" />} data-testid="presence-back">
          {t("back")}
        </Button>
        {/* An answer is already marked: without this, nothing says that tapping it again goes on. */}
        {chosen && <Button onClick={() => onAnswer(q.id, chosen)} data-testid="presence-next">{t("next")}</Button>}
      </div>
    </section>
  );
}

export default function PresenceCheck() {
  const [step, setStep] = useState(INTRO);
  // Sapir 22/12: each question is a history entry, so the phone's own Back
  // returns to the previous question instead of leaving the check.
  const moveTo = useHistoryStep({ key: "q", step, setStep });
  // Every button here can be tapped scrolled down (the opening screen is longer
  // than a phone), so the next screen starts from its top. Scroll before the
  // move: the entry being left keeps its scroll, and Back would restore it.
  /** @param {number} next */
  const stepTo = (next) => {
    window.scrollTo({ top: 0 });
    moveTo(next);
  };
  const [answers, setAnswers] = useState(/** @type {Record<string, string>} */ ({}));
  const t = useTranslations("presence_check");
  // What the opening screen gave (MEH-4407 prefill); kept for Back to it.
  const [start, setStart] = useState(/** @type {Start | null} */ (null));
  const { places, suggested, origin } = start ?? NO_START;
  const settled = settledAnswers({ places, suggested }, answers);
  // The business name for the Google Maps search: from her site, or typed. Memory only.
  const [name, setName] = useState("");
  const saved = useSavedProgress();
  const shownStep = useRef(INTRO);
  const answeredStep = useRef(/** @type {number | null} */ (null));
  // However the question changed (a tap, «חזרה», the phone's Back), the one
  // now on screen has not been answered in this visit to it.
  useLayoutEffect(() => {
    answeredStep.current = null;
    if (shownStep.current !== step) focusHeading();
    shownStep.current = step;
  }, [step]);
  // Where people stop: each question counts once per check, however often it is shown.
  const counted = useRef(/** @type {Set<string>} */ (new Set()));
  useEffect(() => {
    const id = QUESTIONS[step]?.id;
    if (!id || counted.current.has(id)) return;
    counted.current.add(id);
    trackEvent("presence_check_question", { question: id });
  }, [step]);

  // The phone's Back after «restart» returns to the result: the one that was
  // there, not a score for the answers restart has just cleared.
  const [finished, setFinished] = useState(/** @type {Record<string, string>} */ ({}));
  const [previous, setPrevious] = useState(/** @type {number | null} */ (null));
  // Back from the result to change an answer is the same check, not «last time».
  const scored = useRef(false);

  /** @param {Record<string, string>} all */
  const finish = (all) => {
    const { score, band, gaps } = scorePresence(all);
    setFinished(all);
    if (!scored.current) setPrevious(readScore());
    scored.current = true;
    saveScore(score, gaps.map((g) => g.question));
    clearProgress();
    trackEvent("presence_check_completed", { score, band, prefilled: Object.keys(suggested).length });
  };

  /** @param {string} questionId @param {string} answerId */
  const answer = (questionId, answerId) => {
    // A second tap before the re-render would answer the same step twice
    // and send the completion event twice.
    if (answeredStep.current === step) return;
    answeredStep.current = step;
    const next = { ...answers, [questionId]: answerId };
    setAnswers(next);
    const known = settledAnswers({ places, suggested }, next);
    let nextStep = stepFrom(step, 1, known);
    if (nextStep === QUESTIONS.length) {
      // Back past a «restart» can reach the last question with the others
      // still open: ask those instead of scoring a check with holes in it.
      const all = { ...next, ...known };
      const open = firstUnanswered(all);
      if (open === -1) finish(all);
      else nextStep = open;
    }
    // Back from the result to change an answer: that check was finished, not left in the middle.
    if (nextStep < QUESTIONS.length && !scored.current) saveProgress({ step: nextStep, answers: next, start });
    stepTo(nextStep);
  };

  const restart = () => {
    setAnswers({});
    setStart(null);
    scored.current = false;
    counted.current.clear();
    trackEvent("presence_check_started", { places: "" });
    stepTo(0);
  };

  /** @param {Start} given */
  const begin = (given) => {
    setStart(given);
    if (given.name) setName(given.name);
    if (!start) trackEvent("presence_check_started", { places: given.places.join(",") });
    stepTo(0);
  };

  const resume = () => {
    if (!saved) return;
    // Counted on the visit that began it.
    for (const { id } of QUESTIONS.slice(0, saved.step + 1)) counted.current.add(id);
    setAnswers(saved.answers);
    setStart(saved.start);
    // A question saved before may no longer need asking: go on from the next one that does.
    stepTo(stepFrom(saved.step - 1, 1, settledAnswers(saved.start ?? NO_START, saved.answers)));
  };

  if (step === INTRO) {
    // Back from a question to this screen: the check is still open here, so there is nothing to offer.
    const canResume = Boolean(saved) && Object.keys(answers).length === 0;
    return <Intro key={start ? "back" : "first"} last={start} canResume={canResume} onStart={begin} onResume={resume} onForget={clearProgress} />;
  }
  if (step >= QUESTIONS.length) return <PresenceResult answers={finished} previous={previous} onRestart={restart} />;
  const from = origin[QUESTIONS[step].id];
  return (
    <Question
      key={step} index={step} answers={answers} settled={settled} suggested={suggested} name={name} onName={setName}
      note={from === "site" ? t("link.suggested") : t("where.suggested")}
      notice={step === 0 && start?.failed ? t("link.failed") : ""}
      onAnswer={answer} onBack={() => stepTo(stepFrom(step, -1, settled))}
    />
  );
}
