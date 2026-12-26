// @ts-check
"use client";

/**
 * Module:   WindowRow
 * Purpose:  One hand-over window in the hours editor: day, kind (pickup or
 *           delivery), from, to and a remove button.
 * Does NOT: save anything or group rows by day (OrderWindowsCard holds the
 *           rows, WindowDays groups them).
 * Related:  components/dashboard/orders/OrderWindowsCard.jsx · WindowDays.jsx
 * History:  MEH-3316 (inside OrderWindowsCard) · MEH-4467 (own module, so the
 *           day rows and the point and zone sections share it)
 */

import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { DAY_KEYS } from "@/lib/hours";

/** @param {{ row: any, onChange: (row: any) => void, onRemove: () => void, fixedKind?: boolean }} props
 *  fixedKind: a row at a pickup point (pickup only) or of a delivery zone
 *  (delivery only), so no kind select. */
export default function WindowRow({ row, onChange, onRemove, fixedKind = false }) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const tHours = useTranslations("dashboard.producer.order_window");
  const tDays = useTranslations("opening_hours.weekdays");
  const set = (/** @type {string} */ key, /** @type {any} */ value) => onChange({ ...row, [key]: value });
  return (
    <li className="flex flex-wrap items-end gap-2" data-testid="order-window-row">
      <Select size="sm" label={t("day")} value={row.weekday} onChange={(e) => set("weekday", Number(e.target.value))}>
        {DAY_KEYS.map((key, index) => (
          <option key={key} value={index}>{tDays(key)}</option>
        ))}
      </Select>
      {!fixedKind && (
        <Select size="sm" label={t("kind")} value={row.fulfilment} onChange={(e) => set("fulfilment", e.target.value)}>
          <option value="pickup">{t("pickup")}</option>
          <option value="delivery">{t("delivery")}</option>
        </Select>
      )}
      {/* MEH-3955: 24-hour selects, not <input type="time"> (AM/PM on an English phone). */}
      <TimeOfDaySelect size="sm" label={tHours("from_label")} ariaLabel={tHours("from_label")} value={row.start_time} onChange={(v) => set("start_time", v)} testId="order-window-from" />
      <TimeOfDaySelect size="sm" label={tHours("to_label")} ariaLabel={tHours("to_label")} value={row.end_time} onChange={(v) => set("end_time", v)} testId="order-window-to" />
      <Button variant="ghost" size="sm" onClick={onRemove} aria-label={tHours("remove_range")}>
        <X size={18} aria-hidden="true" />
      </Button>
    </li>
  );
}
