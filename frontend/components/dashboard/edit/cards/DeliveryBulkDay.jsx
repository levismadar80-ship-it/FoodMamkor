// @ts-check
"use client";
/**
 * Module:   DeliveryBulkDay
 * Purpose:  «אותו יום לכמה ערים» — tick several delivery cities, pick one day,
 *           apply it to all of them at once. A business with 10–20 cities per
 *           delivery day (MEH-3475) would otherwise set the same select 20 times.
 * Does NOT: save anything. It hands (cities, day) to DeliveryCard, which marks
 *           the card dirty; the card's own «שמירה» writes the rows.
 *           Show itself when there is one delivery day: nothing to pick.
 * Related:  CityDayField.jsx (one city's day, the same options).
 * History:  MEH-3475 (creation) · MEH-4467 (no day is picked at first: it began
 *           on «בתיאום מראש», so one tap on apply cleared the ticked cities' days)
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import { dayChoices } from "@/lib/order-delivery-terms";
import { useMissingFields } from "@/lib/use-missing-fields";
import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import { DayOptions } from "@/components/dashboard/edit/cards/CityDayField";

/** Below this many cities a per-row select is quicker than a bulk step. */
const MIN_CITIES_FOR_BULK = 2;
/** The select before a day is picked. Not "", which is «בתיאום מראש». */
const NOT_PICKED = "none";

/** @param {{ cities: string[], hourDays?: string[], disabled?: boolean, onApply: (picked: string[], day: string) => void }} props
 *   hourDays: the days of the shared delivery hours; empty = any day. */
export default function DeliveryBulkDay({ cities, hourDays = [], disabled = false, onApply }) {
  const t = useTranslations("dashboard.producer.delivery");
  const cityLabel = useCityLabel();
  const tPick = useTranslations("dashboard.producer.orders.products");
  const [picked, setPicked] = useState(/** @type {string[]} */ ([]));
  const [day, setDay] = useState(NOT_PICKED);
  const tMissing = useTranslations("forms.missing");
  const firstCityId = useId();
  const dayId = useId();
  // A city removed from the list above must not stay ticked.
  const live = picked.filter((c) => cities.includes(c));
  const missing = useMissingFields([
    { id: firstCityId, problem: live.length === 0 && tMissing("delivery_cities") },
    { id: dayId, problem: day === NOT_PICKED && tMissing("delivery_day") },
  ]);
  if (cities.length < MIN_CITIES_FOR_BULK || hourDays.length === 1) return null;
  const noCity = missing.of(firstCityId);

  /** @param {string} city */
  const toggle = (city) =>
    setPicked((p) => (p.includes(city) ? p.filter((c) => c !== city) : [...p, city]));

  const apply = () => {
    if (missing.stop()) return;
    onApply(live, day);
    setPicked([]);
    setDay(NOT_PICKED);
  };

  return (
    <Box as="fieldset" corner="field" className="mb-3 min-w-0 py-3 px-[min(0.75rem,4vw)]" data-testid="delivery-bulk-day">
      <legend className="px-1 text-sm text-muted">{t("bulk_label")}</legend>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
        {cities.map((c, i) => (
          <li key={c}>
            <Checkbox
              id={i === 0 ? firstCityId : undefined}
              invalid={!!noCity}
              aria-describedby={noCity ? `${firstCityId}-error` : undefined}
              className="inline-flex items-center gap-1.5 text-sm"
              checked={live.includes(c)}
              onChange={() => toggle(c)}
              aria-label={t("bulk_city_aria", { city: cityLabel(c) })}
              data-testid={`delivery-bulk-city-${c}`}
            >
              {cityLabel(c)}
            </Checkbox>
          </li>
        ))}
      </ul>
      {noCity && (
        <InlineMessage id={`${firstCityId}-error`} size="xs" className="mb-2" data-testid="delivery-bulk-no-city">{noCity}</InlineMessage>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Select inline size="md"
          id={dayId}
          error={missing.of(dayId)}
          className="max-w-full text-sm"
          value={day}
          disabled={disabled}
          onChange={(e) => setDay(e.target.value)}
          aria-label={t("bulk_label")}
          data-testid="delivery-bulk-day-select"
        >
          <option value={NOT_PICKED} disabled>{tPick("bulk_lead_pick")}</option>
          <DayOptions days={dayChoices(hourDays, [])} fromHours={hourDays.length > 0} />
        </Select>
        <Button
          size="sm"
          variant="outlined"
          onClick={apply}
          disabled={disabled}
          data-testid="delivery-bulk-apply"
        >
          {t("bulk_apply")}
        </Button>
      </div>
    </Box>
  );
}
