// @ts-check
"use client";
/**
 * Module:   PricingCalculator
 * Purpose:  The calculator inside the «איך לתמחר מוצר» guide (MEH-4124): costs
 *           in five numbered steps, a suggested price per unit out, updated as
 *           the owner types. A second mode prices a large order (an event): a
 *           quantity and one delivery charge give the order total. Starts on
 *           the guide's jam-jar example (35₪).
 * Touches:  nothing — no request, no storage; the numbers stay in the page.
 * Copy:     `guides` is a server-only namespace (lib/client-messages.js), so
 *           the guide page reads `guides.pricing_calculator` on the server and
 *           hands it down as `copy`; nothing extra ships on other pages.
 * Does NOT: hold the math (lib/pricing-calculator.js), the step card
 *           (pricing/PricingStep.jsx), the price bar (pricing/PricingResultBar.jsx)
 *           or the breakdown and quote (pricing/PricingSummary.jsx).
 * Related:  The parts follow the free calculators of Craftybase (Etsy), Big
 *           Cartel and Toast's bakery pricing guide: waste, fixed costs,
 *           payment fees, wholesale/large-order pricing (research 6/12).
 * History:  MEH-4124 (creation, 1/12) · v2 6/12: steps, waste, payment fee,
 *           VAT, event order, bottom bar, quote copy. · v2 AI helper 6/12:
 *           «ספרו במילים» (pricing/PricingAiFill.jsx) fills the steps and opens
 *           the ones whose numbers the text left out. · 10/12 (Sapir «שניהם»):
 *           «כמה יחידות במארז» in step 3; above 1 every price is per pack.
 */
import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useState } from "react";
import { createTranslator, useLocale } from "next-intl";
import Heading from "@/components/ui/Heading";
import SourceLink from "@/components/ui/SourceLink";
import { EXEMPT_DEALER_URL } from "@/lib/outside-sources";
import { numberFormat } from "@/lib/intl-cache";
import Input from "@/components/ui/Input";
import PillChoice from "@/components/ui/PillChoice";
import PricingStep from "@/components/pricing/PricingStep";
import PricingResultBar from "@/components/pricing/PricingResultBar";
import PricingSummary from "@/components/pricing/PricingSummary";
import PricingAiFill from "@/components/pricing/PricingAiFill";
import { applyDraft, draftFields, fieldKey, nowFrom } from "@/lib/pricing-draft";
import {
  computeUnitPrice,
  EXEMPT_DEALER_CEILING_ILS,
  EXEMPT_DEALER_CEILING_YEAR,
  packSizeOf,
  parseCostInput,
  PRICING_EXAMPLE,
  VAT_RATE,
} from "@/lib/pricing-calculator";

const VAT_PCT = Math.round(VAT_RATE * 100);

/** @typedef {(k: string, v?: Record<string, string | number>) => string} T */

/** Field → the text at its start (₪ or %), and whether it has a helper line. */
const FIELD = {
  ingredients: { adorn: MARKET.currencySymbol, helper: true },
  units: { adorn: "", helper: true },
  wastePct: { adorn: "%", helper: true },
  packSize: { adorn: "", helper: true },
  minutes: { adorn: "", helper: false },
  hourlyRate: { adorn: MARKET.currencySymbol, helper: true },
  packaging: { adorn: MARKET.currencySymbol, helper: true },
  delivery: { adorn: MARKET.currencySymbol, helper: true },
  quantity: { adorn: "", helper: true },
  overheadPct: { adorn: "%", helper: true },
  profitPct: { adorn: "%", helper: true },
  feePct: { adorn: "%", helper: true },
};

/** The five steps, in the order an owner thinks in (MEH-4124 walkthrough). */
const STEPS = [
  { key: "materials", fields: ["ingredients", "units", "wastePct"] },
  { key: "labour", fields: ["minutes", "hourlyRate"] },
  { key: "packaging", fields: ["packSize", "packaging", "delivery"] },
  { key: "overhead", fields: ["overheadPct"] },
  { key: "profit", fields: ["profitPct", "feePct"] },
];

