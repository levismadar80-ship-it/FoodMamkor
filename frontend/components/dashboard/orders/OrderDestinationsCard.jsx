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
 * History:  MEH-4432 (creation, 08/12/2026) · MEH-4467 (a branch gets only its own
 *           orders, a courier deliveries only, or a backup only what she left
 *           unanswered, 26/12)
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";

import { PrivateName } from "@/components/PrivateScreen";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import StatePill from "@/components/ui/StatePill";
import { Link } from "@/i18n/navigation";
import { BACKUP_STEP, changeDestination, destinationStatus, loadDestinations, removeDestination, resendDestination, sendSampleOrder } from "@/lib/order-destinations";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { isolate } from "@/lib/bidi";
import { useAskFirst } from "@/lib/use-ask-first";
import { localPhone } from "@/lib/product-orders";
import { orderGroups, scopeBody, scopeValue } from "@/lib/order-scope";

import OrderDestinationForm, { NextStep, destinationError } from "./OrderDestinationForm";
import OrderScopeSelect from "./OrderScopeSelect";
import OrderSendWhenSelect from "./OrderSendWhenSelect";

/** @typedef {import("@/lib/order-destinations").OrderDestination} Dest */
/** @typedef {import("@/lib/order-destinations").DestinationStarted} Started */

/** @type {Record<string, import("@/components/ui/StatePill").StatusTone>} */
const STATUS_TONE = { live: "success", waiting: "warning", failing: "error" };

/**
 * One address: who, its state, what the owner can do, and (after an add or a
 * resend of this row) the next step. A confirmed row drops the next step.
 * @param {{ dest: Dest, groups: import("@/lib/order-scope").OrderGroups, started: Started | null, onStarted: (s: Started) => void, onChanged: () => void }} props
 */
