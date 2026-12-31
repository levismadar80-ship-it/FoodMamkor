// @ts-check
"use client";

/**
 * Module:   OrderSettingsAdvanced
 * Purpose:  The order settings most businesses never change — the per-slot
 *           cap, the customers' cancel cutoff, Shabbat, the minimum order and
 *           the slot length — behind one «הגדרות מתקדמות» link, closed.
 * Does NOT: own the form state or save (OrderSettingsCard does); unmount the
 *           fields while closed (they stay in the form and in the PUT body).
 * Related:  OrderSettingsCard.jsx (opens this panel when an error or an
 *           order-setup draft concerns a field in it).
 * History:  MEH-4009 (creation: three fields in view, the rest here);
 *           MEH-4012 («יום שלם, השעה בתיאום» and «כמה זמן קדימה»).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import ShowMore from "@/components/ui/ShowMore";
import { sumDigits } from "@/lib/utils";
import HoursChoice from "./HoursChoice";
import { capAskedHere } from "./OrderApprovalChoice";
import { Helped, PageDeliveryLink, SlotCapField, SwitchRow } from "./OrderSettingsFields";
import { MARKET } from "@/lib/site-region";
import { uiNames } from "@/components/ui/UiNames";

const SLOT_MINUTES = [30, 60, 120];
// MEH-4012: the fourth choice of «אורך כל מועד» — a day, the hour agreed on
// confirming. It writes time_mode, not slot_minutes, so her length is kept.
const DAY_CHOICE = "day";
// MEH-4012: how far ahead orders are taken (the server's 14..60).
const HORIZON_DAYS = [14, 21, 30, 45, 60];

/**
 * «יום שלם, השעה בתיאום» switches the mode; a length switches back to slots.
 * @param {(key: string, value: any) => void} set
 * @param {string} picked
 */
function pickLength(set, picked) {
  if (picked === DAY_CHOICE) return set("time_mode", DAY_CHOICE);
  set("time_mode", "slots");
  return set("slot_minutes", Number(picked));
}

/**
 * @param {{ form: any, set: (key: string, value: any) => void, hours: number[],
 *   open: boolean, onToggle: () => void, minimums?: number[] }} props
 *   minimums: the delivery minimums on the business page, in shekels.
 */
export default function OrderSettingsAdvanced({ form, set, hours, open, onToggle, minimums = [] }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const uid = useId();
  const panelId = `${uid}advanced`;
  return (
    <div data-testid="orders-advanced">
      {/* MEH-3216 follow-up: buyers asked to hear when a full time frees up,
          a sign her cap may be lower than what she can make. */}
      {form.slot_alerts_waiting > 0 && (
        <p className="text-sm text-fg" data-testid="orders-slot-alerts-waiting">
          {uiNames(t("slot_alerts_waiting", { count: form.slot_alerts_waiting }))}
        </p>
      )}
      <ShowMore size="inline" label={t("advanced_cta")} expanded={open} aria-controls={panelId}
        onClick={onToggle} data-testid="orders-advanced-toggle" />
      {!open && <p className="text-xs text-fg-muted">{t("advanced_hint")}</p>}
      <div id={panelId} hidden={!open} className="space-y-3 pt-2" data-testid="orders-advanced-panel">
        {capAskedHere(form) ? null : <SlotCapField form={form} set={set} />}
        <Helped id={`${uid}cutoff`} field="cancel_cutoff_hours" label={t("cutoff_label")}>
          <HoursChoice id={`${uid}cutoff`} value={form.cancel_cutoff_hours} choices={hours}
            optionLabel={(h) => t("cutoff", { hours: h })} onChange={(h) => set("cancel_cutoff_hours", h)} testId="orders-cutoff" />
        </Helped>
        <SwitchRow id="orders-shabbat" label={t("shabbat")} checked={form.shabbat_observant} onChange={(on) => set("shabbat_observant", on)}
          state={t(form.shabbat_observant ? "state_shabbat_on" : "state_shabbat_off")} />
        <Helped id={`${uid}min`} field="min_order" label={t("min_order")}>
          <Input id={`${uid}min`} startAdornment={MARKET.currencySymbol} inputMode="decimal" dir="ltr" value={form.minimum} onChange={(e) => set("minimum", e.target.value)} data-testid="orders-min-order" />
          {form.minimum !== "" && minimums.length > 0 ? (
            <p className="mt-1 text-sm text-text" data-testid="orders-min-both">
              {minimums.length === 1 ? t("min_order_both", { page: sumDigits(minimums[0]) }) : t("min_order_both_areas")} <PageDeliveryLink />
            </p>
          ) : null}
        </Helped>
        <Helped id={`${uid}slot`} field="slot_minutes" label={t("slot_minutes")}>
          <Select id={`${uid}slot`} value={form.time_mode === DAY_CHOICE ? DAY_CHOICE : form.slot_minutes}
            onChange={(e) => pickLength(set, e.target.value)} data-testid="orders-slot-length">
            {SLOT_MINUTES.map((minutes) => (
              <option key={minutes} value={minutes}>{t(`slot_${minutes}`)}</option>
            ))}
            <option value={DAY_CHOICE}>{t("slot_day")}</option>
          </Select>
        </Helped>
        {form.time_mode === DAY_CHOICE && (
          <p className="text-xs text-fg-muted" data-testid="orders-day-hint">{t("slot_day_hint")}</p>
        )}
        <Select id={`${uid}horizon`} label={t("horizon")} value={form.horizon_days ?? HORIZON_DAYS[0]}
          onChange={(e) => set("horizon_days", Number(e.target.value))} data-testid="orders-horizon">
          {HORIZON_DAYS.map((days) => (
            <option key={days} value={days}>{t(`horizon_${days}`)}</option>
          ))}
        </Select>
      </div>
    </div>
  );
}
