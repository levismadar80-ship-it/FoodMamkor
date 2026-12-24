// @ts-check
/**
 * Module:   owner-passkey
 * Purpose:  What this browser remembers about a business owner's passkey
 *           (MEH-4467): that one was added here, and whether the last sign-in
 *           used it. /login offers «להיכנס בלי סיסמה» only where it is
 *           remembered, so nobody else meets a button that cannot work for
 *           them. Also the name a new passkey gets in the settings list.
 * Touches:  localStorage, one key with no account in it. It outlives a
 *           sign-out on purpose (lib/browser-storage.js): signing in again is
 *           when it is needed.
 * Does NOT: talk to the server or to the device (lib/webauthn.js), or prove
 *           anything: the server checks the passkey.
 * Related:  lib/prehydration-flags-inline.js (publishes the key on <html>
 *           before the first paint, with the key written out),
 *           components/PasskeyLoginButton.jsx, components/OwnerPasskeyCard.jsx.
 * History:  MEH-4467 (creation).
 */
import { notifyClientStore } from "@/lib/use-client-store";

export const PASSKEY_DEVICE_KEY = "mehamakor.passkey_device";

/** @typedef {"added" | "last"} PasskeyDevice */

/** @returns {PasskeyDevice | null} */
export function readPasskeyDevice() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the pre-paint script puts the same value on <html>, so /login keeps the button's room from the first frame (globals.css)
    const value = globalThis.localStorage.getItem(PASSKEY_DEVICE_KEY);
    return value === "added" || value === "last" ? value : null;
  } catch {
    return null; // storage blocked: the other ways to sign in are all there
  }
}

/** @param {PasskeyDevice} value */
export function rememberPasskeyDevice(value) {
  try {
    globalThis.localStorage.setItem(PASSKEY_DEVICE_KEY, value);
  } catch {
    // Storage blocked: the passkey works, the button just is not offered.
  }
  notifyClientStore();
}

export function forgetPasskeyDevice() {
  try {
    globalThis.localStorage.removeItem(PASSKEY_DEVICE_KEY);
  } catch {
    // Storage blocked: nothing was kept.
  }
  notifyClientStore();
}

/** After any other way of signing in: the passkey is no longer the last one. */
export function passkeyWasNotLast() {
  if (readPasskeyDevice() === "last") rememberPasskeyDevice("added");
}

/**
 * Ask the device to stop offering a passkey the server no longer knows.
 * Newer browsers only; elsewhere the person removes it in the device settings.
 * @param {string | undefined} rpId
 * @param {string | undefined} credentialId
 */
export async function dropUnknownPasskey(rpId, credentialId) {
  forgetPasskeyDevice();
  const api = /** @type {any} */ (globalThis.window?.PublicKeyCredential);
  if (!rpId || !credentialId || typeof api?.signalUnknownCredential !== "function") return;
  try {
    await api.signalUnknownCredential({ rpId, credentialId });
  } catch {
    // A hint to the device, nothing depends on it.
  }
}

/** The person closed the device's window, or it timed out: not an error. */
export function passkeyPromptClosed(/** @type {any} */ err) {
  return err?.name === "NotAllowedError" || err?.name === "AbortError";
}

// Order matters: an Android user agent also says Linux, an iPhone's says Mac.
const DEVICES = /** @type {const} */ ([
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Macintosh/, "Mac"],
]);

/**
 * The device's own product name, the same in every language, or null. An iPad
 * that asks for desktop pages calls itself a Mac; only it has a touch screen.
 * @returns {string | null}
 */
export function deviceName() {
  if (typeof navigator === "undefined") return null;
  const name = DEVICES.find(([pattern]) => pattern.test(navigator.userAgent))?.[1] ?? null;
  return name === "Mac" && navigator.maxTouchPoints > 1 ? "iPad" : name;
}
