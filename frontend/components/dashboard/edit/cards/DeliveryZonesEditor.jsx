// @ts-check
"use client";
/**
 * Module:   DeliveryZonesEditor
 * Purpose:  «אזורי משלוח» — group several delivery cities into a named zone
 *           with its own days (several), minimum, fee and free-delivery
 *           threshold, instead of setting each city one by one (MEH-3484).
 * Does NOT: save anything. It hands the zone list to DeliveryCard, whose
 *           «שמירה» sends it as `delivery_zones`; the server copies each
 *           zone's values onto its cities (backend/app/services/delivery_zones.py).
 *           Cities are picked from the card's own city list, never typed.
 * Related:  DeliveryCard.jsx (owner + admin), DeliveryBulkDay.jsx (the
 *           one-day shortcut for cities outside a zone).
 * History:  MEH-3484 (creation); MEH-3511 (delivery time + own order cutoff
 *           per zone; a nationwide business gets zones too — «אזורים בתנאים
 *           אחרים», cities picked freely since there is no city list);
 *           MEH-4056 (nationwide: owner-language title and example, its own
 *           empty line; an empty name is filled from the zone's cities).
 */
import { useTranslations } from "next-intl";
import { useCityLabel, useNamesLocale } from "@/lib/place-names-context";
import { Trash } from "@phosphor-icons/react";
import { DELIVERY_DAYS, deliveryDayText } from "@/lib/delivery-days";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import OrderCutoffPicker from "@/components/dashboard/edit/OrderCutoffPicker";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import DeliveryTimeFields from "@/components/dashboard/edit/cards/DeliveryTimeFields";
import { ZoneHourDays } from "@/components/dashboard/edit/cards/OrderHoursDays";
import { dayChoices, onlyDeliveryDay } from "@/lib/order-delivery-terms";
import Checkbox from "@/components/ui/Checkbox";
import RemovedRow, { useRemovedRow } from "@/components/ui/RemovedRow";
import SHARED from "@/lib/server-constants.json";
import { MARKET } from "@/lib/site-region";

// Backend MAX_DELIVERY_MONEY (schemas.py) / MAX_DELIVERY_ZONES (limits.py) / ZONE_NAME_MAX
// (schemas/catalog.py), via lib/server-constants.json.
const MAX_DELIVERY_MONEY = SHARED.max_delivery_money;
const MAX_DELIVERY_ZONES = SHARED.max_delivery_zones;
const ZONE_NAME_MAX = SHARED.zone_name_max;

/**
 * @typedef {{ key: string, name: string, cities: string[], days: string[],
 *   min: string|number, fee: string|number, free: string|number,
 *   dmin: string|number, dmax: string|number, cutDay: string, cutTime: string,
 *   autoName?: string, savedName?: string }} ZoneForm
 */

/**
 * MEH-4056: a name for a zone from its cities, so a zone the owner never named
 * still saves (the server requires a name, catalog.py `_name`). The caller
 * passes the words ("{a} ו{b}" / "{a} ועוד {n}") so this stays pure.
 * @param {string[]} cities
 * @param {(key: "two"|"more", v: Record<string, string|number>) => string} fmt
 * @returns {string}
 */
export function suggestZoneName(cities, fmt) {
  const [a, b] = cities;
  if (!a) return "";
  if (!b) return a.slice(0, ZONE_NAME_MAX);
  const two = cities.length === 2 ? fmt("two", { a, b }) : "";
  if (two && two.length <= ZONE_NAME_MAX) return two;
  // Too long for both names: never cut a city in half (the review, MEH-4056).
  const more = fmt("more", { a, n: cities.length - 1 });
  return more.length <= ZONE_NAME_MAX ? more : a.slice(0, ZONE_NAME_MAX);
}

/**
 * The zone list after picking `picked` for zone i; an empty name, or one this
 * code filled before, follows the cities (a name the owner typed is kept).
 * @param {ZoneForm[]} zones @param {number} i @param {string[]} picked
 * @param {(cities: string[]) => string} suggest
 */
