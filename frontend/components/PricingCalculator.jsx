// @ts-check
"use client";
/**
 * Module:   PricingCalculator
 * Purpose:  The calculator inside the «איך לתמחר מוצר» guide (MEH-4124): costs
 *           in five parts, a suggested price per unit out, updated as
 *           the owner types. A second mode prices a large order (an event): a
 *           quantity and one delivery charge give the order total. Starts on
 *           the guide's jam-jar example (35₪).
 * Touches:  no request; what is typed is kept in this browser only
 *           (lib/use-pricing-sheet.js).
 * Copy:     `guides` is a server-only namespace (lib/client-messages.js), so
 *           the guide page reads `guides.pricing_calculator` on the server and
 *           hands it down as `copy`; nothing extra ships on other pages.
 * Does NOT: hold the math (lib/pricing-calculator.js), the list of ingredients
 *           (pricing/IngredientList.jsx), the check of today's price
 *           (pricing/PriceCheck.jsx), the step card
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
 *           · 30/12 (Sapir «כן, הכול», then «שעדיין יהיה פשוט»): ingredients one
 *           by one, kept in the browser, today's price checked; what may stay
 *           empty says so.
 */
import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createTranslator, useLocale, useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import SourceLink from "@/components/ui/SourceLink";
import { EXEMPT_DEALER_URL } from "@/lib/outside-sources";
import { numberFormat } from "@/lib/intl-cache";
import Input from "@/components/ui/Input";
import OptionalMark from "@/components/ui/OptionalMark";
import PillChoice from "@/components/ui/PillChoice";
import Button from "@/components/ui/Button";
import IngredientList from "@/components/pricing/IngredientList";
import PriceCheck from "@/components/pricing/PriceCheck";
import PricingStep from "@/components/pricing/PricingStep";
import PricingResultBar from "@/components/pricing/PricingResultBar";
import PricingSummary from "@/components/pricing/PricingSummary";
import PricingAiFill from "@/components/pricing/PricingAiFill";
import { ingredientsTotal, isBlank, newIngredient } from "@/lib/pricing-ingredients";
import { offerUndo } from "@/lib/offer-undo";
import { exampleSheet, usePricingSheet } from "@/lib/use-pricing-sheet";
import { applyDraft, draftFields, fieldKey, nowFrom } from "@/lib/pricing-draft";
import {
  checkPrice,
  computeUnitPrice,
  EXEMPT_DEALER_CEILING_ILS,
  EXEMPT_DEALER_CEILING_YEAR,
  packSizeOf,
  parseCostInput,
  PRICING_EXAMPLE,
  VAT_RATE,
} from "@/lib/pricing-calculator";

const VAT_PCT = Math.round(VAT_RATE * 100);

/** @typedef {import("@/lib/pricing-ingredients").Ingredient} Ingredient */
/** @typedef {(k: string, v?: Record<string, string | number>) => string} T */

/** Field → the text at its start (₪ or %), whether it has a helper line, and
 * whether it may stay empty (most products have none of it). */
const FIELD = {
  ingredients: { adorn: MARKET.currencySymbol, helper: true },
  units: { adorn: "", helper: true },
  wastePct: { adorn: "%", helper: true, optional: true },
  packSize: { adorn: "", helper: true, optional: true },
  minutes: { adorn: "", helper: false },
  hourlyRate: { adorn: MARKET.currencySymbol, helper: true },
  packaging: { adorn: MARKET.currencySymbol, helper: true },
  delivery: { adorn: MARKET.currencySymbol, helper: true, optional: true },
  quantity: { adorn: "", helper: true },
  overheadPct: { adorn: "%", helper: true },
  profitPct: { adorn: "%", helper: true },
  feePct: { adorn: "%", helper: true, optional: true },
};

