// @ts-check
"use client";
/**
 * Module:   PricingCalculator
 * Purpose:  The calculator inside the «איך לתמחר מוצר» guide (MEH-4124): six
 *           cost fields in, a suggested price per unit out, updated as the
 *           owner types. Starts on the guide's jam-jar example (35₪).
 * Touches:  nothing — no request, no storage; the numbers stay in the page.
 * Copy:     `guides` is a server-only namespace (lib/client-messages.js), so
 *           the guide page reads `guides.pricing_calculator` on the server and
 *           hands it down as `copy`; nothing extra ships on other pages.
 * Does NOT: hold the math (lib/pricing-calculator.js) or format shekels
 *           (lib/utils.js:formatPrice).
 * Related:  Shape follows the free calculators big platforms put next to a
 *           pricing guide (Shopify): inputs first, then one live result card
 *           with the price, the cost and the share left over.
 */
import { useState } from "react";
import { createTranslator, useLocale } from "next-intl";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import { computeUnitPrice, parseCostInput, PRICING_EXAMPLE } from "@/lib/pricing-calculator";
import { formatPrice } from "@/lib/utils";

/** Field order on screen; `shekel` puts ₪ at the field's start. */
// Batch first (ingredients, minutes, units), then per unit and rates — the
// order an owner thinks in (MEH-4124 walkthrough, 1/12).
const FIELDS = [
  { name: "ingredients", shekel: true, helper: true },
  { name: "minutes", shekel: false, helper: false },
  { name: "units", shekel: false, helper: true },
  { name: "packaging", shekel: true, helper: false },
  { name: "hourlyRate", shekel: true, helper: true },
  { name: "markupPct", shekel: false, helper: true },
];

/** @param {{ result: ReturnType<typeof computeUnitPrice>, t: (k: string, v?: Record<string, string | number>) => string }} props */
function Result({ result, t }) {
  if (!result) {
    return <p className="text-base text-text/90">{t("empty")}</p>;
  }
  return (
    <>
      <p className="text-sm text-text/90">{t("result_label")}</p>
      <p
        className="font-headline-md text-3xl font-bold leading-tight text-primary"
        data-testid="pricing-result"
        role="status"
        aria-atomic="true"
      >
        {formatPrice(result.price)}
      </p>
      <p className="mt-1 text-sm text-text/90">
        {t("breakdown", { cost: formatPrice(result.costPerUnit), extra: formatPrice(result.extraPerUnit) })}{" "}
        {t("round_hint")}
      </p>
    </>
  );
}

/** @param {{ copy: Record<string, unknown> }} props */
export default function PricingCalculator({ copy }) {
  const locale = useLocale();
  // The copy arrives as plain JSON, so the translator is typed by hand.
  const t = /** @type {(k: string, v?: Record<string, string | number>) => string} */ (
    /** @type {unknown} */ (createTranslator({ locale, messages: { calc: copy }, namespace: "calc" }))
  );
  const [values, setValues] = useState(/** @type {Record<string, string>} */ ({ ...PRICING_EXAMPLE }));
  const result = computeUnitPrice(values);

  return (
    <section
      aria-labelledby="pricing-calculator-title"
      data-testid="pricing-calculator"
      className="my-6 border border-border bg-surface-card p-4 sm:p-6"
    >
      <Heading level={3} variant="editorial" className="text-primary-dark" id="pricing-calculator-title">
        {t("title")}
      </Heading>
      <p className="mt-1 mb-4 text-base text-text/90">{t("intro")}</p>
      {/* MEH-4124: the result sits above the fields and sticks under the site
          header, so on a phone it stays in view while the keyboard is open.
          REUSES: app/[locale]/producer/dashboard/DashboardLayoutClient.jsx:140 — sticky top-[var(--chrome-top)] */}
      <div
        className="sticky top-[var(--chrome-top,82px)] z-10 mb-4 border-b border-border bg-surface-card py-3"
      >
        <Result result={result} t={t} />
      </div>
      {/* A focused field scrolls clear of the sticky result above and the
          BottomNav below (phone keyboard open). */}
      <div className="grid gap-4 sm:grid-cols-2 [&_input]:scroll-mt-[calc(var(--chrome-top,82px)+10rem)] [&_input]:scroll-mb-28">
        {FIELDS.map((f) => (
          <Input
            key={f.name}
            name={f.name}
            type="text"
            inputMode="decimal"
            dir="ltr"
            label={t(`fields.${f.name}.label`)}
            helperText={f.helper ? t(`fields.${f.name}.helper`) : undefined}
            startAdornment={f.shekel ? "₪" : undefined}
            value={values[f.name]}
            error={Number.isNaN(parseCostInput(values[f.name])) ? t("invalid") : undefined}
            onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
          />
        ))}
      </div>
    </section>
  );
}
