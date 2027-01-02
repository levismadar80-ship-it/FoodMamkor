// @ts-check
"use client";

/**
 * Module:   OrderTracking
 * Purpose:  The tracking number on the card of a parcel that left: shown,
 *           added when it was not at hand, corrected or taken off.
 * Touches:  lib/parcel.js saveTracking.
 * Does NOT: ask for it while the parcel is marked as sent (ParcelLeftDialog
 *           in OrderDialogs.jsx) or message the customer: the number shows on
 *           the order page.
 * Related:  OrderCard.jsx (draws it)
 * History:  MEH-4467 (creation; Sapir 29/12/2026)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { AddButton } from "@/components/ui/ActionButton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import OptionalMark from "@/components/ui/OptionalMark";
import { isolate } from "@/lib/bidi";
import { detailToMessage } from "@/lib/errors";
import { PARCEL_LEFT, saveTracking, statusWord } from "@/lib/parcel";
import SHARED from "@/lib/server-constants.json";
import { FormDialog } from "./OrderDialogs";

/** @param {{ order: any, onClose: () => void, onDone: (order: any) => void }} props */
function TrackingDialog({ order, onClose, onDone }) {
  const t = useTranslations("dashboard.producer.orders");
  const [number, setNumber] = useState(order.tracking_number ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await saveTracking(order.id, number.trim() || null));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("actions.failed"));
      setBusy(false);
    }
  };
  return (
    <FormDialog id="order-tracking-dialog" title={t(order.tracking_number ? "tracking.change" : "tracking.add")} submitLabel={t("edit.save")} busy={busy} error={error} onClose={onClose} onSubmit={save}>
      <Input label={<>{t("tracking.label")} <OptionalMark /></>} dir="ltr" autoComplete="off" spellCheck={false} maxLength={SHARED.tracking_number_max} value={number} onChange={(/** @type {any} */ e) => setNumber(e.target.value)} />
      {order.source !== "owner" && <p className="text-sm text-fg-muted">{t("tracking.help")}</p>}
    </FormDialog>
  );
}

/** @param {{ order: any, onChanged: (order: any) => void }} props */
export default function OrderTracking({ order, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.tracking");
  const tStatus = useTranslations("order_status"); // one wording for the business and the customer
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  if (statusWord(order) !== PARCEL_LEFT) return null;
  const done = (/** @type {any} */ updated) => {
    setOpen(false);
    onChanged(updated);
  };
  const number = order.tracking_number;
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-sm text-text" data-testid="order-tracking">
      {number && <p className="min-w-0 break-words">{tStatus("tracking", { number: isolate(number) })}</p>}
      {number ? (
        <Button variant="text" size="sm" className="-my-2 -mx-2 !px-2" onClick={() => setOpen(true)} aria-label={t("change")} data-testid="order-tracking-open">{tCommon("change")}</Button>
      ) : (
        <AddButton size="small" onClick={() => setOpen(true)} data-testid="order-tracking-open">{t("add")}</AddButton>
      )}
      {open && <TrackingDialog order={order} onClose={() => setOpen(false)} onDone={done} />}
    </div>
  );
}
