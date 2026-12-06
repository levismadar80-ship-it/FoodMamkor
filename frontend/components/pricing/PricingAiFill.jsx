// @ts-check
"use client";
/**
 * Module:   PricingAiFill
 * Purpose:  «ספרו במילים או הדביקו את ההודעה» on the pricing calculator
 *           (MEH-4124 v2): the owner writes her costs in her own words, or
 *           pastes the message she was asked a price in, and the calculator
 *           fills with the numbers the text writes. What the text left out is
 *           listed as a question, and its step opens (the host does that).
 * Touches:  POST /pricing/ai-fill (public, per-IP limit; nothing is stored).
 * Does NOT: decide values (lib/pricing-draft.js), read the text
 *           (backend/app/services/pricing_reader.py) or price anything.
 * Related:  components/FormFillBox.jsx (REUSES: the write → read → draft flow,
 *           the 20-character floor) · components/pricing/PricingStep.jsx
 *           (the same native <details> card).
 */
import { useState } from "react";
import { NotePencil } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import { FillPricingCalculatorPricingAiFillPostResponse as PricingFillOut } from "@/lib/generated/api.zod";

// REUSES: FormFillBox.jsx TEXT_MIN / TEXT_MAX — the server's 20–6,000 (schemas/page_fill.py).
const TEXT_MIN = 20;
const TEXT_MAX = 6000;

/** @typedef {(k: string, v?: Record<string, string | number>) => string} T */
/** @typedef {{ filled: number, missing: string[] }} Outcome */

/**
 * The read: the draft, or a message to show. Rule 19: parsed before use.
 * @param {string} text @param {T} t
 * @returns {Promise<{ draft?: Record<string, unknown>, error?: string }>}
 */
async function readText(text, t) {
  try {
    const res = await api.post("/pricing/ai-fill", { text });
    const parsed = PricingFillOut.safeParse(res.data);
    if (!parsed.success) return { error: t("ai_fill.failed") };
    return { draft: /** @type {Record<string, unknown>} */ (parsed.data.draft) };
  } catch (err) {
    return { error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("ai_fill.failed") };
  }
}

/** What was filled and what is still a question. @param {{ outcome: Outcome, t: T }} props */
function FillOutcome({ outcome, t }) {
  return (
    <div data-testid="pricing-ai-outcome" role="status" className="space-y-1 text-sm">
      <p className="text-text">{t("ai_fill.filled", { count: outcome.filled })}</p>
      {outcome.missing.length > 0 && (
        <>
          <p className="font-semibold text-text">{t("ai_fill.missing")}</p>
          <ul className="list-disc ps-5 text-text" data-testid="pricing-ai-missing">
            {outcome.missing.map((f) => <li key={f}>{t(`fields.${f}.label`)}</li>)}
          </ul>
          <p className="text-fg-muted">{t("ai_fill.missing_hint")}</p>
        </>
      )}
    </div>
  );
}

/**
 * @param {{ t: T, onDraft: (draft: Record<string, unknown>) => Outcome | null }} props
 *   onDraft: applies the draft; null when the text gave nothing to fill
 */
export default function PricingAiFill({ t, onDraft }) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState(/** @type {Outcome | null} */ (null));

  const read = async () => {
    setError("");
    setOutcome(null);
    setReading(true);
    const { draft, error: failed } = await readText(text, t);
    setReading(false);
    if (!draft) return setError(failed ?? t("ai_fill.failed"));
    const done = onDraft(draft);
    // Nothing found: say so and keep the text, so she can add to it.
    if (!done) return setError(t("ai_fill.empty"));
    setOutcome(done);
  };

  return (
    <details data-testid="pricing-ai-fill" className="group mt-4 rounded-lg border border-border bg-background-alt">
      <summary className="flex min-h-touch cursor-pointer list-none items-start gap-2 rounded-lg px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <NotePencil size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
        <span className="min-w-0">
          <span className="block font-semibold text-text underline-offset-4 group-hover:underline">{t("ai_fill.title")}</span>
          <span className="block text-sm text-fg-muted">{t("ai_fill.intro")}</span>
        </span>
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <Textarea
          label={t("ai_fill.label")}
          placeholder={t("ai_fill.placeholder")}
          rows={5}
          maxLength={TEXT_MAX}
          value={text}
          onChange={(/** @type {any} */ e) => setText(e.target.value)}
          data-testid="pricing-ai-text"
        />
        {error && <InlineMessage tone="error" size="sm">{error}</InlineMessage>}
        <Button onClick={read} loading={reading} disabled={text.trim().length < TEXT_MIN} data-testid="pricing-ai-read">
          {reading ? t("ai_fill.reading") : t("ai_fill.read")}
        </Button>
        {outcome && <FillOutcome outcome={outcome} t={t} />}
      </div>
    </details>
  );
}
