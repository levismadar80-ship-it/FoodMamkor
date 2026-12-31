// @ts-check
/**
 * Module:   AdminOrdersOnBehalfPanel
 * Purpose:  «הזמנות מהאתר בשם בית העסק» on the admin edit page: after the
 *           owner agreed, the admin turns site orders on (or off) for her, with
 *           the pickup days and hours and every priced product opened, in one
 *           save. The consent box is required on every save.
 * Touches:  GET/PUT /admin/producers/{id}/orders-on-behalf
 *           (backend/app/routers/admin_order_on_behalf.py).
 * Does NOT: change a saved business number, the lead time or any other
 *           setting — the owner's tab (OrderSettingsCard.jsx) owns those. While
 *           none is saved it asks for the number the owner gave; or change a
 *           delivery window (lib/orders-on-behalf.js carries them over). Renders
 *           nothing while site ordering is off (the routes answer 404).
 * Related:  AdminAlcoholPanel.jsx (the sibling panel, same load/hide shape),
 *           EventForm.jsx (the MEH-3873 consent box).
 * History:  MEH-4022 (creation — Irit Avivi, 29/11); follow-up 14/12 (the
 *           number field while none is saved, labels reused from the owner's tab).
 */
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Basket } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import ListLoadError from "@/components/ui/ListLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Checkbox from "@/components/ui/Checkbox";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import WeekdayChips from "@/components/ui/WeekdayChips";
import { daysOf, maskOf } from "@/lib/product-weekdays";
import { pickupRange, weekWithPickup } from "@/lib/orders-on-behalf";
import {
  GetOrdersOnBehalfAdminProducersProducerIdOrdersOnBehalfGetResponse as StateSchema,
  PutOrdersOnBehalfAdminProducersProducerIdOrdersOnBehalfPutResponse as SavedSchema,
} from "@/lib/generated/api.zod";
import SHARED from "@/lib/server-form-constants.json";


const NOT_FOUND = 404;

/** @typedef {import("@/lib/orders-on-behalf").PickupRange} PickupRange */

/** @param {string} producerId */
function useOrdersOnBehalf(producerId) {
  const [state, setState] = useState(/** @type {any} */ (null));
  const [hidden, setHidden] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    api.get(`/admin/producers/${producerId}/orders-on-behalf`)
      .then((r) => {
        if (!live) return;
        const parsed = StateSchema.safeParse(r.data); // rule 19
        if (parsed.success) setState(parsed.data);
        setLoadFailed(!parsed.success);
      })
      .catch((err) => {
        if (!live) return;
        if (err?.response?.status === NOT_FOUND) setHidden(true);
        else setLoadFailed(true);
      });
    return () => { live = false; };
  }, [producerId, attempt]);
  // The panel and its message stay until the answer: hiding them would move
  // the page under the finger.
  const retry = () => setAttempt((n) => n + 1);
  return { state, setState, hidden, loadFailed, retry };
}

/** @param {{ range: PickupRange, onChange: (r: PickupRange) => void }} props */
function PickupFields({ range, onChange }) {
  const t = useTranslations("admin.producers.orders_on_behalf");
  const tLocations = useTranslations("settings.locations.form");
  return (
    <div className="space-y-3">
      <p id="orders-on-behalf-days" className="text-sm font-medium">{tLocations("pickup_days_label")}</p>
      <WeekdayChips
        labelledBy="orders-on-behalf-days"
        value={maskOf(range.days)}
        onChange={(mask) => onChange({ ...range, days: daysOf(mask) })}
        testIdPrefix="orders-on-behalf-day"
      />
      <div className="flex flex-wrap gap-4">
        <TimeOfDaySelect label={t("from")} value={range.from} onChange={(from) => onChange({ ...range, from })} testId="orders-on-behalf-from" />
        <TimeOfDaySelect label={t("to")} value={range.to} onChange={(to) => onChange({ ...range, to })} testId="orders-on-behalf-to" />
      </div>
    </div>
  );
}

/** @param {{ state: any, openPriced: boolean, onOpenPriced: (v: boolean) => void }} props */
function ProductsLine({ state, openPriced, onOpenPriced }) {
  const t = useTranslations("admin.producers.orders_on_behalf");
  return (
    <div className="space-y-2">
      {state.priced_products > 0 && (
        <Checkbox checked={openPriced} onChange={(e) => onOpenPriced(e.target.checked)} data-testid="orders-on-behalf-open-priced">
          {t("open_priced", { count: state.priced_products })}
        </Checkbox>
      )}
      {state.unpriced_products > 0 && (
        <p className="text-sm text-muted" data-testid="orders-on-behalf-unpriced">{t("unpriced_note", { count: state.unpriced_products })}</p>
      )}
    </div>
  );
}

/** The owner's own label and help line (OrderSettingsCard), one copy. @param {{ value: string, onChange: (v: string) => void }} props */
function BusinessNumberField({ value, onChange }) {
  const t = useTranslations("dashboard.producer.orders.settings");
  return (
    <Input
      id="orders-on-behalf-business-id"
      label={t("business_id")}
      helperText={t("business_id_help")}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode="numeric"
      dir="ltr"
      maxLength={SHARED.field_max.AdminOrdersOnBehalfIn.business_id_number}
      data-testid="orders-on-behalf-business-id"
    />
  );
}