/** @param {{ name: keyof typeof FIELD, values: Record<string, string>, set: (n: string, v: string) => void, t: T, byWeight?: boolean }} props */
function PricingField({ name, values, set, t, byWeight = false }) {
  const f = FIELD[name];
  const base = fieldKey(name, packSizeOf(values.packSize) > 1, byWeight);
  return (
    <Input
      name={name}
      type="text"
      inputMode="decimal"
      dir="ltr"
      label={t(`${base}.label`)}
      helperText={f.helper ? t(`${base}.helper`) : undefined}
      startAdornment={f.adorn || undefined}
      value={values[name]}
      error={isBad(values[name]) ? t("invalid") : undefined}
      onChange={(e) => set(name, e.target.value)}
    />
  );
}

/** @param {string} raw */
const isBad = (raw) => Number.isNaN(parseCostInput(raw));

/** A share that is set (above 0) is added to its step's closed line. @param {string} base @param {string} raw @param {string} key @param {T} t */
function withShare(base, raw, key, t) {
  return parseCostInput(raw) > 0 ? `${base} · ${t(key, { pct: raw })}` : base;
}

/** One-line summary of a closed step. @param {string} key @param {Record<string, string>} v @param {{ event: boolean, vat: boolean, byWeight: boolean }} o @param {T} t */
function stepSummary(key, v, o, t) {
  const n = (/** @type {string} */ s) => v[s] || "0";
  if (key === "materials") return withShare(t(o.byWeight ? "summaries.materials_kg" : "summaries.materials", { ingredients: n("ingredients"), units: n("units") }), v.wastePct, "summaries.waste", t);
  if (key === "labour") return t("summaries.labour", { minutes: n("minutes"), rate: n("hourlyRate") });
  if (key === "packaging") {
    if (o.byWeight) {
      return o.event
        ? t("summaries.packaging_kg_event", { packaging: n("packaging"), delivery: n("delivery") })
        : t("summaries.packaging_kg", { packaging: n("packaging") });
    }
    const pack = packSizeOf(v.packSize);
    if (pack > 1) {
      return o.event
        ? t("summaries.packaging_pack_event", { pack, packaging: n("packaging"), delivery: n("delivery") })
        : t("summaries.packaging_pack", { pack, packaging: n("packaging") });
    }
    return o.event
      ? t("summaries.packaging_event", { packaging: n("packaging"), delivery: n("delivery") })
      : t("summaries.packaging", { packaging: n("packaging") });
  }
  if (key === "overhead") return `${n("overheadPct")}%`;
  return withShare(`${n("profitPct")}% · ${t(o.vat ? "vat.licensed_short" : "vat.exempt_short")}`, v.feePct, "summaries.fee", t);
}