function DestinationRow({ dest, groups, started, onStarted, onChanged }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const tError = useTranslations("error");
  const tStaff = useTranslations("dashboard.producer.staff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sample, setSample] = useState(/** @type {"" | "sent" | "failed"} */ (""));
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const status = destinationStatus(dest);
  const shown = dest.channel === "whatsapp" ? localPhone(dest.address) : dest.address;
  const who = dest.label || shown;
  const [scope, setScope] = useState(scopeValue(dest));
  const [step, setStep] = useState(dest.step ?? 1);
  const [saved, setSaved] = useState(/** @type {"" | "scope" | "when"} */ (""));
  const resendLabel = dest.channel === "whatsapp" ? "resend_whatsapp" : "resend_email";

  /** @param {() => Promise<unknown>} action */
  const run = (action) => {
    setBusy(true);
    setError("");
    setSample("");
    return action()
      .catch((err) => {
        // Gone already (another tab): show the list as it is now.
        if (err?.response?.status === 404) onChanged();
        else setError(destinationError(err, t, tError));
      })
      .finally(() => setBusy(false));
  };

  /**
   * Shown at once; a refused save puts the saved choice back.
   * @param {"scope" | "when"} which @param {Parameters<typeof changeDestination>[1]} change @param {() => void} back
   */
  const save = (which, change, back) => {
    setSaved("");
    run(() => changeDestination(dest.id, change).then(
      () => { setSaved(which); return onChanged(); },
      (err) => { back(); throw err; },
    ));
  };
  /** @param {string} next */
  const changeScope = (next) => { setScope(next); save("scope", scopeBody(next), () => setScope(scopeValue(dest))); };
  /** @param {number} next */
  const changeStep = (next) => { setStep(next); save("when", { step: next }, () => setStep(dest.step ?? 1)); };

  return (
    <li className="space-y-2 border-b border-border py-3 last:border-b-0" data-testid="destinations-row" data-status={status}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text" dir="ltr">{shown}</span>
        {dest.label && <span className="text-sm text-fg-muted">{dest.label}</span>}
        <StatePill tone={STATUS_TONE[status]}>{t(status === "live" && dest.step === BACKUP_STEP ? "status.backup" : `status.${status}`)}</StatePill>
      </div>
      {status !== "opted_out" && (
        <>
          <OrderScopeSelect groups={groups} value={scope} onChange={changeScope} who={who} saved={saved === "scope"} data-testid="destinations-which" />
          <OrderSendWhenSelect value={step} onChange={changeStep} who={who} saved={saved === "when"} data-testid="destinations-when" />
        </>
      )}
      {status === "failing" && <p className="text-xs text-fg-muted">{t("failing_hint")}</p>}
      {status === "opted_out" && <p className="text-xs text-fg-muted">{t("opted_out_hint")}</p>}
      {status === "waiting" && <PrivateName id={`${dest.id}-resend`}>{`${t(resendLabel)}: ${who}`}</PrivateName>}
      {status === "live" && <PrivateName id={`${dest.id}-sample`}>{`${t("sample")}: ${who}`}</PrivateName>}
      <PrivateName id={`${dest.id}-remove`}>{t("remove_aria", { who })}</PrivateName>
      <ActionRow>
        {status === "waiting" && (
          <Button variant="outlined" size="sm" busy={busy} aria-labelledby={`${dest.id}-resend`} onClick={() => run(() => resendDestination(dest.id).then(onStarted))} data-testid="destinations-resend">
            {t(resendLabel)}
          </Button>
        )}
        {status === "live" && (
          <Button variant="outlined" size="sm" busy={busy} aria-labelledby={`${dest.id}-sample`} onClick={() => run(() => sendSampleOrder(dest.id).then(
            (sent) => { setSample(sent ? "sent" : "failed"); if (!sent) onChanged(); },
            // One sample per address per 10 minutes: that 429 (Retry-After up to
            // 600 s) is «in a few minutes», not the daily «tomorrow» line run()
            // shows. The business-wide daily cap waits longer and keeps it.
            (err) => { if (err?.response?.status === 429 && Number(err.response.headers?.["retry-after"]) <= 600) setSample("failed"); else throw err; },
          ))} data-testid="destinations-sample">
            {t("sample")}
          </Button>
        )}
        <Button variant="outlined" size="sm" busy={busy} aria-labelledby={`${dest.id}-remove`} onClick={() => ask({ title: tAsk("destination.title", { who: isolate(who) }), body: tAsk("destination.body"), confirm: tStaff("remove"), run: () => run(() => removeDestination(dest.id).then(onChanged)) })} data-testid="destinations-remove">
          {tStaff("remove")}
        </Button>
      </ActionRow>
      {question}
      {started && status === "waiting" && <NextStep started={started} />}
      {sample === "sent" && <InlineMessage tone="success" data-testid="destinations-sample-sent">{t("sample_sent")}</InlineMessage>}
      {sample === "failed" && <InlineMessage data-testid="destinations-sample-failed">{t("sample_failed")}</InlineMessage>}
      {error && <InlineMessage>{error}</InlineMessage>}
    </li>
  );
}

/**
 * The list, read when the tab is first shown and again when the owner comes
 * back to the page (she confirmed on her phone meanwhile).
 * @param {boolean} active
 */
function useDestinations(active) {
  const [rows, setRows] = useState(/** @type {Dest[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const asked = useRef(false);
  const readVersion = useRef(0);
  const reload = () => {
    const version = ++readVersion.current;
    return loadDestinations()
      .then((list) => {
        if (version !== readVersion.current) return;
        setRows(list);
        setFailed(false);
      })
      .catch(() => { if (version === readVersion.current) setFailed(true); });
  };
  /** @param {Dest} row */
  const recordAdded = (row) => setRows((list) => [row, ...(list ?? []).filter((other) => other.id !== row.id)]);
  useEffect(() => {
    if (!active) return undefined;
    if (!asked.current) { asked.current = true; reload(); }
    const back = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [active]);
  return { rows, failed, reload, recordAdded };
}

/**
 * `active`: the tab holding the card is open. `groups`: how her orders split
 * (lib/order-scope.js); with two groups or more she chooses who gets which.
 * @param {{ active: boolean, groups?: import("@/lib/order-scope").OrderGroups }} props
 */
export default function OrderDestinationsCard({ active, groups = orderGroups({}) }) {
  const t = useTranslations("dashboard.producer.orders.destinations");
  const tError = useTranslations("error");
  const tList = useTranslations("registration.list");
  const { rows, failed, reload, recordAdded } = useDestinations(active);
  const [adding, setAdding] = useState(false);
  // One next step at a time, shown in its own row; a resend replaces it.
  const [started, setStarted] = useState(/** @type {Started | null} */ (null));

  /** @param {Started} next */
  const onAdded = (next) => {
    setAdding(false);
    setStarted(next);
    // The write is confirmed. An unavailable list must not hide its next step.
    recordAdded(next.destination);
    reload();
  };

  return (
    <Card as="section" className="space-y-3" aria-labelledby="destinations-title" data-testid="destinations">
      <Heading level={2} size={4} variant="sans" id="destinations-title">{t("title")}</Heading>
      <p className="text-sm text-fg-muted">{t("intro")}</p>
      <Link href={`${ORDERS_GUIDE_PATH}#more`} data-testid="destinations-guide" className="flex min-h-touch w-fit items-center md:min-h-8 text-sm font-semibold text-primary underline-offset-2 hover:underline focus-ring">
        {t("guide_link")}
      </Link>
      {failed && (
        // A text button: «הוספת מישהו» under it is the card's one outlined action.
        <InlineMessage data-testid="destinations-load-error">
          {tList("load_error")}
          <Button variant="text" size="sm" onClick={reload}>{tError("retry")}</Button>
        </InlineMessage>
      )}
      {rows && rows.length === 0 && <p className="text-sm text-fg-muted" data-testid="destinations-empty">{t("empty")}</p>}
      {rows && rows.length > 0 && (
        <ul data-testid="destinations-rows" aria-live="polite">
          {rows.map((d) => (
            <DestinationRow key={d.id} dest={d} groups={groups} started={started?.destination.id === d.id ? started : null} onStarted={setStarted} onChanged={reload} />
          ))}
        </ul>
      )}
      {adding ? (
        <OrderDestinationForm groups={groups} onAdded={onAdded} onCancel={() => setAdding(false)} />
      ) : (
        <Button variant="outlined" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => setAdding(true)} data-testid="destinations-open">
          {t("open")}
        </Button>
      )}
    </Card>
  );
}
