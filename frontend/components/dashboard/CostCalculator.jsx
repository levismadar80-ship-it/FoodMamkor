// @ts-check
"use client";
/**
 * Module:   CostCalculator
 * Purpose:  «לחשב כמה זה עולה לי» beside the product form's cost fields
 *           (MEH-4896): five questions in place (ingredients for one batch,
 *           units from it, work minutes, value of an hour, packaging per
 *           unit), and «להשתמש במספרים האלה» fills both cost fields, so an
 *           owner who does not know her cost does not leave the form.
 * Does NOT: suggest a price, count waste, overhead, VAT or a fee (the full
 *           calculator in the pricing guide does, and the panel links to it),
 *           or save anything (ProductsSection saves the form). The answers
 *           stay while the form is open, so closing the panel loses nothing.
 * Related:  lib/pricing-calculator.js computeUnitPrice (the one formula),
 *           components/dashboard/ProductCostFields.jsx (mount + fields),
 *           messages guides.pricing_calculator.fields: the guide's wording. The
 *           dashboard does not ship `guides` (server-only), so cost_calc_fields
 *           repeats it and CostCalculator.test.jsx holds the two together.
 * History:  MEH-4896 (creation, 27/12/2026).
 */

import { useId, useState } from "react";
import { Link as LocaleLink } from "@/i18n/navigation";
import { computeUnitPrice } from "@/lib/pricing-calculator"; // REUSES: the guide's pricing formula
import { shekelsPlain } from "@/lib/product-orders"; // REUSES: how the cost fields write an amount
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { MARKET } from "@/lib/site-region";

const CALCULATOR_HREF = "/about/for-businesses/guides/product-pricing";
const AGOROT = 100;
/** @type {{ name: string, money?: boolean, helper?: boolean }[]} */
const FIELDS = [
  { name: "ingredients", money: true },
  { name: "units", helper: true },
  { name: "minutes" },
  { name: "hourlyRate", money: true, helper: true },
  { name: "packaging", money: true },
];

/** A shekel amount as the cost fields write it («5», «10.50»).
 * @param {number} shekels */
const fieldText = (shekels) => shekelsPlain(Math.round(shekels * AGOROT));

/**
 * One unit's materials-and-packaging and labour, from the five answers; null
 * until the batch yield is filled (a per-unit cost needs it).
 * @param {Record<string, string>} answers
 * @returns {{ materials: number, labour: number } | null}
 */
export function unitCostFromAnswers(answers) {
  const result = computeUnitPrice({ ...answers, wastePct: 0, overheadPct: 0, profitPct: 0, feePct: 0, vat: false, packSize: 1 });
  if (!result) return null;
  const { materials, packaging, labour } = result.parts;
  return { materials: Math.round((materials + packaging) * AGOROT) / AGOROT, labour };
}

/**
 * @param {{ set: (patch: Record<string, any>) => void, tForm: (k: string, v?: Record<string, any>) => string }} props
 */
export default function CostCalculator({ set, tForm }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState(/** @type {Record<string, string>} */ ({}));
  const cost = unitCostFromAnswers(answers);

  if (!open) {
    return (
      <Button variant="secondary" size="sm" data-testid="cost-calc-open" aria-expanded={false} onClick={() => setOpen(true)}>
        {tForm("cost_calc_open")}
      </Button>
    );
  }

  // Never grey: a press before there is a cost goes to the first answer it needs.
  const use = () => {
    if (!cost?.materials && !cost?.labour) {
      document.getElementById(`${id}-${cost ? "ingredients" : "units"}`)?.focus();
      return;
    }
    // A part she did not answer is unknown, not free: its field stays as it was.
    set({
      ...(cost.materials > 0 && { cost_materials: fieldText(cost.materials) }),
      ...(cost.labour > 0 && { cost_labour: fieldText(cost.labour) }),
    });
    setOpen(false);
  };

  return (
    <div data-testid="cost-calc" className="space-y-2 rounded-lg border border-border bg-surface-muted p-3">
      {FIELDS.map(({ name, money, helper }) => (
        <Input
          key={name}
          id={`${id}-${name}`}
          data-testid={`cost-calc-${name}`}
          size="sm"
          inputMode="decimal"
          label={tForm(`cost_calc_fields.${name}.label`)}
          helperText={helper ? tForm(`cost_calc_fields.${name}.helper`) : undefined}
          startAdornment={money ? MARKET.currencySymbol : undefined}
          value={answers[name] ?? ""}
          onChange={(event) => setAnswers((prev) => ({ ...prev, [name]: event.target.value }))}
        />
      ))}
      <p className="font-body-sm text-sm text-text-primary" data-testid="cost-calc-result" aria-live="polite">
        {cost ? tForm("cost_calc_result", { materials: fieldText(cost.materials), labour: fieldText(cost.labour) }) : tForm("cost_calc_need_units")}
      </p>
      <ActionRow>
        <Button variant="primary" size="sm" data-testid="cost-calc-use" onClick={use}>
          {tForm("cost_calc_use")}
        </Button>
        <Button variant="outlined" size="sm" data-testid="cost-calc-close" onClick={() => setOpen(false)}>
          {tForm("cost_calc_close")}
        </Button>
      </ActionRow>
      <LocaleLink href={CALCULATOR_HREF} target="_blank" className="font-body-sm text-sm text-primary underline" data-testid="product-cost-calculator-link">
        {tForm("cost_calc_full")}
      </LocaleLink>
    </div>
  );
}