/** @param {{ copy: Record<string, unknown> }} props */
export default function PricingCalculator({ copy }) {
  const locale = useLocale();
  // The copy arrives as plain JSON, so the translator is typed by hand.
  const t = /** @type {T} */ (/** @type {unknown} */ (createTranslator({ locale, messages: { calc: copy }, namespace: "calc" })));
  const [values, setValues] = useState(/** @type {Record<string, string>} */ ({ ...PRICING_EXAMPLE }));
  const [event, setEvent] = useState(false);
  const [vat, setVat] = useState(false);
  // 10/12: a batch sold by the kilo. The price, the order and the quote are per kilo.
  const [byWeight, setByWeight] = useState(false);
  // Fields the owner's text left out (PricingAiFill): their steps stay open.
  const [asked, setAsked] = useState(/** @type {string[]} */ ([]));
  // Fields she typed or a fill gave; the rest still hold the example, which
  // the «ספרו במילים» answer must not read as hers.
  const [own, setOwn] = useState(() => new Set(/** @type {string[]} */ ([])));
  const addOwn = (/** @type {string[]} */ names) => setOwn((s) => new Set([...s, ...names]));
  const set = (/** @type {string} */ name, /** @type {string} */ value) => { setValues((v) => ({ ...v, [name]: value })); addOwn([name]); };
  // A field that is not a number would count as 0 and show a price that is
  // silently too low, so the bar asks for the fix instead (MEH-4124 review).
  const visible = Object.keys(FIELD).filter((name) => ((name !== "delivery" && name !== "quantity") || event) && (name !== "packSize" || !byWeight));
  const invalid = visible.some((name) => isBad(values[name]));
  const result = invalid ? null : computeUnitPrice({ ...values, event, vat, byWeight });
  const emptyKey = invalid ? "fix_fields" : event ? "empty_event" : "empty";
  // Bumped on reset, so the fill box drops its «מילאנו / חסר לנו» lines too.
  const [round, setRound] = useState(0);
  const reset = () => { setValues({ ...PRICING_EXAMPLE }); setOwn(new Set()); setEvent(false); setVat(false); setByWeight(false); setAsked([]); setRound((r) => r + 1); };
  const fillFromText = (/** @type {Record<string, unknown>} */ draft) => {
    const next = applyDraft(values, draft, PRICING_EXAMPLE);
    if (next.filled === 0) return null;
    // Applied to the values as they are now: a field typed while the text
    // was being read keeps what she typed unless the text gives it.
    setValues((v) => applyDraft(v, draft, PRICING_EXAMPLE).values);
    addOwn(draftFields(draft));
    if (next.event !== null) setEvent(next.event);
    if (next.vat !== null) setVat(next.vat);
    // A batch that makes 2.5 is kilos, not units: sell it by weight.
    if (typeof draft.units === "number" && !Number.isInteger(draft.units)) setByWeight(true);
    setAsked(next.missing);
    return { filled: next.filled, missing: next.missing };
  };

  return (
    <section aria-labelledby="pricing-calculator-title" data-testid="pricing-calculator" className="my-6 border border-border bg-surface-card p-4 sm:p-6">
      <Heading level={2} size={3} variant="editorial" className="text-primary-dark scroll-mt-24" id="pricing-calculator-title">{t("title")}</Heading>
      <p className="mt-1 mb-4 max-w-read text-base text-text/90">{t("intro")}</p>
      <PillChoice
        label={t("mode.label")}
        hideLabel
        testId="pricing-mode"
        value={event ? "event" : "unit"}
        onChange={(m) => setEvent(m === "event")}
        options={[{ value: "unit", label: t("mode.unit") }, { value: "event", label: t("mode.event") }]}
      />
      <PricingAiFill key={round} t={t} onDraft={fillFromText} now={nowFrom(values, own)} packed={!byWeight && packSizeOf(values.packSize) > 1} byWeight={byWeight} />
      {event && <div className="mt-3"><PricingField name="quantity" values={values} set={set} t={t} byWeight={byWeight} /></div>}
      {/* A focused field scrolls clear of the bar below it and the BottomNav. */}
      <div className="mt-4 space-y-2.5 [&_input]:scroll-mb-48">
        {STEPS.map((s, i) => (
          <PricingStep key={s.key} n={i + 1} open={i === 0 || s.fields.some((name) => isBad(values[name]) || asked.includes(name))} testId={`pricing-step-${s.key}`} title={t(`steps.${s.key}`)} summary={stepSummary(s.key, values, { event, vat, byWeight }, t)}>
            {s.key === "materials" && (
              <div className="sm:col-span-2">
                <PillChoice
                  label={t("sell.label")}
                  testId="pricing-sell"
                  value={byWeight ? "kg" : "unit"}
                  onChange={(m) => setByWeight(m === "kg")}
                  options={[{ value: "unit", label: t("sell.unit") }, { value: "kg", label: t("sell.kg") }]}
                />
              </div>
            )}
            {s.fields
              .filter((name) => (name !== "delivery" || event) && (name !== "packSize" || !byWeight))
              .map((name) => <PricingField key={name} name={/** @type {keyof typeof FIELD} */ (name)} values={values} set={set} t={t} byWeight={byWeight} />)}
            {s.key === "profit" && (
              <div className="sm:col-span-2">
                <PillChoice
                  label={t("vat.label")}
                  testId="pricing-vat"
                  value={vat ? "licensed" : "exempt"}
                  onChange={(m) => setVat(m === "licensed")}
                  options={[{ value: "exempt", label: t("vat.exempt") }, { value: "licensed", label: t("vat.licensed", { rate: VAT_PCT }) }]}
                />
                <p className="mt-1 text-sm text-fg-muted">{t("vat.helper", { rate: VAT_PCT, ceiling: numberFormat("en-US").format(EXEMPT_DEALER_CEILING_ILS), ceilingYear: EXEMPT_DEALER_CEILING_YEAR })}</p>
                <SourceLink href={EXEMPT_DEALER_URL} className="tap-area mt-1 inline-block" testId="pricing-vat-source">
                  {t("vat.source")}
                </SourceLink>
              </div>
            )}
          </PricingStep>
        ))}
      </div>
      {result && <PricingSummary result={result} vat={vat} onReset={reset} t={t} />}
      <PricingResultBar result={result} emptyText={t(emptyKey)} t={t} />
    </section>
  );
}