/** The five steps, in the order an owner thinks in (MEH-4124 walkthrough). */
const STEPS = [
  { key: "materials", fields: ["ingredients", "units", "wastePct"] },
  { key: "labour", fields: ["minutes", "hourlyRate"] },
  { key: "packaging", fields: ["packSize", "packaging", "delivery"] },
  { key: "overhead", fields: ["overheadPct"] },
  { key: "profit", fields: ["profitPct", "feePct"] },
];

/** @type {Set<string>} */
const OPTIONAL = new Set(Object.entries(FIELD).filter(([, f]) => "optional" in f).map(([name]) => name));

/** @param {{ name: keyof typeof FIELD, values: Record<string, string>, set: (n: string, v: string) => void, t: T, byWeight?: boolean, example?: boolean }} props
 *   example: its number is still the example's, beside numbers of her own */
function PricingField({ name, values, set, t, byWeight = false, example = false }) {
  const f = FIELD[name];
  const base = fieldKey(name, packSizeOf(values.packSize) > 1, byWeight);
  const helper = [example ? t("from_example") : "", f.helper ? t(`${base}.helper`) : ""].filter(Boolean).join(" ");
  return (
    <Input
      name={name}
      type="text"
      inputMode="decimal"
      dir="ltr"
      // A bare number starts where its label starts, as one with a sign does.
      className={f.adorn ? undefined : "text-end [html[dir=ltr]_&]:text-start"}
      label={OPTIONAL.has(name) ? <>{t(`${base}.label`)} <OptionalMark /></> : t(`${base}.label`)}
      helperText={helper || undefined}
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

/** A closed step's line. Once she has typed, a step whose numbers are all still
 * the jam jar's says so: they count in her price (a first-use check, 30/12,
 * took the jar's box for her own). @param {typeof STEPS[number]} s @param {Record<string, string>} v
 * @param {{ event: boolean, vat: boolean, byWeight: boolean, isExample: (name: string) => boolean }} o @param {T} t */
function closedLine(s, v, { isExample, ...o }, t) {
  // A list with a number missing has no sum yet; «0» would read as free.
  if (s.key === "materials" && v.ingredients === "") return "";
  const text = stepSummary(s.key, v, o, t);
  return s.fields.every((name) => OPTIONAL.has(name) || isExample(name)) ? t("summaries.example", { text }) : text;
}

/** What the price bar asks for when there is no price.
 * @param {{ invalid: boolean, event: boolean, list: Ingredient[] | null }} state list: the ingredients, when they have no sum */
function emptyKeyOf({ invalid, event, list }) {
  if (invalid) return "fix_fields";
  if (list) return list.every(isBlank) ? "empty_items" : "empty_item";
  return event ? "empty_event" : "empty";
}

/** @param {{ copy: Record<string, unknown> }} props */
export default function PricingCalculator({ copy }) {
  const locale = useLocale();
  // The copy arrives as plain JSON, so the translator is typed by hand.
  const t = /** @type {T} */ (/** @type {unknown} */ (createTranslator({ locale, messages: { calc: copy }, namespace: "calc" })));
  const tRoot = useTranslations();
  const { sheet, change, kept, restored } = usePricingSheet();
  const { event, vat, byWeight, byItem, items } = sheet; // byWeight, 10/12: a batch sold by the kilo; price, order and quote are per kilo
  const total = byItem ? ingredientsTotal(items) : null;
  // The list's sum takes the place of the one she would have typed.
  const values = byItem ? { ...sheet.values, ingredients: total ?? "" } : sheet.values;
  const own = new Set(sheet.own);
  const isExample = (/** @type {string} */ name) => own.size > 0 && !own.has(name) && !OPTIONAL.has(name) && values[name] !== "";
  // Fields the owner's text left out (PricingAiFill): their steps stay open.
  const [asked, setAsked] = useState(/** @type {string[]} */ ([]));
  const put = (/** @type {Partial<import("@/lib/use-pricing-sheet").Sheet>} */ part) => change((s) => ({ ...s, ...part }));
  const set = (/** @type {string} */ name, /** @type {string} */ value) =>
    change((s) => ({ ...s, values: { ...s.values, [name]: value }, own: [...new Set([...s.own, name])] }));
  const setItems = (/** @type {(old: Ingredient[]) => Ingredient[]} */ fn) =>
    change((s) => ({ ...s, items: fn(s.items), own: [...new Set([...s.own, "ingredients"])] }));
  const materials = useRef(/** @type {HTMLDivElement | null} */ (null));
  const setByItem = (/** @type {boolean} */ on) => change((s) => {
    if (on) return { ...s, byItem: true, items: s.items.length > 0 ? s.items : [newIngredient([])] };
    // Back to one sum: it starts from what the list came to, and the list waits.
    return { ...s, byItem: false, values: { ...s.values, ingredients: ingredientsTotal(s.items) ?? s.values.ingredients } };
  });
  /** The button she pressed is gone, so the focus goes on to what took its place. @param {boolean} on */
  const switchTo = (on) => {
    flushSync(() => setByItem(on));
    /** @type {HTMLElement | null | undefined} */ (materials.current?.querySelector("input, button"))?.focus();
  };
  // A field that is not a number would count as 0 and show a price that is
  // silently too low, so the bar asks for the fix instead (MEH-4124 review).
  const visible = Object.keys(FIELD).filter((name) => ((name !== "delivery" && name !== "quantity") || event) && (name !== "packSize" || !byWeight));
  const invalid = visible.some((name) => isBad(values[name]));
  const noItems = byItem && total === null;
  const input = { ...values, event, vat, byWeight };
  const result = invalid || noItems ? null : computeUnitPrice(input);
  const emptyKey = emptyKeyOf({ invalid, event, list: noItems ? items : null });
  // Bumped on reset, so the fill box drops its «מילאנו / חסר לנו» lines too.
  const [round, setRound] = useState(0);
  const undoable = (/** @type {string} */ message, /** @type {() => void} */ undo) =>
    offerUndo({ id: "pricing-undo", message, label: tRoot("common.undo"), failed: tRoot("error.generic"), retry: tRoot("error.retry"), undo });
  const reset = () => {
    const before = sheet;
    change(exampleSheet);
    setAsked([]);
    setRound((r) => r + 1);
    undoable(t("reset_done"), () => change(() => before));
  };
  const onRemoved = (/** @type {Ingredient} */ item, /** @type {number} */ at) =>
    undoable(t("items.removed"), () => setItems((old) => [...old.slice(0, at), item, ...old.slice(at)]));
  const fillFromText = (/** @type {Record<string, unknown>} */ draft) => {
    // A list that happens to come to the example's number is still hers.
    const example = byItem ? { ...PRICING_EXAMPLE, ingredients: "-" } : PRICING_EXAMPLE;
    const next = applyDraft(values, draft, example);
    if (next.filled === 0) return null;
    const given = draftFields(draft);
    // Applied to the values as they are now: a field typed while the text
    // was being read keeps what she typed unless the text gives it.
    change((s) => ({
      ...s,
      values: applyDraft(s.values, draft, example).values,
      own: [...new Set([...s.own, ...given])],
      // The text gave one sum for the ingredients: it shows, the list waits.
      byItem: s.byItem && !given.includes("ingredients"),
      event: next.event ?? s.event,
      vat: next.vat ?? s.vat,
      // A batch that makes 2.5 is kilos, not units: sell it by weight.
      byWeight: s.byWeight || (typeof draft.units === "number" && !Number.isInteger(draft.units)),
    }));
    setAsked(next.missing);
    return { filled: next.filled, missing: next.missing };
  };

  return (
    <section aria-labelledby="pricing-calculator-title" data-testid="pricing-calculator" className="my-6 border border-border bg-surface-card p-4 sm:p-6">
      <Heading level={2} size={3} variant="editorial" className="text-primary-dark scroll-mt-24" id="pricing-calculator-title">{t("title")}</Heading>
      <p className="mt-1 mb-4 max-w-read text-base text-text/90">{t(restored ? "saved" : "intro")}</p>
      <PillChoice
        label={t("mode.label")}
        hideLabel
        testId="pricing-mode"
        value={event ? "event" : "unit"}
        onChange={(m) => put({ event: m === "event" })}
        options={[{ value: "unit", label: t("mode.unit") }, { value: "event", label: t("mode.event") }]}
      />
      <PricingAiFill key={round} t={t} onDraft={fillFromText} now={nowFrom(values, own)} packed={!byWeight && packSizeOf(values.packSize) > 1} byWeight={byWeight} />
      {event && <div className="mt-3"><PricingField name="quantity" values={values} set={set} t={t} byWeight={byWeight} example={isExample("quantity")} /></div>}
      {/* A focused field scrolls clear of the bar below it and the BottomNav. */}
      <div className="mt-4 space-y-2.5 [&_input]:scroll-mb-48">
        {STEPS.map((s, i) => (
          <PricingStep key={s.key} open={i === 0 || s.fields.some((name) => isBad(values[name]) || asked.includes(name))} testId={`pricing-step-${s.key}`} title={t(`steps.${s.key}`)} summary={closedLine(s, values, { event, vat, byWeight, isExample }, t)}>
            {s.key === "materials" && (
              <div className="sm:col-span-2">
                <PillChoice
                  label={t("sell.label")}
                  testId="pricing-sell"
                  value={byWeight ? "kg" : "unit"}
                  onChange={(m) => put({ byWeight: m === "kg" })}
                  options={[{ value: "unit", label: t("sell.unit") }, { value: "kg", label: t("sell.kg") }]}
                />
              </div>
            )}
            {s.fields
              .filter((name) => (name !== "delivery" || event) && (name !== "packSize" || !byWeight))
              .map((name) => name === "ingredients"
                ? (
                  <div key={name} ref={materials} className="sm:col-span-2">
                    {byItem
                      ? <IngredientList items={items} total={total} onItems={setItems} onRemoved={onRemoved} onSum={() => switchTo(false)} t={t} />
                      : (
                        <>
                          <PricingField name="ingredients" values={values} set={set} t={t} byWeight={byWeight} example={isExample("ingredients")} />
                          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => switchTo(true)}>{t("items.to_list")}</Button>
                        </>
                      )}
                  </div>
                )
                : <PricingField key={name} name={/** @type {keyof typeof FIELD} */ (name)} values={values} set={set} t={t} byWeight={byWeight} example={isExample(name)} />)}
            {s.key === "profit" && (
              <div className="sm:col-span-2">
                <PillChoice
                  label={t("vat.label")}
                  testId="pricing-vat"
                  value={vat ? "licensed" : "exempt"}
                  onChange={(m) => put({ vat: m === "licensed" })}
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
      {result && (
        <PricingSummary result={result} vat={vat} onReset={reset} t={t}>
          {/* An order has a price of its own, not the one she charges every day. */}
          {!event && <PriceCheck check={checkPrice(input, sheet.charged)} sold={byWeight ? "kg" : result.perUnit === null ? "unit" : "pack"} charged={sheet.charged} onCharged={(charged) => put({ charged })} t={t} />}
        </PricingSummary>
      )}
      {/* Kept numbers outlive a refresh, so a stuck page needs its way back too. */}
      {!result && kept && <Button type="button" size="sm" variant="secondary" className="mt-3" onClick={reset}>{t("reset")}</Button>}
      {kept && !restored && <p className="mt-3 text-sm text-fg-muted" data-testid="pricing-saved">{t("saved")}</p>}
      <PricingResultBar result={result} emptyText={t(emptyKey)} t={t} />
    </section>
  );
}
