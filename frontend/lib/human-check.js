// @ts-check
/**
 * Module:   human-check
 * Purpose:  The hidden robot check of the public forms (Cloudflare Turnstile):
 *           gets a one-time token when a person presses send, as the extra
 *           argument the form passes to `api.post`.
 * Touches:  loads challenges.cloudflare.com's script, on the first send only
 *           (in the business sign-up, once a phone is typed: the duplicate check).
 *           Never on page load: the newsletter form is in every page's footer.
 * Does NOT: decide anything. The server does; with no token it refuses, in
 *           Hebrew, and the form shows that line · run without
 *           NEXT_PUBLIC_TURNSTILE_SITE_KEY: the forms send as they always did.
 * Related:  backend/app/services/human_check.py (checks the token; the form
 *           names below are its `Form` list, held equal by HumanCheck.test.js); next.config.js (the CSP hosts)
 * History:  MEH-4467 (creation, Sapir 23/12/2026)
 */

import { env } from "@/lib/env.client";
import { detailToMessage } from "@/lib/errors";

/** @typedef {"order_phone_code" | "contact" | "newsletter" | "business_suggestion" | "signup" | "business_signup" | "forgot_password" | "registration" | "category_request" | "delivery_waitlist" | "report" | "request_photo" | "signup_import" | "identity_check" | "access_request" | "pricing_fill" | "chat"} HumanForm */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const HEADER = "X-Human-Check";
// Long enough for a slow phone. Once Cloudflare asks the person to tick a box,
// the wait is hers, not the network's.
const QUIET_WAIT_MS = 12000;
const PERSON_WAIT_MS = 120000;

/** @type {Promise<any> | null} */
let loading = null;

function loadTurnstile() {
  const ready = /** @type {any} */ (window).turnstile;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(/** @type {any} */ (window).turnstile);
    script.onerror = () => {
      // The next press tries again instead of failing for the whole visit.
      loading = null;
      script.remove();
      reject(new Error("turnstile script blocked"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * One widget, one token, then it is gone: a token is good for one send.
 * `box` is inside the form (or the sheet), so a tick box, in the rare case
 * Cloudflare shows one, is in front of the person and not behind a sheet.
 * @param {any} turnstile @param {HTMLElement} box @param {HumanForm} form
 * @returns {Promise<string | null>}
 */
function tokenFrom(turnstile, box, form) {
  return new Promise((resolve) => {
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** @type {string | undefined} */
    let id;
    const done = (/** @type {string | null} */ token) => {
      clearTimeout(timer);
      resolve(token);
      if (id) turnstile.remove(id);
    };
    const wait = (/** @type {number} */ ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => done(null), ms);
    };
    wait(QUIET_WAIT_MS);
    id = turnstile.render(box, {
      sitekey: env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
      action: form,
      appearance: "interaction-only",
      size: "flexible",
      theme: "light",
      language: document.documentElement.lang || "he",
      callback: done,
      "error-callback": () => done(null),
      "unsupported-callback": () => done(null),
      "before-interactive-callback": () => wait(PERSON_WAIT_MS),
    });
  });
}

/**
 * The server's words when it refused a send as a robot's, else null. For a form
 * whose own error line says only «it failed»: a blocked person needs to know why.
 * @param {any} err what `api.post` threw
 * @returns {string | null}
 */
export function robotRefusal(err) {
  const detail = err?.response?.data?.detail;
  return detail?.code === "human_check_failed" ? detailToMessage(detail) : null;
}

/**
 * The extra arguments for `api.post`: `api.post(url, body, ...(await
 * humanCheck("contact", formElement)))`. Empty with the check off, and empty
 * when no token came: the server's refusal is the one error path.
 * @param {HumanForm} form
 * @param {Element | null} host where a tick box may appear
 * @returns {Promise<[] | [{ headers: Record<string, string> }]>}
 */
export async function humanCheck(form, host) {
  if (!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return [];
  const box = document.createElement("div");
  (host ?? document.body).appendChild(box);
  try {
    // A blocker can leave the script hanging with neither load nor error.
    const turnstile = await Promise.race([
      loadTurnstile(),
      new Promise((resolve) => setTimeout(() => resolve(null), QUIET_WAIT_MS)),
    ]);
    const token = turnstile && (await tokenFrom(turnstile, box, form));
    return token ? [{ headers: { [HEADER]: token } }] : [];
  } catch {
    return [];
  } finally {
    box.remove();
  }
}
