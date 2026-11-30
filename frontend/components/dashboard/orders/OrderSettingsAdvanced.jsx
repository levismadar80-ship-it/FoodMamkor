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
 * History:  MEH-4009 (creation: three fields in view, the rest here).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import ShowMore from "@/components/ui/ShowMore";
import HoursChoice from "./HoursChoice";
import { Helped, SwitchRow } from "./OrderSettingsFields";

const SLOT_MINUTES = [30, 60, 120];

/**
 * @param {{ form: any, set: (key: string, value: any) => void, hours: number[],
 *   open: boolean, onToggle: () => void }} props
 */
export default function OrderSettingsAdvanced({ form, set, hours, open, onToggle }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  const uid = useId();
  const panelId = `${uid}advanced`;
  return (
    <div data-testid="orders-advanced">
      <ShowMore size="inline" label={t("advanced_cta")} expanded={open} aria-controls={panelId}
        onClick={onToggle} data-testid="orders-advanced-toggle" />
      {!open && <p className="text-xs text-fg-muted">{t("advanced_hint")}</p>}
      <div id={panelId} hidden={!open} className="space-y-3 pt-2" data-testid="orders-advanced-panel">
        {/* MEH-3216 gaps: one cap per slot, by hand or automatic — the server
            stops offering a slot that holds this many open orders. */}
        <Helped id={`${uid}cap`} field="slot_cap" label={t("slot_cap")}>
          <Input id={`${uid}cap`} inputMode="numeric" dir="ltr" value={form.cap} onChange={(e) => set("cap", e.target.value)} data-testid="orders-slot-cap" />
        </Helped>
        <Helped id={`${uid}cutoff`} field="cancel_cutoff_hours" label={t("cutoff_label")}>
          <HoursChoice id={`${uid}cutoff`} value={form.cancel_cutoff_hours} choices={hours}
            optionLabel={(h) => t("cutoff", { hours: h })} onChange={(h) => set("cancel_cutoff_hours", h)} testId="orders-cutoff" />
        </Helped>
        <SwitchRow id="orders-shabbat" label={t("shabbat")} checked={form.shabbat_observant} onChange={(on) => set("shabbat_observant", on)} />
        <Helped id={`${uid}min`} field="min_order" label={t("min_order")}>
          <Input id={`${uid}min`} inputMode="decimal" dir="ltr" value={form.minimum} onChange={(e) => set("minimum", e.target.value)} data-testid="orders-min-order" />
        </Helped>
        <Helped id={`${uid}slot`} field="slot_minutes" label={t("slot_minutes")}>
          <Select id={`${uid}slot`} value={form.slot_minutes} onChange={(e) => set("slot_minutes", Number(e.target.value))}>
            {SLOT_MINUTES.map((minutes) => (
              <option key={minutes} value={minutes}>{t(`slot_${minutes}`)}</option>
            ))}
          </Select>
        </Helped>
      </div>
    </div>
  );
}