export function pickCities(zones, i, picked, suggest) {
  // Every zone whose name came from here follows its cities: picking a city
  // for zone i also takes it out of another zone, whose name must not keep it.
  return withCities(zones, i, picked).map((zone, j) => {
    const auto = zone.name.trim() === "" ? j === i : zone.name === zone.autoName;
    if (!auto) return zone;
    const autoName = suggest(zone.cities);
    return { ...zone, name: autoName, autoName };
  });
}

/** @param {any[] | null | undefined} zones @returns {ZoneForm[]} */
export function zonesFromProfile(zones) {
  return (zones || []).map((z, i) => ({
    key: `z${i}`,
    name: z.name || "",
    // MEH-4197: the stored name, so a rename takes the zone's order hours along.
    savedName: z.name || "",
    cities: z.cities || [],
    days: z.delivery_days || [],
    min: z.min_order ?? "",
    fee: z.delivery_fee ?? "",
    free: z.free_delivery_above ?? "",
    // MEH-3511
    dmin: z.delivery_days_min ?? "",
    dmax: z.delivery_days_max ?? "",
    cutDay: z.order_cutoff_day || "",
    cutTime: z.order_cutoff_time || "",
  }));
}

/**
 * MEH-4197: after a save the names just sent are the stored ones, so the next
 * rename in the same visit says the name the server now has.
 * @param {ZoneForm[]} zones @returns {ZoneForm[]}
 */
export function zonesAfterSave(zones) {
  return zones.map((z) => ({ ...z, savedName: z.name.trim() }));
}

/** @param {string|number} v */
const toNullableInt = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

/**
 * The body shape for PUT `delivery_zones`, cities limited to the card's list.
 * `cities` null = nationwide: there is no list, a zone's cities are its own.
 * @param {ZoneForm[]} zones @param {string[] | null} cities
 */
export function zonesForSave(zones, cities) {
  return zones.map((z) => ({
    name: z.name.trim(),
    ...(z.savedName && z.savedName !== z.name.trim() ? { previous_name: z.savedName } : {}),
    cities: cities ? z.cities.filter((c) => cities.includes(c)) : z.cities,
    delivery_days: DELIVERY_DAYS.filter((d) => z.days.includes(d)),
    min_order: toNullableInt(z.min),
    delivery_fee: toNullableInt(z.fee),
    free_delivery_above: toNullableInt(z.free),
    delivery_days_min: toNullableInt(z.dmin),
    delivery_days_max: toNullableInt(z.dmax),
    order_cutoff_day: z.cutDay || null,
    order_cutoff_time: z.cutTime || null,
  }));
}

/** @param {ZoneForm[]} zones @returns {Record<string, string>} city → zone name */
export function zoneOfCity(zones) {
  return Object.fromEntries(zones.flatMap((z) => z.cities.map((c) => [c, z.name.trim()])));
}

/** @param {ZoneForm[]} zones @param {number} i @param {string[]} picked */
function withCities(zones, i, picked) {
  // A city sits in one zone: putting it here takes it out of any other.
  return zones.map((z, j) =>
    j === i ? { ...z, cities: picked } : { ...z, cities: z.cities.filter((c) => !picked.includes(c)) },
  );
}

/**
 * @param {{ zones: ZoneForm[], cities: string[], nationwide?: boolean,
 *   onChange: (zones: ZoneForm[]) => void, hourDays?: Record<string, string[]>, sharedDays?: string[], hoursHref?: string, daysLocked?: boolean, headingAs?: "h3" | "h4" }} props
 *   hourDays: the days of each zone that has order hours of its own.
 *   sharedDays: the days of the shared delivery hours, for every other zone.
 *   daysLocked: who owns the days is not known yet, so none can be ticked.
 *   headingAs: one level under the heading of the card it sits in.
 */
