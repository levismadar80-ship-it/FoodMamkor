// @ts-check
"use client";

/**
 * Module:   OrderWindowsCard
 * Purpose:  The weekly hand-over windows: on which days and hours a customer
 *           can collect (or get a delivery). The order slots are cut from
 *           these.
 * Touches:  PUT /producers/me/order-windows (the whole week at once).
 * Does NOT: edit producers.order_window (when the business ANSWERS orders,
 *           a different fact, edit/OrderWindowEditor.jsx). It only reads it
 *           once, to prefill an empty week (approved stage-4 design).
 * Related:  lib/order-window-editor.js (daysFromOrderWindow), lib/hours.js (DAY_KEYS)
 * History:  MEH-3316 (creation; stage 4 of MEH-3216) · MEH-3752 (the lead
 *           carries a «?»; an order-setup draft replaces the rows, saved
 *           with the usual button) · MEH-3970 (a delivery row with no
 *           city priced says buyers will see pickup only) · MEH-4011 (the
 *           `style` prop: pickup or delivery for every row)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown, Plus, X } from "@phosphor-icons/react";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Select from "@/components/ui/Select";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import { detailToMessage } from "@/lib/errors";
import { DAY_KEYS } from "@/lib/hours";
import { daysFromOrderWindow } from "@/lib/order-window-editor";
import { saveWindows } from "@/lib/product-orders";
import { draftWindows } from "@/lib/order-setup-draft";
import { Link } from "@/i18n/navigation";

const HHMM_LENGTH = 5;
const MAX_WINDOWS = 28;
const NEW_ROW = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };

/** Stored windows → editable rows ("HH:MM"). */
function rowsFrom(windows) {
  return windows.map((row) => ({
    ...row,
    start_time: String(row.start_time).slice(0, HHMM_LENGTH),
    end_time: String(row.end_time).slice(0, HHMM_LENGTH),
  }));
}

/** producers.order_window → pickup rows, to prefill an empty week. */
export function prefillFrom(orderWindow) {
  return daysFromOrderWindow(orderWindow).flatMap((day, weekday) =>
    day.open
      ? day.ranges.map((range) => ({ weekday, start_time: range.from, end_time: range.to, fulfilment: "pickup" }))
      : [],
  );
}

/** @param {{ row: any, onChange: (row: any) => void, onRemove: () => void }} props */
function WindowRow({ row, onChange, onRemove }) {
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
      <Select size="sm" label={t("kind")} value={row.fulfilment} onChange={(e) => set("fulfilment", e.target.value)}>
        <option value="pickup">{t("pickup")}</option>
        <option value="delivery">{t("delivery")}</option>
      </Select>
      {/* MEH-3955: 24-hour selects, not <input type="time"> (AM/PM on an English phone). */}
      <TimeOfDaySelect label={tHours("from_label")} ariaLabel={tHours("from_label")} value={row.start_time} onChange={(v) => set("start_time", v)} testId="order-window-from" />
      <TimeOfDaySelect label={tHours("to_label")} ariaLabel={tHours("to_label")} value={row.end_time} onChange={(v) => set("end_time", v)} testId="order-window-to" />
      <Button variant="ghost" size="sm" onClick={onRemove} aria-label={tHours("remove_range")}>
        <X size={18} aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * @param {{ windows: any[], orderWindow: any, collapsed?: boolean, onSaved?: (windows: any[]) => void, draft?: Record<string, unknown> | null, deliveryPriced?: boolean, style?: any }} props
 *   collapsed: see OrderSettingsCard · onSaved: the week as saved · draft: an
 *   order-setup draft (MEH-3752); one with windows replaces the rows ·
 *   deliveryPriced: false when no city can be priced for a delivery
 *   (MEH-3970, from GET /producers/me/order-windows) · style: an «איך
 *   מזמינים אצלכם?» answer (MEH-4011); each new one sets every row, and a new
 *   row, to pickup or delivery.
 */
export default function OrderWindowsCard({ windows, orderWindow, collapsed = false, onSaved = undefined, draft = null, deliveryPriced = true, style = null }) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const tHours = useTranslations("dashboard.producer.order_window");
  const tHelp = useTranslations("dashboard.producer.orders.help");
  const [prefilled, setPrefilled] = useState(() => (windows.length === 0 ? prefillFrom(orderWindow) : []));
  const [rows, setRows] = useState(() => (prefilled.length ? prefilled : rowsFrom(windows)));
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, saved?: boolean }} */ ({}));
  // A new draft with windows replaces the rows while rendering, once per draft.
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  if (draft && draft !== applied) {
    setApplied(draft);
    const drafted = draftWindows(draft);
    if (drafted) {
      setRows(drafted);
      setPrefilled([]); // the rows are the draft's now, not the hours'
      setState({});
    }
  }

  // MEH-4011: her answer turns every row to pickup or delivery, once per tap.
  const [styled, setStyled] = useState(/** @type {any} */ (null));
  if (style && style !== styled) {
    setStyled(style);
    setRows((old) => old.map((row) => ({ ...row, fulfilment: style.fulfilment })));
    setState({});
  }
  const fulfilment = styled?.fulfilment ?? NEW_ROW.fulfilment;

  const update = (/** @type {number} */ index, /** @type {any} */ row) => setRows((old) => old.map((item, i) => (i === index ? row : item)));
  const remove = (/** @type {number} */ index) => setRows((old) => old.filter((_, i) => i !== index));
  const save = async () => {
    setState({ busy: true });
    try {
      const saved = await saveWindows(rows);
      setRows(rowsFrom(saved));
      onSaved?.(saved);
      setState({ saved: true });
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tHours("save_error") });
    }
  };

  return (
    <details
      open={!collapsed}
      className="group rounded-lg border border-border bg-surface p-4 space-y-3"
      id="order-windows"
      data-testid="order-windows"
    >
      <summary className="flex items-center justify-between gap-3 cursor-pointer list-none min-h-touch focus-ring rounded-sm [&::-webkit-details-marker]:hidden">
        <h2 className="font-bold text-lg text-text">{t("title")}</h2>
        <CaretDown size={18} aria-hidden="true" className="text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <FieldHelpLabel label={t("lead")} help={tHelp("windows")} testId="order-help-windows" />
      {prefilled.length > 0 && <InlineMessage tone="info">{t("prefilled")}</InlineMessage>}
      {rows.length === 0 && <p className="text-sm text-fg-muted">{t("empty")}</p>}
      <ul className="space-y-3">
        {rows.map((row, index) => (
          <WindowRow key={`${index}-${row.weekday}`} row={row} onChange={(next) => update(index, next)} onRemove={() => remove(index)} />
        ))}
      </ul>
      {!deliveryPriced && rows.some((row) => row.fulfilment === "delivery") && (
        <InlineMessage tone="info">
          <span data-testid="order-windows-no-delivery-price">{t("no_delivery_price")}</span>{" "}
          <Link href="/producer/dashboard/edit#delivery" className="font-semibold underline whitespace-nowrap">{t("no_delivery_price_link")}</Link>
        </InlineMessage>
      )}
      <div className="flex flex-wrap gap-2">
        {rows.length < MAX_WINDOWS && (
          <Button variant="outlined" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => setRows((old) => [...old, { ...NEW_ROW, fulfilment }])}>
            {t("add")}
          </Button>
        )}
        <Button size="sm" onClick={save} loading={state.busy} data-testid="order-windows-save">{tHours("save_cta")}</Button>
      </div>
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {state.saved && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
    </details>
  );
}
