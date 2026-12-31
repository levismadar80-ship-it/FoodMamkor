// @ts-check
/**
 * Module:   human-check
 * Purpose:  The hidden robot check of the public forms (Cloudflare Turnstile):
 *           gets a one-time token, as the extra argument the form passes to
 *           `api.post`. The check takes seconds, so it starts with the first
 *           touch of a field (`startHumanCheck`) and is ready by the send.
 * Touches:  loads challenges.cloudflare.com's script, once a person enters a field of a
 *           form (in the business sign-up, once a phone is typed: the duplicate check).
 *           Never on page load: the newsletter form is in every page's footer.
 *           Tells PostHog how long each send waited (`human_check_wait`; full consent only).
 * Does NOT: decide anything. The server does; with no token it refuses, in
 *           Hebrew, and the form shows that line · run without
 *           NEXT_PUBLIC_TURNSTILE_SITE_KEY: the forms send as they always did.
 * Related:  backend/app/services/human_check.py (checks the token; the form
 *           names below are its `Form` list, held equal by HumanCheck.test.js); next.config.js (the CSP hosts)
 * History:  MEH-4467 (creation, Sapir 23/12/2026)
 */

import { trackEvent } from "@/lib/analytics";
import { isCountedVisit } from "@/lib/counted-visit";
import { env } from "@/lib/env.client";
import { detailToMessage } from "@/lib/errors";

/** @typedef {"order_phone_code" | "contact" | "newsletter" | "business_suggestion" | "signup" | "business_signup" | "forgot_password" | "registration" | "category_request" | "delivery_waitlist" | "report" | "request_photo" | "signup_import" | "identity_check" | "access_request" | "pricing_fill" | "chat"} HumanForm */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const HEADER = "X-Human-Check";
const SCRIPT_WAIT_MS = 12000;
// The check took 7-8 s in desktop Chrome on the live site (30/12/2026), so a slow
// phone needs far more: giving up early refuses a real person. Once Cloudflare
// asks the person to tick a box, the wait is hers, not the network's.
const QUIET_WAIT_MS = 40000;
const PERSON_WAIT_MS = 120000;
const LEFT_POLL_MS = 500;
// The least a second check gets when the one the typing started used up the wait.
const LAST_WAIT_MS = 12000;
// Cloudflare refuses a token older than 5 minutes; this leaves a minute to send.
const TOKEN_FRESH_MS = 240000;

/** @type {Promise<any> | null} */
let loading = null;

function loadTurnstile() {
  const ready = /** @type {any} */ (window).turnstile;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    // A blocker can fail the script, swap it for an empty one, or leave it
    // hanging. The next press then tries again instead of failing for the visit.
    const blocked = () => {
      loading = null;
      script.remove();
      reject(new Error("turnstile script blocked"));
    };
    const timer = setTimeout(blocked, SCRIPT_WAIT_MS);
    script.onload = () => {
      clearTimeout(timer);
      const turnstile = /** @type {any} */ (window).turnstile;
      if (turnstile) resolve(turnstile);
      else blocked();
    };
    script.onerror = () => {
      clearTimeout(timer);
      blocked();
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
 * @param {boolean} [early] she is still typing: a check that needs her is dropped, and the send asks again
 * @param {number} [quietMs] how long to wait for an answer while Cloudflare asks nothing of her
 * @returns {Promise<string | null>}
 */
function tokenFrom(turnstile, box, form, early = false, quietMs = QUIET_WAIT_MS) {
  return new Promise((resolve) => {
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    /** @type {string | undefined} */
    let id;
    // A closed sheet takes the widget with it, and no callback comes then.
    const left = setInterval(() => box.isConnected || done(null), LEFT_POLL_MS);
    const done = (/** @type {string | null} */ token) => {
      clearTimeout(timer);
      clearInterval(left);
      resolve(token);
      if (id) turnstile.remove(id);
    };
    const wait = (/** @type {number} */ ms) => {
      clearTimeout(timer);
      timer = setTimeout(() => done(null), ms);
    };
    wait(quietMs);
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
      "before-interactive-callback": () => {
        if (early) return done(null);
        wait(PERSON_WAIT_MS);
        // The tick box may open below the fold of a long form or sheet.
        box.scrollIntoView?.({ block: "center" });
      },
    });
  });
}