export default function DeliveryZonesEditor({ zones, cities, nationwide = false, onChange, hourDays = {}, sharedDays = [], hoursHref, daysLocked = false, headingAs = "h4" }) {
  const t = useTranslations("dashboard.producer.delivery");
  const cityLabel = useCityLabel();
  const namesLocale = useNamesLocale();
  /** @param {string[]} picked */
  const suggest = (picked) =>
    suggestZoneName(picked, (key, v) => t(`zone_name_suggest_${key}`, v));

  /** @param {number} i @param {Partial<ZoneForm>} patch */
  const removed = useRemovedRow(zones, onChange);
  // A city belongs to one zone: once it went to another, the old zone is not offered back.
  const goneName = removed.gone && !removed.gone.cities.some((c) => zones.some((z) => z.cities.includes(c))) ? removed.gone.name.trim() : null;
  const update = (i, patch) => onChange(zones.map((z, j) => (j === i ? { ...z, ...patch } : z)));

  /** The days a zone cannot pick here: its own order hours', or the business's
   * one delivery day. @param {ZoneForm} z @returns {string[] | null} */
  const setDays = (z) => {
    const only = onlyDeliveryDay(sharedDays, z.days);
    return hourDays[z.savedName || z.name] ?? (only ? [only] : null);
  };

  const add = () =>
    onChange([
      ...zones,
      { key: `n${Date.now()}`, name: "", cities: [], days: [], min: "", fee: "", free: "", dmin: "", dmax: "", cutDay: "", cutTime: "" },
    ]);

  /** @param {number} i @param {string} city */
  const toggleCity = (i, city) => {
    const now = zones[i].cities;
    onChange(pickCities(zones, i, now.includes(city) ? now.filter((c) => c !== city) : [...now, city], suggest));
  };

  /** @param {number} i @param {string} day */
  const toggleDay = (i, day) => {
    const days = zones[i].days;
    update(i, { days: days.includes(day) ? days.filter((d) => d !== day) : [...days, day] });
  };

  // A field's hint is said once, in the first zone that has the field.
  const daysHintAt = zones.findIndex((z) => !hourDays[z.savedName || z.name]);

  return (
    <section aria-labelledby="delivery-zones-title" className="mt-4 border-t border-border pt-4 md:rounded-sm md:border md:p-3" data-testid="delivery-zones">
      <FieldHelpLabel
        as={headingAs}
        labelId="delivery-zones-title"
        label={t(nationwide ? "zones_label_nationwide" : "zones_label")}
        help={t(nationwide ? "zones_hint_nationwide" : "zones_hint")}
        testId="delivery-zones-help"
      />
      {zones.length === 0 && (
        <p className="text-xs text-fg-muted mb-2" data-testid="delivery-zones-empty">
          {t(nationwide ? "zone_empty_nationwide" : "zone_empty")}
        </p>
      )}
      <ul className="space-y-3">
        {zones.map((z, i) => (
          <li key={z.key} className="rounded-sm bg-surface-card py-3 px-[min(0.75rem,4vw)] space-y-3" data-testid={`delivery-zone-${i}`}>
            <ZoneHeader t={t} zone={z} index={i} nationwide={nationwide} onName={(name) => update(i, { name })} onRemove={() => removed.remove(i)} />
            {nationwide ? (
              <div data-testid={`delivery-zone-${i}-cities-free`}>
                <span className="block text-xs text-muted mb-1">{t("zone_cities_label")}</span>
                <CitiesAutocomplete value={z.cities} onChange={(picked) => onChange(pickCities(zones, i, picked, suggest))} showRegionChips pasteHint={i === 0} />
              </div>
            ) : (
              <CheckGroup
                legend={t("zone_cities_label")}
                items={cities}
                nameOf={cityLabel}
                checked={z.cities}
                onToggle={(c) => toggleCity(i, c)}
                testid={`delivery-zone-${i}-city`}
              />
            )}
            {setDays(z) ? (
              <ZoneHourDays days={setDays(z)} testid={`delivery-zone-${i}-hour-days`} href={hoursHref} />
            ) : (
            <div>
              <CheckGroup
                legend={t("zone_days_label")}
                items={dayChoices(sharedDays, z.days)}
                nameOf={(/** @type {string} */ d) => deliveryDayText(d, namesLocale)}
                checked={z.days}
                disabled={daysLocked}
                onToggle={(d) => toggleDay(i, d)}
                testid={`delivery-zone-${i}-day`}
              />
              {i === daysHintAt && <p className="text-xs text-fg-muted mt-1">{t(sharedDays.length > 0 ? "zone_days_all_hint" : "zone_days_hint")}</p>}
            </div>
            )}
            <ZoneMoney t={t} zone={z} index={i} onChange={(patch) => update(i, patch)} />
            <DeliveryTimeFields
              min={z.dmin}
              max={z.dmax}
              testid={`delivery-zone-${i}-time`}
              onChange={(patch) => update(i, patch)}
            />
            <OrderCutoffPicker
              day={z.cutDay}
              time={z.cutTime}
              hint={i === 0 ? t("zone_cutoff_hint") : ""}
              testid={`delivery-zone-${i}-cutoff`}
              onChange={(p) => update(i, {
                ...(p.order_cutoff_day !== undefined ? { cutDay: p.order_cutoff_day } : {}),
                ...(p.order_cutoff_time !== undefined ? { cutTime: p.order_cutoff_time } : {}),
              })}
            />
          </li>
        ))}
      </ul>
      <RemovedRow name={zones.length < MAX_DELIVERY_ZONES ? goneName : null} row={removed.gone} onUndo={removed.putBack} />
      <Button
        size="sm"
        variant="outlined"
        className="mt-3"
        onClick={add}
        disabled={zones.length >= MAX_DELIVERY_ZONES}
        data-testid="delivery-zone-add"
      >
        {t("zone_add")}
      </Button>
    </section>
  );
}

