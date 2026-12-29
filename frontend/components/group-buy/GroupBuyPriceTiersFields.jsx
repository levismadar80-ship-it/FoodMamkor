// @ts-check
"use client";

/**
 * slk item 2, stage C (MEH-4426 follow-up): up to 3 lower prices by the units
 * the whole group ordered («מ-30 ק"ג בסך הכול: 10₪»). Optional and closed by
 * default: most groups have one group price. Alibaba and Faire show quantity
 * tiers as rows of «from N units: price»; the business sets them once, on
 * create, because the server never lets them change after a join.
 * Related: backend/app/schemas/group_buys_requests.py GroupBuyCreate
 *          (_price_tiers_in_order: the rules the server checks).
 */
import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { useTranslations } from "next-intl";
import { X, Plus } from "@phosphor-icons/react";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SHARED from "@/lib/server-constants.json";
import FieldLabel from "@/components/ui/FieldLabel";

const PRICE_TIERS_MAX = SHARED.group_buy_price_tiers_max;

let nextRowId = 0;
/** @returns {{ id: number, units: string, price: string }} */
const emptyTierRow = () => ({ id: (nextRowId += 1), units: "", price: "" });

/**
 * The rows the business filled, in the shape the API takes. A row with one
 * half blank is skipped; the server checks the order and the prices.
 * @param {{ id?: number, units: string, price: string }[]} rows
 * @returns {{ min_units: number, price: number }[] | null}
 */
export function priceTiersPayload(rows) {
  const tiers = rows
    .filter((r) => r.units !== "" && r.price !== "")
    .map((r) => ({ min_units: Number(r.units), price: Number(r.price) }));
  return tiers.length ? tiers : null;
}

/**
 * @param {{
 *   rows: { id: number, units: string, price: string }[],
 *   onChange: (rows: { id: number, units: string, price: string }[]) => void,
 *   open: boolean,
 *   onOpen: () => void,
 * }} props
 */
export default function GroupBuyPriceTiersFields({ rows, onChange, open, onOpen }) {
  const t = useTranslations("group_buys.dashboard.form");
  if (!open) {
    return (
      <div className="sm:col-span-2">
        <Button
          variant="text"
          size="sm"
          onClick={() => {
            onOpen();
            if (rows.length === 0) onChange([emptyTierRow()]);
          }}
          leadingIcon={<Plus size={16} aria-hidden="true" />}
          data-testid="gb-tiers-open"
        >
          {t("tiers_toggle")}
        </Button>
      </div>
    );
  }
  const setRow = (i, field) => (e) => onChange(rows.map((r, j) => (j === i ? { ...r, [field]: e.target.value } : r)));
  return (
    <fieldset className="sm:col-span-2 space-y-3" data-testid="gb-tiers">
      <FieldLabel as="legend" className="mb-1">{t("tiers_toggle")}</FieldLabel>
      <p className="text-xs text-fg-muted">{t("tiers_help")}</p>
      {rows.map((row, i) => {
        // A half-filled row would be dropped on save: the other half becomes
        // required, so the browser stops the submit at that field.
        const started = row.units !== "" || row.price !== "";
        return (
        <div key={row.id} className="flex flex-wrap items-end gap-2" data-testid="gb-tier-row">
          {/* wider than the price: its label is the longer one (no wrap at 390) */}
          <div className="flex-[3_1_6rem] min-w-0">
            <Input
              type="number"
              min={2}
              label={t("tier_units_label")}
              value={row.units}
              onChange={setRow(i, "units")}
              required={started}
              placeholder={t("tier_units_placeholder")}
              dir="ltr"
            />
          </div>
          <div className="flex-[2_1_5rem] min-w-0">
            <Input
              type="number"
              min={1}
              step={0.01}
              label={t("tier_price_label")}
              value={row.price}
              onChange={setRow(i, "price")}
              required={started}
              startAdornment={MARKET.currencySymbol}
              className="text-end"
              dir="ltr"
            />
          </div>
          <IconButton
            label={t("tier_remove")}
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            className="w-11 h-11 shrink-0 flex items-center justify-center rounded-md border border-border text-fg-muted hover:bg-background"
            data-testid="gb-tier-remove"
          >
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
        );
      })}
      {rows.length < PRICE_TIERS_MAX && (
        <Button
          variant="text"
          size="sm"
          onClick={() => onChange([...rows, emptyTierRow()])}
          leadingIcon={<Plus size={16} aria-hidden="true" />}
          data-testid="gb-tier-add"
        >
          {t("tier_add")}
        </Button>
      )}
      {rows.length > 0 && <p className="text-xs text-fg-muted">{t("tiers_payment_note")}</p>}
    </fieldset>
  );
}
