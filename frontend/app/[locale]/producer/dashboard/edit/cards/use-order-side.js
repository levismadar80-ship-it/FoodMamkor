// @ts-check
"use client";
/**
 * Module:   use-order-side
 * Purpose:  What DeliveryCard needs from the order settings, so delivery is
 *           edited in one place: the parcel by post (loaded, edited and saved
 *           with the card) and the days of the delivery hours.
 * Touches:  GET + PUT /producers/me/order-settings (only the four shipping
 *           fields change), GET /producers/me/order-windows; on the admin's
 *           copy of the card only GET /admin/producers/{id}/orders-on-behalf.
 * Does NOT: show anything to a business that does not take orders on the site
 *           (null), or a parcel on the admin's copy: only the hours' days.
 *           A read that failed is not «does not take orders»: `failed` + `retry`,
 *           and one still on its way is `loading`; both lock what orders may own.
 * Related:  components/dashboard/orders/ShippingSettings.jsx ·
 *           lib/order-delivery-terms.js.
 * History:  Refs MEH-4467 (creation); Refs MEH-4821 (leadHours, loading).
 */
import { useCallback, useEffect, useRef, useState } from "react";

import api from "@/lib/api";
import { isRefusal } from "@/lib/errors";
import { GetOrdersOnBehalfAdminProducersProducerIdOrdersOnBehalfGetResponse as OnBehalfSchema } from "@/lib/generated/api.zod";
import { withSeen } from "@/lib/use-seen";
import { deliveryHourDays, onePrice, pageTerms, parcelPage, shippingBody, shippingForm } from "@/lib/order-delivery-terms";
import { loadSettings, loadWindows, saveSettings } from "@/lib/product-orders";

// ProducerOrderSettingsIn's required fields: sent back as they were read, and
// with `seen`, so a newer value from another window is kept. The test compares
// this list with openapi.json.
export const REQUIRED_SETTINGS = [
  "enabled", "auto_confirm", "auto_confirm_slot_cap", "cancel_cutoff_hours", "shabbat_observant",
  "min_order_agorot", "slot_minutes", "lead_time_hours", "business_id_number",
];

/** @param {any} settings @param {string[]} keys */
const onlyKeys = (settings, keys) => Object.fromEntries(keys.map((key) => [key, settings[key] ?? null]));

const OWN = "/producers/me";

/** What each side reads: the order settings (the owner's only), whether ordering is on, and the week.
 * @param {string} saveUrl @returns {Promise<{ settings: any, windows: any[] } | null>} */
async function readOrders(saveUrl) {
  if (saveUrl !== OWN) {
    const { data } = await api.get(`${saveUrl}/orders-on-behalf`);
    const state = OnBehalfSchema.parse(data); // rule 19
    return state.enabled ? { settings: null, windows: state.windows } : null;
  }
  const settings = await loadSettings();
  // Off, and no parcel either: nothing of the orders is hers yet.
  if (!settings || !(settings.enabled || settings.shipping_enabled)) return null;
  return { settings, windows: settings.enabled ? (await loadWindows()).windows : [] };
}

/** The notice as DeliveryCard saves it: with site orders the orders page owns it, and left out means unchanged.
 * @template T @param {ReturnType<typeof useOrderSide>} orders @param {T} notice @returns {T | {}} */
export const unlessOrdersOwn = (orders, notice) => (orders?.locked || orders?.leadHours !== undefined ? {} : notice);

/**
 * @param {string} saveUrl where DeliveryCard saves: the owner's page or, for the admin, one business
 * @param {any} form DeliveryCard's form @param {any} saved its last saved copy
 */
export function useOrderSide(saveUrl, form, saved) {
  const [settings, setSettings] = useState(/** @type {any} */ (null));
  const [hours, setHours] = useState(/** @type {ReturnType<typeof deliveryHourDays> | null} */ (null));
  const [parcel, setParcel] = useState(/** @type {any} */ (null));
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0); // an answer to an older read, or after leaving, is dropped
  const load = useCallback(() => {
    const ticket = ++latest.current;
    return readOrders(saveUrl)
      .then((read) => {
        if (ticket !== latest.current) return;
        setFailed(false);
        if (!read) return;
        setSettings(read.settings);
        setHours(deliveryHourDays(read.windows));
      })
      // A server «no» is not hers to retry; the rest of the card works either way.
      .catch((err) => ticket === latest.current && setFailed(!isRefusal(err)))
      .finally(() => ticket === latest.current && setLoading(false));
  }, [saveUrl]);
  useEffect(() => {
    load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  if (failed) return { failed, retry: load, locked: true, shown: false, dirty: false, save: async () => {} };
  if (loading) return { locked: true, shown: false, dirty: false, save: async () => {} };
  if (!hours) return null;
  // A zone renamed in this save carries its hours to the new name.
  const refreshHours = async () => {
    if (Object.keys(hours.byZone).length === 0) return;
    const read = await readOrders(saveUrl).catch(() => /* the hours stay as shown until the next save; lib/api.js reported a 5xx */ null);
    if (read) setHours(deliveryHourDays(read.windows));
  };
  const hoursHref = saveUrl === OWN ? undefined : "#edit-orders";
  if (!settings) return { hours, hoursHref, shown: false, dirty: false, save: refreshHours };

  const stored = shippingForm(settings);
  // «משלוחים» unticked: the parcel goes with it. One saved while «משלוחים» was off stays in view.
  const shown = form.offersDelivery || (stored.shipping_enabled && !saved.offersDelivery);
  const now = parcel ?? stored;
  const savedPage = pageTerms(saved);
  const page = parcelPage(now, stored, pageTerms(form), savedPage);
  const shared = onePrice(now, stored, page, savedPage);
  const { body, problem } = shippingBody(shown ? now : { ...stored, shipping_enabled: false }, shared ? page : null);
  const touched = shown ? parcel !== null : stored.shipping_enabled;
  return {
    parcel: now,
    set: (/** @type {Record<string, any>} */ patch) => setParcel({ ...now, ...patch }),
    page,
    shared,
    hours,
    // The notice site orders ask for; undefined while ordering is off.
    leadHours: settings.enabled ? settings.lead_time_hours : undefined,
    hoursHref,
    shown,
    dirty: touched,
    problem: touched ? problem : undefined,
    save: async () => {
      if (touched || (shared && now.shipping_enabled)) {
        const changed = Object.entries(body ?? {}).some(([key, value]) => (value ?? null) !== (settings[key] ?? null));
        // `seen` for all of it: a parcel switched off in another window stays
        // off. A price the page's own save just moved (price_follows_page) is
        // the same value here, which the server does not call a conflict.
        const sent = parcel;
        if (changed) setSettings(await saveSettings(withSeen({ ...onlyKeys(settings, REQUIRED_SETTINGS), ...body }, settings)));
        // MEH-4467: a parcel price typed while this save was on its way stays.
        setParcel((p) => (p === sent ? null : p));
      }
      await refreshHours();
    },
  };
}