/**
 * @param {{ t: any, zone: ZoneForm, index: number, nationwide: boolean, onName: (v: string) => void, onRemove: () => void }} props
 */
function ZoneHeader({ t, zone, index, nationwide, onName, onRemove }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="min-w-16 flex-1 text-xs text-muted">
        {t("zone_name_label")}
        <Input
          inline
          size="sm"
          value={zone.name}
          maxLength={ZONE_NAME_MAX}
          placeholder={t(nationwide ? "zone_name_placeholder_nationwide" : "zone_name_placeholder")}
          onChange={(e) => onName(e.target.value)}
          data-testid={`delivery-zone-${index}-name`}
          className="w-full"
        />
      </label>
      <Button
        size="sm"
        variant="ghost"
        onClick={onRemove}
        aria-label={t("zone_remove")}
        data-testid={`delivery-zone-${index}-remove`}
        className="min-h-11 min-w-11"
      >
        <Trash size={18} aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * @param {{ legend: string, items: string[], nameOf: (item: string) => string, checked: string[], disabled?: boolean, onToggle: (v: string) => void, testid: string }} props
 */
function CheckGroup({ legend, items, nameOf, checked, disabled = false, onToggle, testid }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-xs text-muted mb-1">{legend}</legend>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {items.map((item) => (
          <li key={item}>
            <Checkbox
              className="inline-flex items-center gap-1.5 text-sm"
              checked={checked.includes(item)}
              disabled={disabled}
              onChange={() => onToggle(item)}
              data-testid={`${testid}-${item}`}
            >
              {nameOf(item)}
            </Checkbox>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/**
 * @param {{ t: any, zone: ZoneForm, index: number, onChange: (patch: Partial<ZoneForm>) => void }} props
 */
function ZoneMoney({ t, zone, index, onChange }) {
  /** @type {Array<[keyof ZoneForm, string, string]>} */
  const fields = [
    ["min", t("area_min_label"), "1"],
    ["fee", t("area_fee_label"), "0"],
    ["free", t("zone_free_above_label"), "1"],
  ];
  return (
    <div className="space-y-1">
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:gap-x-5 md:gap-y-3">
        {fields.map(([field, label, min]) => (
          <label key={field} className="flex max-w-full flex-col gap-0.5 text-xs text-muted">
            {label}
            <Input
              inline
              size="xs"
              startAdornment={MARKET.currencySymbol}
              type="number"
              inputMode="numeric"
              min={min}
              max={MAX_DELIVERY_MONEY}
              step="1"
              value={zone[field]}
              onChange={(e) => onChange({ [field]: e.target.value })}
              data-testid={`delivery-zone-${index}-${field}`}
              className="w-32 max-w-full md:w-24"
            />
          </label>
        ))}
      </div>
      {index === 0 && <p className="text-xs text-fg-muted">{t("zone_free_above_hint")}</p>}
    </div>
  );
}
