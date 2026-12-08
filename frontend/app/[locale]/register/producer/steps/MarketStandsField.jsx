// @ts-check
/**
 * Module:   MarketStandsField
 * Purpose:  The «דוכן בשוק» rows of registration step 2 (MEH-4423, business
 *           type T9): per stand, the market's name, its town (CitySearch, the
 *           same picker as the business town) and optional days and hours.
 *           Add and remove, at most SHARED.max_market_stands.
 * Does NOT: hold state (RegisterProducerClient.jsx via `setAndSave`) or
 *           validate names (backend/app/schemas/market_stands.py; the step's
 *           «הבא» gate mirrors it with marketStandComplete).
 * Related:  backend/app/services/producer_queries.create_market_stand_locations
 *           (each row becomes a producer_locations market_stand).
 */
import { X } from "@phosphor-icons/react";
import CitySearch from "@/components/CitySearch";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SHARED from "@/lib/server-constants.json";
import { EMPTY_MARKET_STAND } from "../registerProducerShared";

const MAX_STANDS = SHARED.max_market_stands;

/**
 * One stand: name, town, days and hours, and «remove» when there is more than one.
 * @param {{
 *   index: number,
 *   stand: { label: string, city: string, opening_hours: string },
 *   onEdit: (patch: Record<string, string>) => void,
 *   onRemove: (() => void) | null,
 *   t: (key: string, values?: Record<string, any>) => string,
 * }} props
 */
function StandRow({ index, stand, onEdit, onRemove, t }) {
  return (
    <div
      role="group"
      aria-label={t("market_stands.row_label", { n: index + 1 })}
      className="space-y-2 rounded-sm border border-border p-3"
    >
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <Input
            id={`register-market-stand-label-${index}`}
            data-testid={`register-market-stand-label-${index}`}
            label={t("market_stands.label")}
            placeholder={t("market_stands.label_placeholder")}
            value={stand.label}
            onChange={(event) => onEdit({ label: event.target.value })}
            maxLength={120}
            required
            dir="rtl"
          />
        </div>
        {onRemove && (
          <IconButton
            label={t("market_stands.remove")}
            data-testid={`register-market-stand-remove-${index}`}
            className="mt-7 h-9 w-9 rounded-full text-fg-muted hover:text-error"
            onClick={onRemove}
          >
            <X size={18} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      <CitySearch
        id={`register-market-stand-city-${index}`}
        labelVisible
        required
        label={t("market_stands.city")}
        placeholder={t("auth.register.producer.fields.city")}
        value={stand.city}
        onChange={(city) => onEdit({ city })}
      />
      <Input
        id={`register-market-stand-hours-${index}`}
        data-testid={`register-market-stand-hours-${index}`}
        label={t("market_stands.hours")}
        placeholder={t("market_stands.hours_placeholder")}
        value={stand.opening_hours}
        onChange={(event) => onEdit({ opening_hours: event.target.value })}
        maxLength={120}
        dir="rtl"
      />
    </div>
  );
}

/**
 * @param {{
 *   stands: Array<{ label: string, city: string, opening_hours: string }>,
 *   onChange: (next: Array<{ label: string, city: string, opening_hours: string }>) => void,
 *   t: (key: string, values?: Record<string, any>) => string,
 * }} props
 */
export default function MarketStandsField({ stands, onChange, t }) {
  const rows = stands.length > 0 ? stands : [EMPTY_MARKET_STAND];
  return (
    <div className="space-y-3 ps-7" data-testid="register-market-stands">
      {rows.map((stand, index) => (
        <StandRow
          // Rows have no id until they are saved; the position is the identity
          // while she types, and a removal re-renders the rest from the array.
          key={index}
          index={index}
          stand={stand}
          onEdit={(patch) => onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)))}
          onRemove={rows.length > 1 ? () => onChange(rows.filter((_, at) => at !== index)) : null}
          t={t}
        />
      ))}
      {rows.length < MAX_STANDS && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="register-market-stand-add"
          onClick={() => onChange([...rows, EMPTY_MARKET_STAND])}
        >
          {t("market_stands.add")}
        </Button>
      )}
    </div>
  );
}
