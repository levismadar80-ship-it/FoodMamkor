// @ts-check
"use client";
/**
 * Module:   OrderSheetSlotAlert
 * Purpose:  «לעדכן אותי במייל אם יתפנה» under a full order time (MEH-3216
 *           follow-up, Sapir 15/12; OpenTable / Resy «Notify»). After the
 *           tap: «נשלח לכם מייל אם יתפנה מקום במועד הזה.» and «ביטול העדכון».
 *           Signed out: to login and back, and the ask is finished there
 *           (PendingAlerts).
 * Touches:  GET /producers/{id}/slot-alerts/mine (once per business and
 *           account), PUT and DELETE /producers/{id}/slot-alert.
 * Does NOT: decide which times are full (menu.full_slots) or send anything:
 *           the server's order tick emails when the time has room again.
 * Related:  components/public/OrderSheetFullSlot.jsx,
 *           components/public/RestockControl.jsx (the same ask for a product),
 *           backend/app/routers/product_order_slot_alerts.py
 * History:  MEH-3216 follow-up (creation, 15/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Bell } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import api from "@/lib/api";
import { MySlotAlertsSchema } from "@/lib/api-responses";
import { useOptionalAuth } from "@/lib/auth-context";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import { isUnverifiedEmailError, refusalText } from "@/lib/errors";
import { SLOT_ALERT_INTENT, setPendingAction } from "@/lib/pending-action";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { showToast } from "@/lib/toast";
import { useKeyedRead } from "@/lib/use-keyed-read";

/** @typedef {{ start: string, fulfilment: string, location_id?: string | null, zone_name?: string | null }} SlotRef */

/** One slot as the server names it: start instant, kind and place. @param {SlotRef} s */
function slotAlertKey(s) {
  return [Date.parse(s.start), s.fulfilment, s.location_id ?? "", s.zone_name ?? ""].join("|");
}

/** @param {SlotRef} slot */
function params(slot) {
  const out = /** @type {Record<string, string>} */ ({ start: slot.start, fulfilment: slot.fulfilment });
  if (slot.location_id) out.location_id = slot.location_id;
  if (slot.zone_name) out.zone_name = slot.zone_name;
  return out;
}

/** @param {{ producerId: string, slot: SlotRef }} props */
export default function OrderSheetSlotAlert({ producerId, slot }) {
  const t = useTranslations("producer.detail.order_sheet");
  // The same failure line as the restock button (one string, not two keys).
  const tSave = useTranslations("restock");
  const auth = useOptionalAuth();
  const userId = auth?.user?.id ?? null;
  const key = userId ? `${producerId}:${userId}` : null;
  const { data, loading, setData } = useKeyedRead(key, async () => {
    const res = await api.get(`/producers/${producerId}/slot-alerts/mine`);
    // Rule 19: a payload that is not the contract reads as "waits for none".
    const parsed = MySlotAlertsSchema.safeParse(res.data);
    return new Set(parsed.success ? parsed.data.alerts.map(slotAlertKey) : []);
  });
  const [busy, setBusy] = useState(false);
  const [unverified, setUnverified] = useState(false); // MEH-4467: as RestockControl.
  const mine = slotAlertKey(slot);
  const waits = Boolean(data?.has(mine));
  // Signed in: wait for /mine before a tap, or its answer would land after
  // the save and put the button back.
  const reading = Boolean(userId) && loading;

  /** @param {boolean} on */
  const save = async (on) => {
    if (!userId) {
      // A full load: login reads the token on load (as RestockControl).
      setPendingAction(SLOT_ALERT_INTENT, producerId, params(slot)); // PendingAlerts finishes it.
      window.location.assign(loginHrefBackHere());
      return;
    }
    setBusy(true);
    setUnverified(false);
    try {
      if (on) await api.put(`/producers/${producerId}/slot-alert`, params(slot));
      else await api.delete(`/producers/${producerId}/slot-alert`, { params: params(slot) });
      setData((old) => {
        const next = new Set(old ?? []);
        if (on) next.add(mine);
        else next.delete(mine);
        return next;
      });
    } catch (err) {
      if (isUnverifiedEmailError(err)) setUnverified(true);
      else showToast.error(refusalText(err) ?? tSave("error"));
    } finally {
      setBusy(false);
    }
  };

  if (waits) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="order-sheet-slot-alert">
        <span className="text-sm text-primary" data-testid="order-sheet-slot-alert-waiting">{t("slot_alert_waiting")}</span>
        <Button variant="text" size="sm" busy={busy} onClick={() => save(false)} data-testid="order-sheet-slot-alert-cancel">
          {t("slot_alert_cancel")}
        </Button>
      </div>
    );
  }
  return (
    <>
      <Button variant="outlined" size="sm" busy={busy} disabled={reading} leadingIcon={<Bell size={16} aria-hidden="true" />} onClick={() => save(true)} data-testid="order-sheet-slot-alert">
        {t("slot_alert_ask")}
      </Button>
      {unverified && <UnverifiedEmailNotice className="w-full" text={tSave("needs_verified")} />}
    </>
  );
}
