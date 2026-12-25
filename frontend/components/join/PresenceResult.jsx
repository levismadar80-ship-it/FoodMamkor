// @ts-check
"use client";

/**
 * Module:   PresenceResult
 * Purpose:  The result screen of the presence check (MEH-4407), in the order
 *           an owner asks (Sapir 23/12: the parts looked thrown one after
 *           another): how am I doing (ring), why (a bar per part, what
 *           already works), what to fix first (the three gaps that cost most,
 *           unchecked ones last, the rest behind one button), and one place to act.
 *           A new part answers one of these four or replaces one; it is not
 *           added at the end.
 * Does NOT: score (lib/presence-check.js) or promise numbers we do not have
 *           (no «you will earn X», no Google ranking claim — Sapir 7/12).
 * Related:  components/join/PresenceCheck.jsx (the quiz that renders this).
 * History:  MEH-4407 (creation); v2 13/12: a verdict line per part, two
 *           new gaps (details, replies), actions moved to PresenceActions;
 *           23/12: the order above, one signup button instead of two.
 */

import { useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import {
  BellRinging,
  Camera,
  ChatCircleText,
  Check,
  Clock,
  IdentificationCard,
  Robot,
  ShoppingBag,
  Star,
  Storefront,
  Tag,
  MapPin,
  Megaphone,
  Question as QuestionIcon,
  WarningCircle,
} from "@phosphor-icons/react";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import ShowMore from "@/components/ui/ShowMore";
import { CATEGORIES, partBand, scorePresence } from "@/lib/presence-check";
import { MARKET } from "@/lib/site-region";
import PageTitle from "@/components/ui/PageTitle";
import PresenceActions, { PresenceSignup } from "@/components/join/PresenceActions";

// Our public score there (Sapir 23/12). The line says the grade and no number: it moves between scans.
const ORA_SCORE = `https://ora.ai/score/${MARKET.siteDomain}`;
// Eight equal cards say nothing about where to start. A list one longer than
// this is shown whole: a button that reveals a single card is not worth a tap.
const FIRST_GAPS = 3;
const RING_R = 52;
const RING_C = 2 * Math.PI * RING_R;
const FILL_ICON = { maps: MapPin, page: Storefront, ai: Robot, products: Tag, orders: ShoppingBag, hours: Clock, faq: QuestionIcon, updates: BellRinging, reviews: Star, details: IdentificationCard, replies: ChatCircleText, mentions: Megaphone, photos: Camera };
const BAND_TONE = {
  strong: { stroke: "stroke-primary", text: "text-primary" },
  partial: { stroke: "stroke-warning-700", text: "text-warning-700" },
  weak: { stroke: "stroke-danger-600", text: "text-danger-700" },
};

/** @param {{ score: number, band: string }} props */
function ScoreRing({ score, band }) {
  const t = useTranslations("presence_check.result");
  const tone = BAND_TONE[band];
  return (
    <div className="relative mx-auto h-40 w-40" data-testid="presence-score" data-band={band}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={RING_R} fill="none" strokeWidth="10" className="stroke-primary/10" />
        <circle
          cx="60" cy="60" r={RING_R} fill="none" strokeWidth="10" strokeLinecap="round"
          className={tone.stroke}
          strokeDasharray={RING_C}
          strokeDashoffset={RING_C * (1 - score / 100)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`numeric text-5xl font-bold ${tone.text}`} data-testid="presence-score-value">{score}</span>
        <span className="text-sm text-fg-muted">{t("out_of")}</span>
      </div>
    </div>
  );
}

/** @param {{ categories: Record<string, { score: number, max: number }> }} props */
function CategoryBars({ categories }) {
  const t = useTranslations("presence_check.result");
  return (
    <ul className="flex flex-col gap-3" data-testid="presence-categories">
      {CATEGORIES.map((c) => {
        const { score, max } = categories[c];
        return (
          <li key={c} data-testid={`presence-category-${c}`}>
            <div className="mb-1 flex justify-between text-sm">
              <span className="font-medium">{t(`part.${c}`)}</span>
              <span className="numeric text-fg-muted">{t("part_score", { score, max })}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-primary/10" aria-hidden="true">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((score / max) * 100)}%` }} />
            </div>
            <p className="mt-1 text-sm text-fg-muted" data-testid={`presence-verdict-${c}`}>{t(`part_verdict.${c}.${partBand({ score, max })}`)}</p>
          </li>
        );
      })}
    </ul>
  );
}

/** The line is chosen by the answer: «partly» never reads as «nothing». @param {{ gap: { question: string, answer: string, fill: string, unchecked: boolean } }} props */
function GapCard({ gap }) {
  const t = useTranslations("presence_check.result");
  const Icon = FILL_ICON[gap.fill];
  return (
    <li className="overflow-hidden rounded-lg border border-border bg-surface-card" data-testid="presence-gap" data-fill={gap.fill} data-unchecked={gap.unchecked}>
      <div className="flex items-start gap-3 px-4 py-3">
        {gap.unchecked
          ? <QuestionIcon size={20} weight="fill" className="mt-0.5 shrink-0 text-warning-700" aria-hidden="true" />
          : <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-danger-600" aria-hidden="true" />}
        <p><span className="sr-only">{t(gap.unchecked ? "unchecked_label" : "missing_label")}: </span>{t(`gap.${gap.question}.${gap.answer}`)}</p>
      </div>
      <div className="flex items-start gap-3 bg-primary/5 px-4 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white" aria-hidden="true">
          <Icon size={18} weight="bold" />
        </span>
        <p className="text-sm leading-relaxed">
          <b className="block font-semibold text-primary">{t("fill_label")}</b>
          {t(`fill.${gap.fill}`)}
          {gap.fill === "ai" && <ExternalLink href={ORA_SCORE} newTab className="tap-area mt-2 block underline underline-offset-4" data-testid="presence-ora">{t("extra.ai")}</ExternalLink>}
          {gap.fill === "mentions" && <span className="mt-2 block" data-testid="presence-shared-post">{t("extra.mentions")}</span>}
        </p>
      </div>
    </li>
  );
}

/** What costs the most points first; the rest on request. @param {{ gaps: Parameters<typeof GapCard>[0]["gap"][] }} props */
function Gaps({ gaps }) {
  const t = useTranslations("presence_check.result");
  const [open, setOpen] = useState(false);
  const rest = gaps.length - FIRST_GAPS;
  const folds = rest > 1;
  // Closing takes the cards above the button away, so without the scroll the
  // page stays where it was and the owner is left looking at the footer.
  /** @param {import("react").MouseEvent<HTMLButtonElement>} event */
  const toggle = (event) => {
    const button = event.currentTarget;
    flushSync(() => setOpen(!open));
    if (open) button.scrollIntoView?.({ block: "center" });
  };
  return (
    <section className="mt-12" aria-labelledby="presence-gaps-title">
      <Heading level={2} id="presence-gaps-title" className="mb-4">{t(folds ? "gaps_heading_first" : "gaps_heading")}</Heading>
      <ul id="presence-gaps" className="flex flex-col gap-4">
        {(folds && !open ? gaps.slice(0, FIRST_GAPS) : gaps).map((g) => <GapCard key={g.question} gap={g} />)}
      </ul>
      {folds && (
        <ShowMore
          size="inline"
          className="mt-2"
          expanded={open}
          onClick={toggle}
          label={open ? t("gaps_less") : t("gaps_more", { count: rest })}
          aria-controls="presence-gaps"
          data-testid="presence-gaps-more"
        />
      )}
    </section>
  );
}

/** Beside the bars, not at the end: what she already does is part of the score's explanation. @param {{ strengths: { question: string }[] }} props */
function Strengths({ strengths }) {
  const t = useTranslations("presence_check.result");
  if (strengths.length === 0) return null;
  return (
    <section className="mt-8" aria-labelledby="presence-strengths-title" data-testid="presence-strengths">
      <Heading level={2} size={3} id="presence-strengths-title" className="mb-2">{t("strengths_heading")}</Heading>
      <ul className="flex flex-col gap-1.5 text-sm">
        {strengths.map((s) => (
          <li key={s.question} className="flex items-center gap-2">
            <Check size={16} weight="bold" className="shrink-0 text-primary" aria-hidden="true" />
            {t(`works.${s.question}`)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * @param {{ answers: Record<string, string>, previous?: number | null, onRestart: () => void }} props
 *   `previous`: the last check's score on this device (MEH-4407, 23/12), or null.
 */
export default function PresenceResult({ answers, previous = null, onRestart }) {
  const t = useTranslations("presence_check.result");
  const r = scorePresence(answers);

  return (
    <div data-testid="presence-result">
      <header className="mb-8 text-center">
        <p className="mb-3 text-sm font-medium text-accent">{t("label")}</p>
        <ScoreRing score={r.score} band={r.band} />
        {/* id + tabIndex: PresenceCheck moves focus here when the result opens. */}
        <PageTitle kind="page" id="presence-q-title" tabIndex={-1} className="mt-5 text-balance focus:outline-none">{t(`band.${r.gaps.length === 0 ? "strong_full" : r.band}`)}</PageTitle>
        <p className="mt-2 text-fg-muted" data-testid="presence-gaps-count">{t("gaps_count", { count: r.gaps.length })}</p>
        {previous !== null && (
          <p className="mt-2 text-fg-muted" data-testid="presence-previous">
            {previous === r.score ? t("previous_same", { score: previous }) : t("previous", { previous, score: r.score })}
          </p>
        )}
      </header>

      <CategoryBars categories={r.categories} />

      <Strengths strengths={r.strengths} />

      {r.gaps.length > 0
        ? <Gaps gaps={r.gaps} />
        : <p className="mt-10 rounded-lg bg-primary/5 p-4 text-center leading-relaxed" data-testid="presence-no-gaps">{t("no_gaps")}</p>}

      <PresenceSignup score={r.score} band={r.band} gaps={r.gaps} />
      <PresenceActions score={r.score} onRestart={onRestart} />
    </div>
  );
}
