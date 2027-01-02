// @ts-check
"use client";
/**
 * Module:   CostCalculator
 * Purpose:  «לחשב כמה זה עולה לי» beside the product form's cost fields
 *           (MEH-4896): five questions in place (ingredients for one batch,
 *           units from it, work minutes, value of an hour, packaging per
 *           unit), and «למלא את המספרים האלה בשדות» fills both cost fields, so an
 *           owner who does not know her cost does not leave the form.
 * Does NOT: suggest a price, count waste, overhead, VAT or a fee (the full
 *           calculator in the pricing guide does, and the panel links to it),
 *           or save anything (ProductsSection saves the form). The answers
 *           stay when the panel closes, until «פרטים נוספים» or the form closes.
 * Related:  lib/pricing-calculator.js computeUnitPrice (the one formula),
 *           components/dashboard/ProductCostFields.jsx (mount + fields),
 *           lib/pricing-calculator-copy.js: the guide's calculator reads these
 *           same questions (cost_calc_fields), so there is one copy of them.
 * History:  MEH-4896 (creation, 27/12/2026).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Link as LocaleLink } from "@/i18n/navigation";
import { computeUnitPrice, parseCostInput } from "@/lib/pricing-calculator"; // REUSES: the guide's pricing formula
import { shekelsPlain } from "@/lib/product-orders"; // REUSES: how the cost fields write an amount
import { shekelsToAgorot } from "@/lib/money";
import ActionRow from "@/components/ui/ActionRow";
import { surfaceLook } from "@/components/ui/surface-look";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { MARKET } from "@/lib/site-region";
import OptionalMark from "@/components/ui/OptionalMark";
import { NEW_WINDOW_ID } from "@/components/ui/NewWindowHint";

const CALCULATOR_HREF = "/about/for-businesses/guides/product-pricing";
const HUNDRED_GRAMS_IN_KILO = 10;
/** The branch of the result sentence's `unit` select. @type {Record<string, string>} */
const UNIT_WORD = { kg: "kg", "100g": "g100" };
/** `weighed`: asked in kilos when the product is priced by weight.
 * @type {{ name: string, money?: boolean, helper?: boolean, weighed?: boolean }[]} */
const FIELDS = [
  { name: "ingredients", money: true },
  { name: "units", helper: true, weighed: true },
  { name: "minutes" },
  { name: "hourlyRate", money: true, helper: true },
  { name: "packaging", money: true, weighed: true },
];

/** Without these two there is no cost to show; the rest only make it more exact. */
const NEEDED = new Set(["ingredients", "units"]);

/** A shekel amount as the cost fields write it («5», «10.50»).
 * @param {number} shekels */
const fieldText = (shekels) => shekelsPlain(shekelsToAgorot(shekels));

/** The guide's formula with nothing added: no waste, fixed costs, profit, fee or VAT. */
const COST_ONLY = { wastePct: 0, overheadPct: 0, profitPct: 0, feePct: 0, vat: false, packSize: 1 };
/** An answer she did not give is unknown, not zero («0» is an answer).
 * @param {unknown} raw */
const answered = (raw) => String(raw ?? "").trim() !== "";
/** @param {unknown} raw */
const unreadable = (raw) => answered(raw) && Number.isNaN(parseCostInput(raw));

/**
 * One sold unit's cost from the five answers, a part being null while its
 * answers are missing: materials need the ingredients and the batch yield,
 * work needs the minutes, the hourly wage and the yield. null when an answer
 * is not a number. By weight the yield is in kilos; a price per 100 g gets a tenth.
 * @param {Record<string, string>} answers
 * @param {string | null} [priceUnit]
 * @returns {{ materials: number | null, labour: number | null } | null}
 */
export function unitCostFromAnswers(answers, priceUnit) {
  if (FIELDS.some(({ name }) => unreadable(answers[name]))) return null;
  const { units, ingredients, packaging, minutes, hourlyRate } = answers;
  const per = priceUnit === "100g" ? HUNDRED_GRAMS_IN_KILO : 1;
  // Two calls, so a rounding remainder never moves between materials and work.
  // `per` goes in before the formula, which rounds once.
  const partOf = (/** @type {Record<string, unknown>} */ part) =>
    computeUnitPrice({ ...COST_ONLY, units: parseCostInput(units) * per, ...part })?.price ?? null;
  return {
    materials: answered(ingredients) ? partOf({ ingredients, packaging: parseCostInput(packaging) / per }) : null,
    labour: answered(minutes) && answered(hourlyRate) ? partOf({ minutes, hourlyRate }) : null,
  };
}

/** More than a cost field takes, so it is never written over what she typed.
 * @param {{ materials: number | null, labour: number | null } | null} cost @param {number} max */
const overCap = (cost, max) => Math.max(cost?.materials ?? 0, cost?.labour ?? 0) > max;

/** Which result sentence fits.
 * @param {{ materials: number | null, labour: number | null } | null} cost @param {number} max */
function resultKey(cost, max) {
  if (overCap(cost, max)) return "cost_calc_too_high";
  if (cost?.materials != null) return cost.labour != null ? "cost_calc_result" : "cost_calc_result_materials";
  return cost?.labour != null ? "cost_calc_result_labour" : "cost_calc_need";
}

