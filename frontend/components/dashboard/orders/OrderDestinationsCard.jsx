// @ts-check
"use client";
/**
 * Module:   OrderDestinationsCard
 * Purpose:  «לשלוח הזמנות גם למישהו נוסף» in Orders → «הגדרות»: the extra
 *           WhatsApp numbers and emails that get a copy of each new order,
 *           their state, and the add form. Placement A, Sapir 08/12/2026
 *           (project files order-destinations/placement-study.md).
 * Touches:  /producers/me/order-destinations (list when first shown, add, send the
 *           confirm request again, remove) via lib/order-destinations.js.
 * Does NOT: confirm an address (the person does, from their own phone or
 *           inbox: backend/app/services/order_destination_verify.py), or
 *           resume one paused for failures (admin only).
 * Related:  OrderDestinationForm.jsx (the form and the next step);
 *           backend/app/routers/admin_order_destinations.py (the admin twin)
 * History:  MEH-4432 (creation, 08/12/2026)
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";

import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { errorMessage } from "@/lib/errors";
import { destinationStatus, loadDestinations, removeDestination, resendDestination } from "@/lib/order-destinations";
import { localPhone } from "@/lib/product-orders";

import OrderDestinationForm, { NextStep } from "./OrderDestinationForm";

/**
 * One address: who, its state, and what the owner can do about it.
 * @param {{ dest: import("@/lib/order-destinations").OrderDestination, onChanged: () => void }} props
 */
function DestinationRow({ dest, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const tError = useTranslations("error");
  const tStaff = useTranslations("dashboard.producer.staff");
  const [started, setStarted] = useState(/** @type {import("@/lib/order-destinations").DestinationStarted | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = destinationStatus(dest);
  const shown = dest.channel === "whatsapp" ? localPhone(dest.address) : dest.address;

  /** @param {() => Promise<unknown>} action */
  const run = (action) => {
    setBusy(true);
    setError("");
    action()
      .catch((err) => setError(errorMessage(err, tError)))
      .finally(() => setBusy(false));
  };

  return (
    <li className="space-y-2 border-b border-border py-3 last:border-b-0" data-testid="destinations-row" data-status={status}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text" dir="ltr">{shown}</span>
        {dest.label && <span className="text-sm text-fg-muted">{dest.label}</span>}
        <Badge variant={status === "live" ? "primary" : "muted"} size="sm">{t(`status.${status}`)}</Badge>
      </div>
      {status === "failing" && <p className="text-xs text-fg-muted">{t("failing_hint")}</p>}
      <div className="flex flex-wrap gap-2">
        {status === "waiting" && (
          <Button variant="outlined" size="sm" disabled={busy} onClick={() => run(() => resendDestination(dest.id).then(setStarted))} data-testid="destinations-resend">
            {t("resend")}
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => run(() => removeDestination(dest.id).then(onChanged))} data-testid="destinations-remove">
          {tStaff("remove")}
        </Button>
      </div>
      {started && <NextStep started={started} />}
      {error && <InlineMessage>{error}</InlineMessage>}
    </li>
  );
}

/** @param {{ active: boolean }} props `active`: the tab holding the card is open. */
export default function OrderDestinationsCard({ active }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const [rows, setRows] = useState(/** @type {import("@/lib/order-destinations").OrderDestination[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(/** @type {import("@/lib/order-destinations").DestinationStarted | null} */ (null));

  const reload = () =>
    loadDestinations()
      .then((list) => { setRows(list); setFailed(false); })
      .catch(() => setFailed(true));
  const asked = useRef(false);
  // First read when the card is first shown, not when the page loads.
  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    reload();
  }, [active]);

  /** @param {import("@/lib/order-destinations").DestinationStarted} started */
  const onAdded = (started) => {
    setAdding(false);
    setAdded(started);
    reload();
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="destinations">
      <p className="font-bold text-text">{t("title")}</p>
      <p className="text-sm text-fg-muted">{t("intro")}</p>
      {failed && <InlineMessage>{t("failed")}</InlineMessage>}
      {rows && rows.length === 0 && !added && <p className="text-sm text-fg-muted" data-testid="destinations-empty">{t("empty")}</p>}
      {rows && rows.length > 0 && (
        <ul data-testid="destinations-rows">
          {rows.map((d) => <DestinationRow key={d.id} dest={d} onChanged={reload} />)}
        </ul>
      )}
      {added && <NextStep started={added} />}
      {adding ? (
        <OrderDestinationForm onAdded={onAdded} onCancel={() => setAdding(false)} />
      ) : (
        <Button variant="outlined" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => { setAdded(null); setAdding(true); }} data-testid="destinations-open">
          {t("open")}
        </Button>
      )}
    </section>
  );
}
