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
 * Related:  lib/order-window-editor.js (daysFromOrderWindow) · WindowDays.jsx · WindowRow.jsx
 * History:  MEH-3316 (creation; stage 4 of MEH-3216) · MEH-3752 (the lead
 *           carries a «?»; an order-setup draft replaces the rows, saved
 *           with the usual button) · MEH-3970 (a delivery row with no
 *           city priced says buyers will see pickup only) · MEH-4011 (the
 *           `style` prop: pickup or delivery for every row) · MEH-4187 (the
 *           week covers every pickup point; with 2+ points, a point can
 *           get its own hours; rows at a point that is gone are dropped) ·
 *           MEH-4233 (a delivery zone can get its own hours, the same way;
 *           her answer to the style question leaves a mixed week alone) ·
 *           MEH-4467 (the shared week as day rows, WindowDays; «הוספת שעות»
 *           per day)
 */

import { AddButton } from "@/components/ui/ActionButton";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import { Clock } from "@phosphor-icons/react";

import FieldHelpLabel from "@/components/FieldHelpLabel";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { daysFromOrderWindow } from "@/lib/order-window-editor";
import { saveWindows } from "@/lib/product-orders";
import { draftWindows } from "@/lib/order-setup-draft";
import { pickupPointName } from "@/lib/pickup-point-name";
import { useSeen } from "@/lib/use-seen";
import { DAY_KEYS } from "@/lib/hours";
import { isolate } from "@/lib/bidi";
import { Link } from "@/i18n/navigation";
import SettingRow from "./SettingRow";
import WindowDays from "./WindowDays";
import WindowRow from "./WindowRow";
import DisclosureRow from "@/components/ui/DisclosureRow";
import { uiNames } from "@/components/ui/UiNames";

const HHMM_LENGTH = 5;
const MAX_WINDOWS = 28;
const NEW_ROW = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };

/**
 * Stored windows → editable rows ("HH:MM"). A row at a point that is no
 * longer one of her pickup points is dropped (MEH-4187), and so is a row of
 * a zone she no longer has (MEH-4233), so her next save goes through.
 * `pointIds` / `zones` null = not known: keep those rows.
 * @param {any[]} windows @param {Set<string>|null} [pointIds] @param {Set<string>|null} [zones]
 */
function rowsFrom(windows, pointIds = null, zones = null) {
  const live = windows.filter(
    (row) => (!pointIds || !row.location_id || pointIds.has(String(row.location_id))) && (!zones || !row.zone_name || zones.has(row.zone_name)),
  );
  return live.map((row) => ({
    ...row,
    start_time: String(row.start_time).slice(0, HHMM_LENGTH),
    end_time: String(row.end_time).slice(0, HHMM_LENGTH),
  }));
}

/** What a list of windows says, in any order. @param {any[]} rows */
function windowsKey(rows) {
  return JSON.stringify(
    rows.map((r) => [r.weekday, String(r.start_time).slice(0, HHMM_LENGTH), String(r.end_time).slice(0, HHMM_LENGTH), r.fulfilment, r.location_id ?? null, r.zone_name ?? null].join("|")).sort(),
  );
}

/** producers.order_window → pickup rows, to prefill an empty week. */
export function prefillFrom(orderWindow) {
  return daysFromOrderWindow(orderWindow).flatMap((day, weekday) =>
    day.open
      ? day.ranges.map((range) => ({ weekday, start_time: range.from, end_time: range.to, fulfilment: "pickup" }))
      : [],
  );
}

/** A row of the whole business: no pickup point, no delivery zone.
 * @param {any} row */
const isShared = (row) => !row.location_id && !row.zone_name;

/**
 * The style answer's kind for the shared rows (MEH-4011), or null to leave
 * them as they are. MEH-4233: a week that already mixes pickup and delivery
 * is hers, so an answer does not turn half of it into the other kind.
 * @param {any[]} rows @param {string} fulfilment
 */
export function styleKindFor(rows, fulfilment) {
  const kinds = new Set(rows.filter(isShared).map((row) => row.fulfilment));
  return kinds.size > 1 ? null : fulfilment;
}

/**
 * The pickup-point or zone list under its heading and lead, folded (MEH-4467:
 * nine points were a phone screen of checkboxes). `startOpen` once, when the
 * card mounts: a place that already has hours of its own is never hidden.
 * @param {{ testId: string, title: string, lead: string, startOpen: boolean, children: import("react").ReactNode }} props
 */
function PlacesFold({ testId, title, lead, startOpen, children }) {
  return (
    <section className="border-t border-border pt-3" data-testid={testId}>
      <DisclosureRow
        className="border-t-0 space-y-3"
        defaultOpen={startOpen}
        label={<Heading level={3} variant="sans" className="font-semibold text-base text-text">{title}</Heading>}
        sub={uiNames(lead)}
      >
        {children}
      </DisclosureRow>
    </section>
  );
}

