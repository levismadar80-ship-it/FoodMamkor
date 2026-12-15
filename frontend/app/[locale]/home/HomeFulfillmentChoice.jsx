// @ts-check
"use client";

import { Package, Truck } from "@phosphor-icons/react";
import { useId } from "react";
import { useTranslations } from "next-intl";

/** @typedef {"all"|"delivery"|"pickup"|"both"} Mode */
/** One accessible selector in the dialog. The homepage only displays its value.
 * Sapir 15/12 (MEH-3080): her preview's layout, three equal tiles in one row
 * with the glyph above the words (a truck for delivery, a package for pickup,
 * both on «משלוח או איסוף»). A row of pills wrapped 2 + 1 on a phone. Native
 * radios: one tab stop, arrow keys move and pick.
 * @param {{ value: Mode, onChange: (mode: Mode) => void }} props
 */
export default function HomeFulfillmentChoice({ value, onChange }) {
  const t = useTranslations("home.location");
  const name = useId();
  /** @type {Array<{mode: Mode, label: string}>} */
  const options = [
    { mode: "all", label: t("fulfillment_all") },
    { mode: "delivery", label: t("fulfillment_delivery_only") },
    { mode: "pickup", label: t("fulfillment_pickup_only") },
  ];
  // Advanced filters can require both services. Preserve that existing
  // value until the user explicitly picks a different option here.
  if (value === "both") options.push({ mode: "both", label: [t("fulfillment_delivery"), t("fulfillment_pickup")].join(" + ") });
  return (
    <fieldset role="radiogroup" data-testid="home-dialog-fulfillment" className="min-w-0">
      <legend className="mb-2 text-sm font-semibold text-text">{t("fulfillment_prompt")}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map(({ mode, label }) => (
          <label key={mode} className={mode === "both" ? "col-span-3" : undefined}>
            <input type="radio" className="peer sr-only" name={name} value={mode}
              checked={value === mode} onChange={() => onChange(mode)} />
            <span className="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-border px-1 py-1.5 text-center text-sm leading-tight text-text peer-checked:border-primary peer-checked:bg-primary peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2">
              <span className="inline-flex gap-1" aria-hidden="true">
                {mode !== "pickup" && <Truck size={16} />}
                {mode !== "delivery" && <Package size={16} />}
              </span>
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
