// @ts-check
"use client";

/**
 * Module:   PresenceResult
 * Purpose:  The result screen of the presence check (MEH-4407): the score in
 *           a ring, a bar per part, a card per gap («חסר» → what Mehamakor
 *           already has, free), what already works, and the way to signup.
 * Does NOT: score (lib/presence-check.js) or promise numbers we do not have
 *           (no «you will earn X», no Google ranking claim — Sapir 7/12).
 * Related:  components/join/PresenceCheck.jsx (the quiz that renders this).
 * History:  MEH-4407 (creation); v2 13/12: a verdict line per part, two
 *           new gaps (details, replies), actions moved to PresenceActions.
 */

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
  WarningCircle,
} from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import { trackEvent } from "@/lib/analytics";
import { CATEGORIES, partBand, scorePresence } from "@/lib/presence-check";
import { MARKET } from "@/lib/site-region";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import PageTitle from "@/components/ui/PageTitle";
import PresenceActions, { PresenceDraftOffer } from "@/components/join/PresenceActions";

const REGISTER = "/register/producer";
// Our public score there (Sapir 23/12). The line says the grade and no number: it moves between scans.
const ORA_SCORE = `https://ora.ai/score/${MARKET.siteDomain}`;
const RING_R = 52;
const RING_C = 2 * Math.PI * RING_R;
const FILL_ICON = { maps: MapPin, page: Storefront, ai: Robot, products: Tag, orders: ShoppingBag, hours: Clock, reviews: Star, details: IdentificationCard, replies: ChatCircleText, mentions: Megaphone, photos: Camera, updates: BellRinging };
// An answer whose «missing» line differs from its question's: this business has a website.
const GAP_LINE = { yes_not_mobile: "website_not_mobile" };
const BAND_TONE = {
  strong: { stroke: "stroke-primary", text: "text-primary" },
  partial: { stroke: "stroke-warning-600", text: "text-warning-700" },
  weak: { stroke: "stroke-danger-600", text: "text-danger-700" },
};
const CTA = `${buttonLook("primary", "lg")} w-full sm:w-auto`;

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
    <ul className="mx-auto flex max-w-md flex-col gap-3" data-testid="presence-categories">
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

/** @param {{ gap: { question: string, answer: string, fill: string } }} props */
function GapCard({ gap }) {
  const t = useTranslations("presence_check.result");
  const Icon = FILL_ICON[gap.fill];
  return (
    <li className="overflow-hidden rounded-lg border border-border bg-surface-card" data-testid="presence-gap" data-fill={gap.fill}>
      <div className="flex items-start gap-3 px-4 py-3">
        <WarningCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-danger-600" aria-hidden="true" />
        <p><span className="sr-only">{t("missing_label")}: </span>{t(`gap.${GAP_LINE[gap.answer] ?? gap.question}`)}</p>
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

/**
 * @param {{ answers: Record<string, string>, previous?: number | null, onRestart: () => void }} props
 *   `previous`: the last check's score on this device (MEH-4407, 23/12), or null.
 */
export default function PresenceResult({ answers, previous = null, onRestart }) {
  const t = useTranslations("presence_check.result");
  const tf = useTranslations("nav.footer");
  const r = scorePresence(answers);
  const onCta = () => trackEvent("presence_check_cta", { score: r.score, band: r.band });

  return (
    <div data-testid="presence-result">
      <header className="mb-8 text-center">
        <p className="mb-3 text-sm font-medium text-accent">{t("label")}</p>
        <ScoreRing score={r.score} band={r.band} />
        {/* id + tabIndex: PresenceCheck moves focus here when the result opens. */}
        <PageTitle kind="page" id="presence-q-title" tabIndex={-1} className="mt-5 text-balance focus:outline-none">{t(`band.${r.band}`)}</PageTitle>
        <p className="mt-2 text-fg-muted" data-testid="presence-gaps-count">{t("gaps_count", { count: r.gaps.length })}</p>
        {previous !== null && (
          <p className="mt-2 text-fg-muted" data-testid="presence-previous">
            {previous === r.score ? t("previous_same", { score: previous }) : t("previous", { previous, score: r.score })}
          </p>
        )}
      </header>

      <CategoryBars categories={r.categories} />

      <p className="mt-8 text-center">
        <Link href={REGISTER} className={CTA} onClick={onCta} data-testid="presence-cta-top">{t("cta")}</Link>
      </p>

      {r.gaps.length > 0 ? (
        <section className="mt-12" aria-labelledby="presence-gaps-title">
          <Heading level={2} id="presence-gaps-title" className="mb-4">{t("gaps_heading")}</Heading>
          <ul className="flex flex-col gap-4">
            {r.gaps.map((g) => <GapCard key={g.question} gap={g} />)}
          </ul>
        </section>
      ) : (
        <p className="mt-10 rounded-lg bg-primary/5 p-4 text-center leading-relaxed" data-testid="presence-no-gaps">{t("no_gaps")}</p>
      )}

      <PresenceDraftOffer score={r.score} band={r.band} />

      {r.strengths.length > 0 ? (
        <section className="mt-10" aria-labelledby="presence-strengths-title" data-testid="presence-strengths">
          <Heading level={2} id="presence-strengths-title" className="mb-3">{t("strengths_heading")}</Heading>
          <ul className="flex flex-col gap-2">
            {r.strengths.map((s) => (
              <li key={s.question} className="flex items-center gap-2">
                <Check size={18} weight="bold" className="shrink-0 text-primary" aria-hidden="true" />
                {t(`works.${s.question}`)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-12 rounded-lg bg-primary px-5 py-8 text-center text-white" data-testid="presence-cta-band">
        <Heading level={2} className="mb-3 !text-white">{t("cta_heading")}</Heading>
        <p className="mx-auto mb-6 max-w-md leading-relaxed text-white/90">{t("cta_body")}</p>
        <Link href={REGISTER} className={`${buttonLook("secondary", "lg")} w-full bg-surface-card hover:!bg-background active:!bg-background-alt sm:w-auto`} onClick={onCta} data-testid="presence-cta">
          {t("cta")}
        </Link>
        <p className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-3">
          <Link href="/join/tools" className="tap-area text-sm text-white underline underline-offset-4" data-testid="presence-tools-link">{tf("tools")}</Link>
          <Link href={ORDERS_GUIDE_PATH} className="tap-area text-sm text-white underline underline-offset-4">{t("cta_orders")}</Link>
        </p>
      </section>

      <PresenceActions score={r.score} onRestart={onRestart} />
    </div>
  );
}