/**
 * One pickup point or delivery zone: its name, «שעות אחרות…», and when ticked
 * its own rows (MEH-4187 for points, MEH-4233 for zones).
 * @param {{ testId: string, name: string, checkLabel: string, rows: any[], ofPlace: (row: any) => boolean,
 *   newRow: any, seedSize: number, onToggle: (on: boolean) => void, setRows: (fn: (old: any[]) => any[]) => void,
 *   update: (index: number, row: any) => void, remove: (index: number) => void }} props
 */
function PlaceHours({ testId, name, checkLabel, rows, ofPlace, newRow, seedSize, onToggle, setRows, update, remove }) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const own = rows.some(ofPlace);
  return (
    <div className="space-y-2" data-testid={testId}>
      <p className="font-medium text-text">{name}</p>
      <Checkbox checked={own} onChange={(e) => onToggle(e.target.checked)} disabled={!own && rows.length + seedSize > MAX_WINDOWS}>
        {checkLabel}
      </Checkbox>
      {own && (
        <ul className="space-y-3 ps-4">
          {rows.map((row, index) =>
            ofPlace(row) ? (
              <WindowRow key={`${index}-${row.weekday}`} row={row} fixedKind onChange={(next) => update(index, next)} onRemove={() => remove(index)} />
            ) : null,
          )}
          {rows.length < MAX_WINDOWS && (
            <li>
              <AddButton size="small" onClick={() => setRows((old) => [...old, newRow])}>
                {t("add")}
              </AddButton>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * What is set now, in one line: the one window in full, more of them by kind
 * and number of days.
 * @param {any[]} rows the stored rows @param {string | null} timeMode
 */
function useWindowsState(rows, timeMode) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const tDays = useTranslations("opening_hours.weekdays");
  const tWhole = useTranslations("dashboard.producer.orders.settings");
  if (rows.length === 0) return timeMode === "day" ? tWhole("slot_day") : t("row_none");
  const kind = [...new Set(rows.map((row) => row.fulfilment))].sort().reverse()
    .map((key) => t(key === "delivery" ? "delivery" : "pickup"));
  const [row] = rows;
  if (rows.length === 1) {
    return t("row_one", { kind: kind[0], day: tDays(DAY_KEYS[row.weekday]), hours: isolate(`${row.start_time}–${row.end_time}`) });
  }
  const days = new Set(rows.map((one) => one.weekday)).size;
  return t(kind.length > 1 ? "row_many_both" : "row_many", { kind: kind[0], other: kind[1] ?? "", days });
}

/**
 * @param {{ windows: any[], orderWindow: any, collapsed?: boolean, onSaved?: (windows: any[]) => void, draft?: Record<string, unknown> | null, deliveryPriced?: boolean, style?: any, pickupPoints?: any[] | null, deliveryZones?: string[] | null, timeMode?: string | null, reportDirty?: (key: string, dirty: boolean) => void }} props
 *   collapsed: see OrderSettingsCard · onSaved: the week as saved · draft: an
 *   order-setup draft (MEH-3752); one with windows replaces the rows ·
 *   deliveryPriced: false when no city can be priced for a delivery
 *   (MEH-3970, from GET /producers/me/order-windows) · style: an «איך
 *   מזמינים אצלכם?» answer (MEH-4011); each new one sets every row, and a new
 *   row, to pickup or delivery · pickupPoints: her pickup points (MEH-4187,
 *   from GET /producers/me/order-windows); with 2+, each can get its own hours ·
 *   deliveryZones: her delivery zone names (MEH-4233, same source); each can
 *   get its own hours · timeMode: "day" takes orders by the day, where a week
 *   with no pickup row still hands over by pickup, any day.
 */
export default function OrderWindowsCard({ windows, orderWindow, collapsed = false, onSaved = undefined, draft = null, deliveryPriced = true, style = null, pickupPoints = null, deliveryZones = null, timeMode = null, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.orders.windows");
  const cityLabel = useCityLabel();
  const tHours = useTranslations("dashboard.producer.order_window");
  const tHelp = useTranslations("dashboard.producer.orders.help");
  const [prefilled, setPrefilled] = useState(() => (windows.length === 0 ? prefillFrom(orderWindow) : []));
  const pointIds = pickupPoints ? new Set(pickupPoints.map((p) => String(p.id))) : null;
  const zoneSet = deliveryZones ? new Set(deliveryZones) : null;
  const [rows, setRows] = useState(() => (prefilled.length ? prefilled : rowsFrom(windows, pointIds, zoneSet)));
  // MEH-4467: the rows as last opened or saved; any other rows are unsaved.
  const [baseline, setBaseline] = useState(() => JSON.stringify(rows));
  const dirty = JSON.stringify(rows) !== baseline;
  // Hours filled from «מתי מזמינים» are an offer until she saves them.
  const storedState = useWindowsState(prefilled.length > 0 ? [] : JSON.parse(baseline), timeMode);
  useEffect(() => {
    reportDirty("orderWindows", dirty);
    return () => reportDirty("orderWindows", false);
  }, [dirty, reportDirty]);
  // MEH-3625: the week as it was opened, for another window that changed it.
  const seen = useSeen({ windows });
  // MEH-4467: the point and zone lists start open only when one has its own hours.
  const [ownAtStart] = useState(() => ({ points: rows.some((row) => row.location_id), zones: rows.some((row) => row.zone_name) }));
  const [state, setState] = useState(/** @type {{ busy?: boolean, error?: string|null, saved?: string }} */ ({}));
  // A new draft with windows replaces the rows while rendering, once per draft.
  const [applied, setApplied] = useState(/** @type {any} */ (null));
  if (draft && draft !== applied) {
    setApplied(draft);
    const drafted = draftWindows(draft);
    if (drafted) {
      // MEH-4187: a draft is the shared week; a point's or zone's own hours stay.
      setRows((old) => [...drafted, ...old.filter((row) => !isShared(row))].slice(0, MAX_WINDOWS));
      setPrefilled([]); // the rows are the draft's now, not the hours'
      setState({});
    }
  }

  // MEH-4011: her answer turns every row to pickup or delivery, once per tap.
  const [styled, setStyled] = useState(/** @type {any} */ (null));
  if (style && style !== styled) {
    setStyled(style);
    // A row at a pickup point stays pickup (MEH-4187), a zone's stays
    // delivery, and a mixed week stays as it is (MEH-4233).
    setRows((old) => {
      const kind = styleKindFor(old, style.fulfilment);
      return kind ? old.map((row) => (isShared(row) ? { ...row, fulfilment: kind } : row)) : old;
    });
    setState({});
  }
  const fulfilment = styled?.fulfilment ?? NEW_ROW.fulfilment;

  const update = (/** @type {number} */ index, /** @type {any} */ row) => setRows((old) => old.map((item, i) => (i === index ? row : item)));
  const remove = (/** @type {number} */ index) => setRows((old) => old.filter((_, i) => i !== index));
  // MEH-4187: a point's own hours start as a copy of the shared pickup hours;
  // MEH-4233: a zone's, of the shared delivery hours.
  const toggleOwn = (/** @type {string} */ id, /** @type {boolean} */ on) =>
    setRows((old) => {
      if (!on) return old.filter((row) => String(row.location_id) !== id);
      const shared = old.filter((row) => isShared(row) && row.fulfilment === "pickup");
      const seed = shared.length ? shared : [NEW_ROW];
      return [...old, ...seed.map((row) => ({ ...row, fulfilment: "pickup", location_id: id, zone_name: null }))];
    });
  const toggleZone = (/** @type {string} */ name, /** @type {boolean} */ on) =>
    setRows((old) => {
      if (!on) return old.filter((row) => row.zone_name !== name);
      const shared = old.filter((row) => isShared(row) && row.fulfilment === "delivery");
      const seed = shared.length ? shared : [NEW_ROW];
      return [...old, ...seed.map((row) => ({ ...row, fulfilment: "delivery", location_id: null, zone_name: name }))];
    });
  // 2+ points, or one point that still holds own hours (her other point became
  // a branch), so hours buyers see are never hidden from her.
  const showPoints = (pickupPoints?.length ?? 0) >= 2 || rows.some((row) => row.location_id);
  // MEH-4467: with a pickup point the shared pickup hours are offered there, never
  // at the business's own address, and to nobody once every point has its own
  // (order_places.expand_to_points). Neither was said on this screen.
  const points = pickupPoints ?? [];
  const sharing = points.filter((p) => !rows.some((row) => String(row.location_id) === String(p.id)));
  let pickupNote = null;
  const pickupRows = rows.filter((row) => row.fulfilment === "pickup");
  if (points.length && (pickupRows.some(isShared) || (timeMode === "day" && !pickupRows.length))) {
    if (!sharing.length) pickupNote = t("points_all_own");
    else if (points.length === 1) pickupNote = t("points_only_one", { name: pickupPointName(points[0], cityLabel) });
  }
  // Ticking copies every shared pickup row (or one new row) into the point.
  const seedSize = Math.max(1, rows.filter((row) => isShared(row) && row.fulfilment === "pickup").length);
  // MEH-4233: her zones, and any zone a row still names (a draft, or zones not known).
  const zoneNames = [...new Set([...(deliveryZones ?? []), ...rows.filter((row) => row.zone_name).map((row) => row.zone_name)])];
  const showZones = zoneNames.length > 0;
  const zoneSeedSize = Math.max(1, rows.filter((row) => isShared(row) && row.fulfilment === "delivery").length);
  const save = async () => {
    setState({ busy: true });
    // MEH-4467: the answer replaces the rows only if they are still the ones
    // sent; «נשמר» shows only while they are the saved ones.
    const sent = JSON.stringify(rows);
    try {
      const saved = await saveWindows(rows, seen.add({ windows: rows }).seen?.windows);
      seen.open({ windows: saved });
      const fresh = rowsFrom(saved, pointIds, zoneSet);
      // Rows typed during the save stay only when the answer is what was sent;
      // otherwise (another window saved too) the stored rows win, as `seen` does.
      const asSent = windowsKey(fresh) === windowsKey(rows);
      setRows((old) => (asSent && JSON.stringify(old) !== sent ? old : fresh));
      setBaseline(JSON.stringify(fresh));
      onSaved?.(saved);
      setState({ saved: JSON.stringify(fresh) });
    } catch (err) {
      setState({ error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tHours("save_error") });
    }
  };

  // MEH-4467: a new shared row is added on the day she opened, as the kind of her answer.
  const addOn = (/** @type {number} */ weekday) => setRows((old) => [...old, { ...NEW_ROW, fulfilment, weekday }]);

  return (
    <SettingRow
      icon={Clock}
      title={t("title")}
      state={storedState}
      open={!collapsed}
      id="order-windows"
      data-testid="order-windows"
    >
      <FieldHelpLabel label={t("lead")} help={tHelp("windows")} testId="order-help-windows" />
      {prefilled.length > 0 && <InlineMessage tone="info">{t("prefilled")}</InlineMessage>}
      {rows.length === 0 && <p className="text-sm text-fg-muted">{t("empty")}</p>}
      {/* MEH-4467: the shared week as seven day rows; each opens to its windows. */}
      <WindowDays rows={rows} isShared={isShared} update={update} remove={remove} onAdd={addOn} canAdd={rows.length < MAX_WINDOWS} />
      {pickupNote && (
        <InlineMessage tone="info">
          <span data-testid="order-windows-pickup-note">{pickupNote} {t("points_add_place")}</span>{" "}
          <Link href="/producer/dashboard/edit#locations" className="font-semibold text-link whitespace-nowrap">{t("points_add_link")}</Link>
        </InlineMessage>
      )}
      {showPoints && (
        <PlacesFold testId="order-windows-points" title={t("points_title")} lead={t(points.length && !sharing.length ? "points_lead_own" : "points_lead")} startOpen={ownAtStart.points}>
          {(pickupPoints ?? []).map((point) => {
            const id = String(point.id);
            return (
              <PlaceHours
                key={id}
                testId="order-windows-point"
                name={pickupPointName(point, cityLabel)}
                checkLabel={t("point_own_hours")}
                rows={rows}
                ofPlace={(row) => String(row.location_id) === id}
                newRow={{ ...NEW_ROW, location_id: id, zone_name: null }}
                seedSize={seedSize}
                onToggle={(on) => toggleOwn(id, on)}
                setRows={setRows}
                update={update}
                remove={remove}
              />
            );
          })}
        </PlacesFold>
      )}
      {showZones && (
        <PlacesFold testId="order-windows-zones" title={t("zones_title")} lead={t("zones_lead")} startOpen={ownAtStart.zones}>
          {zoneNames.map((name) => (
            <PlaceHours
              key={name}
              testId="order-windows-zone"
              name={name}
              checkLabel={t("zone_own_hours")}
              rows={rows}
              ofPlace={(row) => row.zone_name === name}
              newRow={{ ...NEW_ROW, fulfilment: "delivery", location_id: null, zone_name: name }}
              seedSize={zoneSeedSize}
              onToggle={(on) => toggleZone(name, on)}
              setRows={setRows}
              update={update}
              remove={remove}
            />
          ))}
        </PlacesFold>
      )}
      {!deliveryPriced && rows.some((row) => row.fulfilment === "delivery") && (
        <InlineMessage tone="info">
          <span data-testid="order-windows-no-delivery-price">{t("no_delivery_price")}</span>{" "}
          <Link href="/producer/dashboard/edit#delivery" className="font-semibold text-link whitespace-nowrap">{t("no_delivery_price_link")}</Link>
        </InlineMessage>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={save} loading={state.busy} data-testid="order-windows-save">{tHours("save_cta")}</Button>
      </div>
      {state.error && <InlineMessage tone="error">{state.error}</InlineMessage>}
      {state.saved === JSON.stringify(rows) && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
    </SettingRow>
  );
}
