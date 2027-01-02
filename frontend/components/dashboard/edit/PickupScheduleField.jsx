// @ts-check
"use client";
/**
 * Module:   PickupScheduleField
 * Purpose:  In the location editor, for a pickup point or a market stand:
 *           which weekdays it is open for pickup, and (optionally) its own
 *           order cutoff — «מקבלים הזמנות עד רביעי 15:00» for a Thursday
 *           pickup (MEH-3512). Replaces writing the day inside the label.
 * Does NOT: save or validate — LocationsEditor's buildPayload sends the three
 *           fields and the server whitelists them (schemas/catalog.py,
 *           schemas/order_cutoff.py → Hebrew 422). Pickup hours stay in
 *           LocationHoursField.
 * Related:  LocationsEditor.jsx (owner + admin, MEH-3333 — one component),
 *           components/PickupSchedule.jsx (the public lines).
 * History:  MEH-3512 (creation); MEH-4198 (`fromOrders`: a business that
 *           takes site orders sets the days in its order hours, so the
 *           point shows a pointer there instead of its own day picker).
 */
import { useTranslations } from "next-intl";
import { useNamesLocale } from "@/lib/place-names-context";
import { Link } from "@/i18n/navigation";
import { DELIVERY_DAYS, deliveryDayText } from "@/lib/delivery-days";
import Checkbox from "@/components/ui/Checkbox";
import Box from "@/components/ui/Box";
import OrderCutoffPicker from "@/components/dashboard/edit/OrderCutoffPicker"; // MEH-3511: shared with zones

/**
 * @param {{
 *   days: string[], cutoffDay: string, cutoffTime: string, fromOrders?: boolean,
 *   onChange: (patch: { pickup_days?: string[], order_cutoff_day?: string, order_cutoff_time?: string }) => void,
 * }} props
 */
export default function PickupScheduleField({ days, cutoffDay, cutoffTime, fromOrders = false, onChange }) {
  const t = useTranslations("settings.locations.form");
  const namesLocale = useNamesLocale();
  /** @param {string} day */
  const toggle = (day) =>
    onChange({
      pickup_days: DELIVERY_DAYS.filter((d) => (d === day ? !days.includes(d) : days.includes(d))),
    });
  return (
    <Box tone="white" className="space-y-3 px-3 py-2" data-testid="pickup-schedule">
      {fromOrders ? (
        <p className="text-sm text-fg-muted" data-testid="pickup-days-from-orders">
          {t("pickup_days_from_orders")}{" "}
          <Link href="/producer/dashboard/orders#order-windows" className="font-medium text-primary text-link">
            {t("pickup_days_from_orders_link")}
          </Link>
        </p>
      ) : (
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-fg-muted">{t("pickup_days_label")}</legend>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {DELIVERY_DAYS.map((day) => (
              <li key={day}>
                <Checkbox
                  className="inline-flex items-center gap-1.5 text-sm"
                  checked={days.includes(day)}
                  onChange={() => toggle(day)}
                  data-testid={`pickup-day-${day}`}
                >
                  {deliveryDayText(day, namesLocale)}
                </Checkbox>
              </li>
            ))}
          </ul>
          <span className="mt-1 block text-xs text-fg-muted">{t("pickup_days_hint")}</span>
        </fieldset>
      )}
      <OrderCutoffPicker
        day={cutoffDay}
        time={cutoffTime}
        hint={t("pickup_cutoff_hint")}
        testid="pickup-cutoff"
        onChange={onChange}
      />
    </Box>
  );
}
