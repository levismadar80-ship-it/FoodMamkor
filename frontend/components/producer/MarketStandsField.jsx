// @ts-check
/**
 * Module:   MarketStandsField
 * Purpose:  The «דוכן בשוק» rows of registration step 2 (MEH-4423, business
 *           type T9): per stand, the market's name, its town (CitySearch, the
 *           same picker as the business town) and optional days and hours.
 *           Add and remove, at most SHARED.max_market_stands.
 * Does NOT: hold state (RegisterProducerClient.jsx via `setAndSave`) or
 *           validate names (backend/app/schemas/market_stands.py; the step's
 *           «הבא» gate mirrors it with marketStandsProblem, whose answer this
 *           field only marks on the rows: aria-invalid + aria-describedby).
 * Related:  backend/app/services/producer_queries.create_market_stand_locations
 *           (each row becomes a producer_locations market_stand).
 */
import { serverTextLimit } from "@/lib/server-text-limit";
import { X } from "@phosphor-icons/react";
import CitySearch from "@/components/CitySearch";
import Input from "@/components/ui/Input";
import Box from "@/components/ui/Box";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { EMPTY_MARKET_STAND } from "@/lib/register-producer-shared";
import { typedDir } from "@/lib/typed-dir";

const MAX_STANDS = SHARED.max_market_stands;

/**
 * One stand: name, town, days and hours, and «remove» when there is more than one.
 * @param {{
 *   index: number,
 *   stand: { label: string, city: string, city_known?: boolean, opening_hours: string },
 *   onEdit: (patch: Record<string, string | boolean>) => void,
 *   onRemove: (() => void) | null,
 *   invalidFields: Array<"label" | "city">,
 *   errorId: string | undefined,
 *   t: (key: string, values?: Record<string, any>) => string,
 * }} props
 */
function StandRow({ index, stand, onEdit, onRemove, invalidFields, errorId, t }) {
  const labelBad = invalidFields.includes("label");
  const cityBad = invalidFields.includes("city");
  return (
    <Box corner="field"
      role="group"
      aria-label={t("market_stands.row_label", { n: index + 1 })}
      className="space-y-2 p-3"
    >
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <Input
            id={`register-market-stand-label-${index}`}
            data-testid={`register-market-stand-label-${index}`}
            label={t("market_stands.label")}
            placeholder={t("market_stands.label_placeholder")}
            value={stand.label}
            dir={typedDir(stand.label)}
            onChange={(event) => onEdit({ label: event.target.value })}
            {...serverTextLimit(FORM_SHARED.field_max.MarketStandIn.label)}
            required
            invalid={labelBad}
            aria-describedby={labelBad ? errorId : undefined}
          />
        </div>
        {onRemove && (
          <IconButton
            label={t("market_stands.remove")}
            data-testid={`register-market-stand-remove-${index}`}
            className="mt-7 flex items-center justify-center h-9 w-9 rounded-full text-fg-muted hover:text-error"
            onClick={onRemove}
          >
            <X size={18} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {/* The wrapper is the e2e scope for pickCity (flows/_pick-city.ts). */}
      <div data-testid={`register-market-stand-city-field-${index}`}>
      <CitySearch
        id={`register-market-stand-city-${index}`}
        labelVisible
        required
        label={t("market_stands.city")}
        placeholder={t("auth.register.producer.fields.city")}
        value={stand.city}
        // Review F3: the same «is this a town we know» verdict as the
        // business's own town (DetailsStep, MEH-2241) — sync and async halves.
        onChange={(city, meta) => onEdit({ city, city_known: Boolean(meta?.known) })}
        onKnownChange={(known) => {
          if (known !== stand.city_known) onEdit({ city_known: known });
        }}
        aria-invalid={cityBad || undefined}
        aria-describedby={cityBad ? errorId : undefined}
      />
      </div>
      <Input
        id={`register-market-stand-hours-${index}`}
        data-testid={`register-market-stand-hours-${index}`}
        label={t("market_stands.hours")}
        placeholder={t("market_stands.hours_placeholder")}
        value={stand.opening_hours}
        dir={typedDir(stand.opening_hours)}
        onChange={(event) => onEdit({ opening_hours: event.target.value })}
        {...serverTextLimit(FORM_SHARED.field_max.MarketStandIn.opening_hours)}
      />
    </Box>
  );
}

/**
 * @param {{
 *   stands: Array<{ label: string, city: string, city_known?: boolean, opening_hours: string }>,
 *   onChange: (next: Array<{ label: string, city: string, city_known?: boolean, opening_hours: string }>) => void,
 *   problem?: { bad: Array<{ row: number, field: "label" | "city" }> } | null,
 *   errorId?: string,
 *   t: (key: string, values?: Record<string, any>) => string,
 * }} props
 */
export default function MarketStandsField({ stands, onChange, problem = null, errorId, t }) {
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
          invalidFields={(problem?.bad ?? []).filter(({ row }) => row === index).map(({ field }) => field)}
          errorId={errorId}
          t={t}
        />
      ))}
      {rows.length >= MAX_STANDS ? (
        // Review F9: at the cap the button gives way to a line that says why.
        <p className="text-xs text-fg-muted" data-testid="register-market-stand-cap">
          {t("market_stands.cap", { max: MAX_STANDS })}
        </p>
      ) : (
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
