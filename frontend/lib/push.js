// @ts-check
/**
 * MEH-54: Web Push subscription utility.
 * Handles the browser-side push subscription flow.
 */
import { captureException } from "@/lib/sentry-capture";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export async function getVapidPublicKey() {
  try {
    // MEH-1431: relative path through the Next.js /api/* rewrite proxy —
    // the browser must not hit the absolute Railway backend URL directly.
    const r = await fetch(`/api/push-vapid-key`);
    const { public_key } = await r.json();
    return public_key || "";
  } catch (error) {
    // A plain fetch, so lib/api.js never saw it: without this report a broken
    // key route only shows as alerts that never turn on.
    captureException(error, { tags: { push: "vapid-key" } });
    return "";
  }
}

export async function subscribeToPush() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;

  const vapidKey = await getVapidPublicKey();
  if (!vapidKey) return null;

  try {
    // MEH-1326: register the static /public/sw.js explicitly. next-pwa was
    // removed in MEH-372. ServiceWorkerRegister also registers it after load
    // (MEH-4793), but only in production and maybe later than this tap; without
    // a registration `navigator.serviceWorker.ready` never resolves.
    await navigator.serviceWorker.register("/sw.js");
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    if (existing) return existing.toJSON();

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
    return sub.toJSON();
  } catch (error) {
    // Permission was already given, so this is the push service or the worker
    // failing. The alerts panel says nothing when it gets null, so this report
    // is the only trace of it.
    captureException(error, { tags: { push: "subscribe" } });
    return null;
  }
}

/**
 * MEH-4650: this browser's push subscription, or null. Never registers or
 * subscribes, and never waits on `serviceWorker.ready` (which hangs when no
 * worker is registered). Throws when the browser refuses the read.
 */
export async function currentPushSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * MEH-4650: this browser's push address, or null on any failure. «Sign out of
 * all devices» sends it so this browser's order notifications stay on while
 * the other devices' end.
 * @returns {Promise<string | null>}
 */
export async function currentPushEndpoint() {
  try {
    if (!("serviceWorker" in navigator)) return null;
    const sub = await currentPushSubscription();
    return sub ? sub.endpoint : null;
  } catch {
    // No address to spare: the sign-out ends this browser's alerts too.
    return null;
  }
}

export async function requestPushPermission() {
  if (!("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

/** The browser's current subscription, without registering anything. */
export async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}
