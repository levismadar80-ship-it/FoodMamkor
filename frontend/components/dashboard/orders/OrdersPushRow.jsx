// @ts-check
"use client";

/**
 * Module:   OrdersPushRow
 * Purpose:  MEH-4650 — «התראה על הזמנה חדשה, גם כשהאתר סגור»: one switch that makes
 *           this browser (phone or computer) hear the business's new orders
 *           by Web Push, even when the site is closed.
 *           Under it, while on: a trial push to this device (MEH-4882).
 * Touches:  GET|POST|DELETE /producers/me/push-subscription (POST /test) · the browser's
 *           service worker /sw.js and its PushManager (lib/push.js).
 * Does NOT: unsubscribe the browser from the push service when turned off.
 *           The browser holds one subscription for the whole site, which the
 *           favorite-business alerts (AlertPrefsPanel) share; turning orders
 *           off only removes this business's row on the server.
 *           Does NOT show the notification: public/sw.js does, and a tap
 *           opens the orders page it names.
 * Related:  backend/app/routers/business_push.py, lib/push.js,
 *           lib/order-push-sign-out.js (off at sign-out, back at sign-in),
 *           components/AlertPrefsPanel.jsx (the consumer side of the same SW)
 * History:  MEH-4650 (creation, 17/12/2026); MEH-4882 (27/12: the trial push)
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { SkeletonBlock } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Switch from "@/components/ui/Switch";
import { IosAddToHomeSteps, useIosBrowserTab } from "@/components/InstallPrompt";
import api from "@/lib/api";
import { setPushOffHere } from "@/lib/app-badge";
import { useHydrated } from "@/lib/use-client-store";
import { forgetOrderPushReturn, orderPushEndSettled, orderPushReturned } from "@/lib/order-push-sign-out";
import { currentPushSubscription, requestPushPermission, subscribeToPush } from "@/lib/push";

/** Whether this browser can take a Web Push at all (iPhone: only from the
 * home-screen app), and has not blocked notifications for the site. */
function pushSupported() {
  const win = /** @type {any} */ (globalThis);
  return "serviceWorker" in navigator && "PushManager" in win && "Notification" in win && win.Notification.permission !== "denied";
}

/** On when this browser is subscribed and the server has it for this business. */
async function readState() {
  if (!pushSupported() || globalThis.Notification.permission !== "granted") return false;
  const sub = await currentPushSubscription();
  if (!sub) return false;
  // Signed in again just now: the notification may be on its way back.
  await orderPushReturned();
  // Access/proxy logs can include query parameters. Never put the push
  // capability URL in this read request, even if hashing is unavailable.
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub.endpoint));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const res = await api.get("/producers/me/push-subscription", { params: { endpoint: `sha256:${hex}` } });
  if (typeof res?.data?.subscribed !== "boolean") throw new Error("Invalid push subscription status");
  // The server is the truth for the app icon too, e.g. a lost response.
  setPushOffHere(!res.data.subscribed);
  return res.data.subscribed;
}

/** Turn on: permission → subscription → the server. False = cannot here. */
async function turnOn() {
  if (!(await requestPushPermission())) return false;
  const sub = await subscribeToPush();
  if (!sub?.endpoint) return false;
  await orderPushReturned(); // an earlier sign-out still on its way must not end this one
  await api.post("/producers/me/push-subscription", sub);
  await orderPushEndSettled();
  setPushOffHere(false);
  return true;
}

async function turnOff() {
  forgetOrderPushReturn();
  const sub = await currentPushSubscription();
  if (sub) await api.delete("/producers/me/push-subscription", { data: { endpoint: sub.endpoint } });
  // No push will update the number on the app icon from here on.
  setPushOffHere(true);
}

const TOO_MANY = 429;
const GONE = 410;

/**
 * «שליחת התראת ניסיון למכשיר הזה»: what the last trial came to, in words. The
 * switch is read again after a failure: a browser the push service no longer
 * knows is removed on the server, and the switch must not stay on.
 * @param {() => void} readAgain
 */
function useTestPush(readAgain) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(/** @type {"sent" | "failed" | "limited" | null} */ (null));
  const send = async () => {
    if (sending) return;
    setSending(true);
    setResult(null);
    let sub = null;
    try {
      sub = await currentPushSubscription();
      if (!sub) throw new Error("No push subscription in this browser");
      await api.post("/producers/me/push-subscription/test", { endpoint: sub.endpoint });
      setResult("sent");
    } catch (error) {
      const status = /** @type {any} */ (error)?.response?.status;
      const limited = status === TOO_MANY;
      // Dead for every alert in this browser. Kept, it would be saved again by
      // the next switch-on (subscribeToPush reuses it) and never deliver.
      if (status === GONE)
        await sub?.unsubscribe().catch(() => {
          // The browser keeps it; the row says «failed» either way.
        });
      setResult(limited ? "limited" : "failed");
      if (!limited) readAgain();
    } finally {
      setSending(false);
    }
  };
  return { sending, result, send, reset: () => setResult(null) };
}