/** The first answer to fix or fill, for a press that has nothing to use yet.
 * @param {Record<string, string>} answers */
function firstGap(answers) {
  const wrong = FIELDS.find(({ name }) => unreadable(answers[name]));
  if (wrong) return wrong.name;
  // The yield alone is missing when either part has its own answers; a cost over the cap is mostly a wrong yield too.
  const partReady = answered(answers.ingredients) || (answered(answers.minutes) && answered(answers.hourlyRate));
  return partReady ? "units" : "ingredients";
}

/**
 * @param {{ priceUnit?: string | null, max: number, set: (patch: Record<string, any>) => void, tForm: (k: string, v?: Record<string, any>) => string }} props
 */
export default function CostCalculator({ priceUnit, max, set, tForm }) {
  const tErr = useTranslations("settings.products.errors");
  const tCommon = useTranslations("common");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [stored, setStored] = useState(/** @type {Record<string, string>} */ ({}));
  const byWeight = priceUnit === "kg" || priceUnit === "100g";
  // «10» units is not 10 kilos: an answer asked by weight is kept apart, so a changed price unit asks again.
  const keyOf = (/** @type {{ name: string, weighed?: boolean }} */ f) => (byWeight && f.weighed ? `${f.name}_kg` : f.name);
  const answers = Object.fromEntries(FIELDS.map((f) => [f.name, stored[keyOf(f)] ?? ""]));
  const cost = unitCostFromAnswers(answers, priceUnit);
  const focus = (/** @type {string} */ part) => document.getElementById(`${id}-${part}`)?.focus();
  // The button that opened it takes the focus back, or a keyboard is left nowhere.
  const close = () => { setOpen(false); focus("toggle"); };

  // Never grey: a press before there is a cost goes to the first answer it needs.
  const applyCost = () => {
    if ((cost?.materials == null && cost?.labour == null) || overCap(cost, max)) return focus(firstGap(answers));
    // A part with no answer leaves its field as it was.
    set({
      ...(cost.materials != null && { cost_materials: fieldText(cost.materials) }),
      ...(cost.labour != null && { cost_labour: fieldText(cost.labour) }),
    });
    close();
  };
  /** Enter (or the phone's «Go») here means these numbers, not saving the product.
   * @param {import("react").KeyboardEvent<HTMLInputElement>} event */
  const onKeyDown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    applyCost();
  };

  return (
    <div className="space-y-2">
      <Button id={`${id}-toggle`} variant="secondary" size="sm" data-testid="cost-calc-open" aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined} onClick={() => setOpen(!open)}>
        {tForm("cost_calc_open")}
      </Button>
      {open && (
        <div id={`${id}-panel`} data-testid="cost-calc" className={`${surfaceLook("sand", "card")} space-y-4 p-3`}>
          {FIELDS.map((item) => {
            const { name, money, helper, weighed } = item;
            const copy = `${byWeight && weighed ? "cost_calc_fields_kg" : "cost_calc_fields"}.${name}`;
            return (
              <Input
                key={name}
                id={`${id}-${name}`}
                data-testid={`cost-calc-${name}`}
                size="sm"
                inputMode="decimal"
                required={NEEDED.has(name)}
                label={NEEDED.has(name) ? tForm(`${copy}.label`) : <>{tForm(`${copy}.label`)} <OptionalMark /></>}
                helperText={helper ? tForm(`${copy}.helper`) : undefined}
                error={unreadable(answers[name]) ? tErr(money ? "cost_invalid" : "number_invalid") : undefined}
                startAdornment={money ? MARKET.currencySymbol : undefined}
                autoComplete="off"
                value={answers[name]}
                onKeyDown={onKeyDown}
                onChange={(event) => setStored((prev) => ({ ...prev, [keyOf(item)]: event.target.value }))}
              />
            );
          })}
          <p className="font-body-sm text-sm text-text-primary" data-testid="cost-calc-result" aria-live="polite">
            {/* null = an answer is not a number, and its own field says so. */}
            {cost && tForm(resultKey(cost, max), {
              max,
              unit: UNIT_WORD[priceUnit ?? ""] ?? "other",
              materials: fieldText(cost?.materials ?? 0),
              labour: fieldText(cost?.labour ?? 0),
            })}
          </p>
          <ActionRow>
            <Button variant="primary" size="sm" data-testid="cost-calc-use" onClick={applyCost}>
              {tForm("cost_calc_use")}
            </Button>
            <Button variant="outlined" size="sm" data-testid="cost-calc-close" onClick={close}>
              {tCommon("aria.close")}
            </Button>
          </ActionRow>
          <LocaleLink href={CALCULATOR_HREF} target="_blank" aria-describedby={NEW_WINDOW_ID} className="inline-flex min-h-11 items-center font-body-sm text-sm text-primary text-link hover:text-primary-dark" data-testid="product-cost-calculator-link">
            {tForm("cost_calc_full")}
          </LocaleLink>
        </div>
      )}
    </div>
  );
}
