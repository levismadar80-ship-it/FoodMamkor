// @ts-check
"use client";

/**
 * slk item 2, «הנחת כמות» part B (MEH-4446): one lower unit price for a single
 * order of at least N units (a restaurant or a kindergarten ordering a lot).
 * Optional and closed by default, like the tiers right above it. Set on create
 * only: the server never lets it change after a join.
 * Related: backend/app/schemas/group_buys_requests.py GroupBuyCreate
 *          (_bulk_price_whole: the rules the server checks, Hebrew 422),
 *          components/group-buy/GroupBuyPriceTiersFields.jsx (same layout).
 */
import { useTranslations } from "next-intl";
import { MARKET } from "@/lib/site-region"; // MEH-4444: the currency sign is the market's
import { X, Plus } from "@phosphor-icons/react";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import FieldLabel from "@/components/ui/FieldLabel";

/** @typedef {{ units: string, price: string }} BulkValue */

/** @type {BulkValue} */
const EMPTY_BULK = { units: "", price: "" };

/**
 * The quantity discount in the shape the API takes: both halves or neither.
 * A half-filled pair cannot be submitted (both inputs turn required).
 * @param {BulkValue | null} value
 * @returns {{ bulk_min_units: number | null, bulk_price_per_unit: number | null }}
 */
export function bulkPricePayload(value) {
  if (!value || value.units === "" || value.price === "") {
    return { bulk_min_units: null, bulk_price_per_unit: null };
  }
  return { bulk_min_units: Number(value.units), bulk_price_per_unit: Number(value.price) };
}

/**
 * @param {{
 *   value: BulkValue | null,
 *   onChange: (value: BulkValue | null) => void,
 * }} props  null = closed (no quantity discount)
 */
export default function GroupBuyBulkPriceFields({ value, onChange }) {
  const t = useTranslations("group_buys.dashboard.form");
  if (!value) {
    return (
      <div className="sm:col-span-2">
        <Button
          variant="text"
          size="sm"
          onClick={() => onChange({ ...EMPTY_BULK })}
          leadingIcon={<Plus size={16} aria-hidden="true" />}
          data-testid="gb-bulk-open"
        >
          {t("bulk_toggle")}
        </Button>
      </div>
    );
  }
  const started = value.units !== "" || value.price !== "";
  const setField = (field) => (e) => onChange({ ...value, [field]: e.target.value });
  return (
    <fieldset className="sm:col-span-2 space-y-3" data-testid="gb-bulk">
      <FieldLabel as="legend" className="mb-1">{t("bulk_toggle")}</FieldLabel>
      <p className="text-xs text-fg-muted">{t("bulk_help")}</p>
      <div className="flex flex-wrap items-end gap-2">
        {/* wider than the price: its label is the longer one (no wrap at 390) */}
        <div className="flex-[3_1_6rem] min-w-0">
          <Input
            type="number"
            min={2}
            max={100}
            label={t("bulk_units_label")}
            value={value.units}
            onChange={setField("units")}
            required={started}
            placeholder={t("bulk_units_placeholder")}
            dir="ltr"
            data-testid="gb-bulk-units"
          />
        </div>
        <div className="flex-[2_1_5rem] min-w-0">
          <Input
            type="number"
            min={1}
            step={0.01}
            label={t("tier_price_label")} /* same «מחיר ליחידה» as a tier row */
            value={value.price}
            onChange={setField("price")}
            required={started}
            startAdornment={MARKET.currencySymbol}
            className="text-end"
            dir="ltr"
            data-testid="gb-bulk-price"
          />
        </div>
        <IconButton
          label={t("bulk_remove")}
          onClick={() => onChange(null)}
          className="w-11 h-11 shrink-0 flex items-center justify-center rounded-md border border-border text-fg-muted hover:bg-background"
          data-testid="gb-bulk-remove"
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <p className="text-xs text-fg-muted">{t("bulk_payment_note")}</p>
    </fieldset>
  );
}