/** @param {{ checked: boolean, missing: boolean, onChange: (v: boolean) => void }} props */
function ConsentBox({ checked, missing, onChange }) {
  const t = useTranslations("admin.producers.orders_on_behalf");
  return (
    <div>
      <Checkbox
        id="orders-on-behalf-consent"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={missing ? "orders-on-behalf-consent-error" : undefined}
        data-testid="orders-on-behalf-consent"
      >
        {t("consent_label")}
      </Checkbox>
      {missing && <InlineMessage as="span" size="xs" id="orders-on-behalf-consent-error" className="mt-1 block">{t("consent_required")}</InlineMessage>}
    </div>
  );
}

/**
 * The PUT body. The week goes only when the admin changed the days or hours:
 * the panel shows one range, and re-sending it untouched would flatten an
 * owner's split or per-day hours into that range. Turning off sends no week.
 * The number goes only while none is saved and the admin typed one.
 * @param {boolean} enabled @param {{ state: any, range: PickupRange | null, openPriced: boolean, number: string }} form
 */
function bodyOf(enabled, { state, range, openPriced, number }) {
  if (!enabled) return { enabled, owner_consent: true };
  const week = range ? { week: { windows: weekWithPickup(state.windows, range) } } : {};
  const typed = !state.has_business_id_number && number.trim() ? { business_id_number: number.trim() } : {};
  return { enabled, owner_consent: true, ...week, open_priced_products: openPriced, ...typed };
}

/** @param {{ producerId: string, state: any, onSaved: (s: any) => void }} props */
function OrdersForm({ producerId, state, onSaved }) {
  const t = useTranslations("admin.producers.orders_on_behalf");
  const tShared = useTranslations("admin.producers.alcohol"); // «נשמר» / save error, one copy
  const [range, setRange] = useState(() => pickupRange(state.windows));
  const [rangeEdited, setRangeEdited] = useState(false);
  // Already on: the owner may have closed a product on purpose (sold out), so
  // a later save does not re-open it unless the admin ticks the box.
  const [openPriced, setOpenPriced] = useState(!state.enabled);
  const [number, setNumber] = useState("");
  const [consent, setConsent] = useState(false);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(/** @type {{ tone: string, text: string } | null} */ (null));
  const save = async (/** @type {boolean} */ enabled) => {
    if (!consent) {
      setMissing(true);
      document.getElementById("orders-on-behalf-consent")?.focus();
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.put(`/admin/producers/${producerId}/orders-on-behalf`, bodyOf(enabled, { state, range: rangeEdited ? range : null, openPriced, number }));
      const parsed = SavedSchema.safeParse(r.data); // rule 19
      if (!parsed.success) throw new Error("unexpected response");
      onSaved(parsed.data);
      setRangeEdited(false);
      setConsent(false);
      setMsg({ tone: "success", text: tShared("saved") });
    } catch (err) {
      setMsg({ tone: "error", text: detailToMessage(err?.response?.data?.detail) || tShared("error") });
    } finally {
      setBusy(false);
    }
  };
  const onConsent = (/** @type {boolean} */ v) => { setConsent(v); setMissing(false); };
  return (
    <div className="space-y-4">
      <PickupFields range={range} onChange={(r) => { setRange(r); setRangeEdited(true); }} />
      <ProductsLine state={state} openPriced={openPriced} onOpenPriced={setOpenPriced} />
      {!state.has_business_id_number && <BusinessNumberField value={number} onChange={setNumber} />}
      <ConsentBox checked={consent} missing={missing} onChange={onConsent} />
      <ActionRow>
        <Button onClick={() => save(true)} loading={busy} disabled={range.days.length === 0} data-testid="orders-on-behalf-on">
          {state.enabled ? t("save_changes") : t("turn_on")}
        </Button>
        {state.enabled && (
          <Button variant="outlined" onClick={() => save(false)} loading={busy} data-testid="orders-on-behalf-off">{t("turn_off")}</Button>
        )}
      </ActionRow>
      {msg && <InlineMessage tone={msg.tone === "success" ? "success" : undefined} data-testid="orders-on-behalf-message">{msg.text}</InlineMessage>}
    </div>
  );
}

/** @param {{ producerId: string }} props */
export default function AdminOrdersOnBehalfPanel({ producerId }) {
  const t = useTranslations("admin.producers.orders_on_behalf");
  const { state, setState, hidden, loadFailed, retry } = useOrdersOnBehalf(producerId);
  // Nothing until the GET answers: a frame that mounts and then vanishes
  // (flag off → 404) shifts the page (MEH-3872 CLS ceiling).
  if (hidden || (!state && !loadFailed)) return null;
  return (
    <Card as="section" padding="wide" data-testid="orders-on-behalf-panel" className="mb-6 max-w-4xl">
      <Heading level={2} className="mb-2 text-primary flex items-center gap-2">
        <Basket size={20} aria-hidden="true" /> {t("title")}
      </Heading>
      <p className="text-sm text-muted mb-4">{t("intro")}</p>
      {loadFailed && <ListLoadError inline message={t("load_error")} onRetry={retry} testId="orders-on-behalf-load-error" />}
      {state && (
        <>
          <p className="text-sm font-medium mb-4" data-testid="orders-on-behalf-status">{state.enabled ? t("status_on") : t("status_off")}</p>
          <OrdersForm producerId={producerId} state={state} onSaved={setState} />
        </>
      )}
    </Card>
  );
}
