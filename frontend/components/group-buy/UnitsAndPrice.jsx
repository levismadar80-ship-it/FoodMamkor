// @ts-check
/**
 * Module:   UnitsAndPrice
 * Purpose:  «From so many units, this price»: the two fields side by side, for a
 *           price step and for a buyer who takes a lot. A half-filled pair would
 *           be dropped on save, so the other half becomes required.
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import { MARKET } from "@/lib/site-region";

/** @param {{ units: string, price: string, onUnits: (e: any) => void, onPrice: (e: any) => void, unitsLabel: string, unitsPlaceholder: string, max?: number, testId?: string }} props */
export default function UnitsAndPrice({ units, price, onUnits, onPrice, unitsLabel, unitsPlaceholder, max, testId }) {
  const t = useTranslations("group_buys.dashboard.form");
  const started = units !== "" || price !== "";
  return (
    <>
      {/* wider than the price: its label is the longer one (no wrap at 390) */}
      <div className="min-w-0 flex-[3_1_6rem]">
        <Input type="number" min={2} max={max} label={unitsLabel} value={units} onChange={onUnits} required={started} placeholder={unitsPlaceholder} data-testid={testId && `${testId}-units`} />
      </div>
      <div className="min-w-0 flex-[2_1_5rem]">
        <Input type="number" min={1} step={0.01} label={t("tier_price_label")} value={price} onChange={onPrice} required={started} startAdornment={MARKET.currencySymbol} data-testid={testId && `${testId}-price`} />
      </div>
    </>
  );
}