/** The switch's state: on, busy, why it cannot be turned on, a failed save. */
function usePushSwitch() {
  const hydrated = useHydrated();
  // Null means the device's server state is unknown, not switched off.
  const [on, setOn] = useState(/** @type {boolean | null} */ (null));
  const [readFailed, setReadFailed] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [failed, setFailed] = useState(false);
  const reconcileIntent = useRef(/** @type {boolean | null} */ (null));
  // Read after hydration: the server cannot know this browser.
  const unsupported = hydrated && !pushSupported();

  useEffect(() => {
    if (!hydrated || unsupported) return;
    let live = true;
    readState()
      .then((state) => {
        if (!live) return;
        setOn(state);
        if (reconcileIntent.current !== null) {
          setFailed(state !== reconcileIntent.current);
          reconcileIntent.current = null;
        }
      })
      .catch(() => live && setReadFailed(true));
    return () => {
      live = false;
    };
  }, [hydrated, unsupported, readAttempt]);

  const retryRead = () => {
    setReadFailed(false);
    setReadAttempt((n) => n + 1);
  };

  /** The state is unknown until the new read answers, so nothing can be
   * switched meanwhile and a late answer cannot undo it. */
  const readAgain = () => {
    setOn(null);
    retryRead();
  };

  const toggle = async () => {
    // A read is never allowed to settle behind a write from this switch.
    if (on === null || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (on) {
        await turnOff();
        setOn(false);
      } else if (await turnOn()) {
        setOn(true);
      } else {
        setRefused(true);
      }
    } catch {
      // A response can be lost after committing; do not claim the old state.
      reconcileIntent.current = !on;
      setOn(null);
      retryRead();
    } finally {
      setBusy(false);
    }
  };
  return { on, busy, unavailable: unsupported || refused, failed, readFailed, retryRead, readAgain, toggle };
}

/** @param {{ onState?: (on: boolean | null) => void }} props  onState: hears on / off, and null while unknown */
export default function OrdersPushRow({ onState }) {
  const t = useTranslations("dashboard.producer.orders");
  const tRoot = useTranslations();
  const { on, busy, unavailable, failed, readFailed, retryRead, readAgain, toggle } = usePushSwitch();
  const test = useTestPush(readAgain);
  const flip = () => {
    test.reset();
    toggle();
  };

  useEffect(() => {
    onState?.(unavailable ? false : on);
  }, [on, unavailable, onState]);

  const reading = on === null && !unavailable && !readFailed;
  const iosTab = useIosBrowserTab();

  return (
    <div className="space-y-1" data-testid="orders-push-row" aria-busy={reading}>
      {/* Same shape as the sound switch above it (MEH-4651): switch, then label. */}
      <div className="flex items-center gap-3">
        {(on !== null || unavailable) ? (
          <Switch
            checked={on === true}
            onClick={flip}
            disabled={busy || test.sending || (unavailable && !on)}
            aria-labelledby="orders-push-label"
            data-testid="orders-push-switch"
          />
        ) : reading ? (
          <SkeletonBlock className="h-6 w-10 min-w-touch shrink-0 rounded-full" aria-hidden="true" data-testid="orders-push-reading" />
        ) : <span className="min-w-touch shrink-0" aria-hidden="true" />}
        <span id="orders-push-label" className="text-sm text-text">
          {t("push_toggle")}
        </span>
      </div>
      {on === true && (
        <Button variant="text" size="sm" className="-ms-3" onClick={test.send} busy={test.sending} disabled={busy} data-testid="orders-push-test">
          {t("push_test")}
        </Button>
      )}
      {test.result && (on !== false || test.result === "failed") && (
        <InlineMessage tone={test.result === "sent" ? "success" : "error"} data-testid="orders-push-test-result">
          {test.result === "failed" ? tRoot("error.api.push_test_failed") : t(`push_test_${test.result}`)}
        </InlineMessage>
      )}
      {unavailable && (
        <p className="text-sm text-fg-muted" data-testid="orders-push-unavailable">
          {t("push_unavailable")}
        </p>
      )}
      {unavailable && iosTab && (
        <p className="text-sm text-fg-muted" data-testid="orders-push-ios-steps">
          <IosAddToHomeSteps />
        </p>
      )}
      {failed && <InlineMessage tone="error">{t("push_save_error")}</InlineMessage>}
      {readFailed && !unavailable && (
        <InlineMessage tone="error">
          {tRoot("dashboard.producer.section_errors.tools")}
          <Button variant="text" size="sm" onClick={retryRead} data-testid="orders-push-read-retry">
            {tRoot("error.retry")}
          </Button>
        </InlineMessage>
      )}
    </div>
  );
}
