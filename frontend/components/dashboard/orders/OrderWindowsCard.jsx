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
 *           `style` prop: pickup or delivery for every row) · MEH-4187 (the
 *           week covers every pickup point; with 2+ points, a point can
 *           get its own hours; rows at a point that is gone are dropped)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown, Plus, X } from "@phosphor-icons/react";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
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

/**
 * Stored windows → editable rows ("HH:MM"). A row at a point that is no
 * longer one of her pickup points is dropped (MEH-4187), so her next save
 * goes through. `pointIds` null = the points are not known: keep every row.
 * @param {any[]} windows @param {Set<string>|null} [pointIds]
 */
function rowsFrom(windows, pointIds = null) {
  const live = pointIds ? windows.filter((row) => !row.location_id || pointIds.has(String(row.location_id))) : windows;
  return live.map((row) => ({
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

/** @param {{ row: any, onChange: (row: any) => void, onRemove: () => void, fixedKind?: boolean }} props
 *  fixedKind: a row at a pickup point is pickup only, so no kind select. */
function WindowRow({ row, onChange, onRemove, fixedKind = false }) {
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
      <TimeOfDaySelect label={tHours("from_label")} ariaLabel={tHours("from_label")} value={row.start_time} onChange={(v) => set("start_time", v)} testId="order-window-from" />
      <TimeOfDaySelect label={tHours("to_label")} ariaLabel={tHours("to_label")} value={row.end_time} onChange={(v) => set("end_time", v)} testId="order-window-to" />
      <Button variant="ghost" size="sm" onClick={onRemove} aria-label={tHours("remove_range")}>
        <X size={18} aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * @param {{ windows: any[], orderWindow: any, collapsed?: boolean, onSaved?: (windows: any[]) => void, draft?: Record<string, unknown> | null, deliveryPriced?: boolean, style?: any, pickupPoints?: any[] | null }} props
 *   collapsed: see OrderSettingsCard · onSaved: the week as saved · draft: an
 *   order-setup draft (MEH-3752); one with windows replaces the rows ·
 *   deliveryPriced: false when no city can be priced for a delivery
 *   (MEH-3970, from GET /producers/me/order-windows) · style: an «איך
 *   מזמינים אצלכם?» answer (MEH-4011); each new one sets every row, and a new
 *   row, to pickup or delivery · pickupPoints: her pickup points (MEH-4187,
 *   from GET /producers/me/order-windows); with 2+, each can get its own hours.
 */
export default function OrderWindowsCard({ windows, orderWindow, collapsed = false, onSaved = undefined, draft = null, deliveryPriced = true, style = null, pickupPoints = null }) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const tHours = useTranslations("dashboard.producer.order_window");
  const tHelp = useTranslations("dashboard.producer.orders.help");
  const [prefilled, setPrefilled] = useState(() => (windows.length === 0 ? prefillFrom(orderWindow) : []));
  const pointIds = pickupPoints ? new Set(pickupPoints.map((p) => String(p.id))) : null;
  const [rows, setRows] = useState(() => (prefilled.length ? prefilled : rowsFrom(windows, pointIds)));
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, saved?: boolean }} */ ({}));
  // A new draft with windows replaces the rows while rendering, once per draft.
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  if (draft && draft !== applied) {
    setApplied(draft);
    const drafted = draftWindows(draft);
    if (drafted) {
      // MEH-4187: a draft is the shared week; a point's own hours stay.
      setRows((old) => [...drafted, ...old.filter((row) => row.location_id)].slice(0, MAX_WINDOWS));
      setPrefilled([]); // the rows are the draft's now, not the hours'
      setState({});
    }
  }

  // MEH-4011: her answer turns every row to pickup or delivery, once per tap.
  const [styled, setStyled] = useState(/** @type {any} */ (null));
  if (style && style !== styled) {
    setStyled(style);
    // A row at a pickup point stays pickup (MEH-4187).
    setRows((old) => old.map((row) => (row.location_id ? row : { ...row, fulfilment: style.fulfilment })));
    setState({});
  }
  const fulfilment = styled?.fulfilment ?? NEW_ROW.fulfilment;

  const update = (/** @type {number} */ index, /** @type {any} */ row) => setRows((old) => old.map((item, i) => (i === index ? row : item)));
  const remove = (/** @type {number} */ index) => setRows((old) => old.filter((_, i) => i !== index));
  // MEH-4187: a point's own hours start as a copy of the shared pickup hours.
  const ownHours = (/** @type {string} */ id) => rows.some((row) => String(row.location_id) === id);
  const toggleOwn = (/** @type {string} */ id, /** @type {boolean} */ on) =>
    setRows((old) => {
      if (!on) return old.filter((row) => String(row.location_id) !== id);
      const shared = old.filter((row) => !row.location_id && row.fulfilment === "pickup");
      const seed = shared.length ? shared : [NEW_ROW];
      return [...old, ...seed.map((row) => ({ ...row, fulfilment: "pickup", location_id: id, zone_name: null }))];
    });
  // 2+ points, or one point that still holds own hours (her other point became
  // a branch), so hours buyers see are never hidden from her.
  const showPoints = (pickupPoints?.length ?? 0) >= 2 || rows.some((row) => row.location_id);
  // Ticking copies every shared pickup row (or one new row) into the point.
  const seedSize = Math.max(1, rows.filter((row) => !row.location_id && row.fulfilment === "pickup").length);
  const save = async () => {
    setState({ busy: true });
    try {
      const saved = await saveWindows(rows);
      setRows(rowsFrom(saved, pointIds));
      onSaved?.(saved);
      setState({ saved: true });
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tHours("save_error") });
    }
  };

  const addShared = rows.length < MAX_WINDOWS && (
    <Button variant="outlined" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => setRows((old) => [...old, { ...NEW_ROW, fulfilment }])}>
      {t("add")}
    </Button>
  );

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
        {rows.map((row, index) =>
          row.location_id ? null : (
            <WindowRow key={`${index}-${row.weekday}`} row={row} onChange={(next) => update(index, next)} onRemove={() => remove(index)} />
          ),
        )}
      </ul>
      {/* MEH-4187: with points listed, the week's own «הוספת שעות» sits under the
          week, so it does not read as adding hours to the last point. */}
      {showPoints && <div>{addShared}</div>}
      {showPoints && (
        <section className="space-y-3 border-t border-border pt-3" data-testid="order-windows-points">
          <h3 className="font-semibold text-text">{t("points_title")}</h3>
          <p className="text-sm text-fg-muted">{t("points_lead")}</p>
          {(pickupPoints ?? []).map((point) => {
            const id = String(point.id);
            const own = ownHours(id);
            const name = [point.label, point.city].filter(Boolean).join(", ");
            return (
              <div key={id} className="space-y-2" data-testid="order-windows-point">
                <p className="font-medium text-text">{name}</p>
                <Checkbox checked={own} onChange={(e) => toggleOwn(id, e.target.checked)} disabled={!own && rows.length + seedSize > MAX_WINDOWS}>
                  {t("point_own_hours")}
                </Checkbox>
                {own && (
                  <ul className="space-y-3 ps-4">
                    {rows.map((row, index) =>
                      String(row.location_id) === id ? (
                        <WindowRow key={`${index}-${row.weekday}`} row={row} fixedKind onChange={(next) => update(index, next)} onRemove={() => remove(index)} />
                      ) : null,
                    )}
                    {rows.length < MAX_WINDOWS && (
                      <li>
                        <Button variant="ghost" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => setRows((old) => [...old, { ...NEW_ROW, location_id: id, zone_name: null }])}>
                          {t("add")}
                        </Button>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            );
          })}
        </section>
      )}
      {!deliveryPriced && rows.some((row) => row.fulfilment === "delivery") && (
        <InlineMessage tone="info">
          <span data-testid="order-windows-no-delivery-price">{t("no_delivery_price")}</span>{" "}
          <Link href="/producer/dashboard/edit#delivery" className="font-semibold underline whitespace-nowrap">{t("no_delivery_price_link")}</Link>
        </InlineMessage>
      )}
      <div className="flex flex-wrap gap-2">
        {!showPoints && addShared}
        <Button size="sm" onClick={save} loading={state.busy} data-testid="order-windows-save">{tHours("save_cta")}</Button>
      </div>
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {state.saved && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
    </details>
  );
}