/** @type {Map<HumanForm, { token: Promise<string | null>, at: number }>} */
const started = new Map();

/**
 * Start the check while the person fills the form: on the `<form>`, `onFocus`
 * (a field is entered, so the seconds before the first key count too) and
 * `onChange` (a new check once the token is old). The chat and the dialogs
 * focus a field by themselves on opening, so they use `onPointerDown`: whoever
 * only opens one is not checked. Safe on every keystroke: one check runs, and
 * a new one only once its token is too old to send. The widget
 * sits outside the form, so nothing moves under the person's hands.
 * @param {HumanForm} form
 */
export function startHumanCheck(form) {
  if (!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return;
  const last = started.get(form);
  if (last && Date.now() - last.at < TOKEN_FRESH_MS) return;
  const box = document.createElement("div");
  box.style.position = "fixed";
  box.style.bottom = "0";
  box.style.width = "300px"; // the least a flexible widget takes
  document.body.appendChild(box);
  const token = loadTurnstile()
    .then((turnstile) => tokenFrom(turnstile, box, form, true))
    .catch(() => /* Turnstile did not load: no token; the server then refuses in Hebrew and the form shows it */ null)
    .finally(() => box.remove());
  started.set(form, { token, at: Date.now() });
}

/**
 * The token the typing started, once: a token is good for one send. That check
 * runs outside the form, so this one watches the form: null once it is gone.
 * @param {HumanForm} form @param {HTMLElement} box @returns {Promise<string | null>}
 */
async function startedToken(form, box) {
  const early = started.get(form);
  started.delete(form);
  if (!early || Date.now() - early.at >= TOKEN_FRESH_MS) return null;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let left;
  const gone = new Promise((/** @type {(token: null) => void} */ resolve) => {
    left = setInterval(() => box.isConnected || resolve(null), LEFT_POLL_MS);
  });
  try {
    return await Promise.race([early.token, gone]);
  } finally {
    clearInterval(left);
  }
}

/**
 * The extra arguments for `api.post`: `api.post(url, body, ...(await
 * humanCheck("contact", formElement)))`. Empty with the check off, and empty
 * when no token came: the server's refusal is the one error path. Throws when
 * the form is gone before the check ended, so its own «not sent» line shows and
 * its button is free again.
 * @param {HumanForm} form
 * @param {Element | null} host where a tick box may appear; null = the form is gone
 * @returns {Promise<[] | [{ headers: Record<string, string> }]>}
 */
export async function humanCheck(form, host) {
  if (!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) return [];
  const box = document.createElement("div");
  box.style.margin = "0"; // a form's own row spacing must not move while we wait
  host?.appendChild(box);
  const sentAt = Date.now();
  /** @type {"left" | "token" | "none"} */
  let result = "left";
  try {
    let token = await startedToken(form, box);
    if (!token && box.isConnected) {
      const leftMs = Math.max(QUIET_WAIT_MS - (Date.now() - sentAt), LAST_WAIT_MS);
      token = await loadTurnstile()
        .then((turnstile) => (box.isConnected ? tokenFrom(turnstile, box, form, false, leftMs) : null))
        .catch(() => /* Turnstile did not load: no token; the server then refuses in Hebrew and the form shows it */ null);
    }
    if (!box.isConnected) throw new Error("the form closed before the robot check ended");
    result = token ? "token" : "none";
    return token ? [{ headers: { [HEADER]: token } }] : [];
  } finally {
    box.remove();
    // How long real people wait after the press: our own tries say little of a slow phone.
    if (isCountedVisit()) trackEvent("human_check_wait", { form, result, ms: Date.now() - sentAt });
  }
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
