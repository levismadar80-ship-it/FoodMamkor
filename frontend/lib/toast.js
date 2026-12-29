// @ts-check
"use client";

/**
 * Minimal toast store — module-level pub/sub, no context provider needed.
 *
 * API (MEH-685 — semantic methods only; the legacy positional
 * `showToast(message, type, duration, options)` shim was removed once every
 * call site migrated):
 *
 *   showToast.success("נשמר")
 *   showToast.error("שגיאה")
 *   showToast.info("מידע", { action: { label, href } })
 *   showToast.success("נמחק", { id, action: { label, onClick } })  // closes on press
 *   dismissToast(id)
 *
 * Each method sets a default icon per type, resolved at render time in
 * Toaster.jsx (success → CheckCircle, error → WarningCircle, info → Info).
 * Pass `{ icon: <Bell size={18} /> }` to override the default for a bespoke
 * surface (favorites Heart, follow Bell, link copied, …).
 *
 * How long it stays: a plain confirmation 2.8 s, an error 6 s, a toast with a
 * button or a link 8 s (Apple HIG «Accessibility»: people need time to read
 * what leaves by itself). `{ duration }` overrides it; an error and a toast
 * with an action are never given less than their default (lifeOf).
 *
 * An error raised because a write failed leaves early in one case only: the
 * same write, sent again, was saved. «שגיאה בשליחה» never stays beside «תודה»
 * (lib/write-outcome.js ties the two; no call site does anything).
 *
 * The <Toaster /> component subscribes to this store and renders toasts
 * fixed to the bottom of the viewport. Mount it once in layout.js.
 *
 * This module is presentation-agnostic: it carries an opaque `icon` node but
 * never imports React/JSX. Default-icon-per-type resolution lives in
 * Toaster.jsx so the store stays a plain pub/sub.
 */

import { failedWriteNow, onWriteSaved } from "./write-outcome";

const DEFAULT_DURATION = 2800;
const ERROR_DURATION = 6000;
const ACTION_DURATION = 8000;

/**
 * How long a toast lives, by what the reader has to do with it. A caller can
 * ask for more; only a plain confirmation can ask for less.
 * @param {string} type @param {unknown} action @param {number} [asked]
 */
function lifeOf(type, action, asked) {
  if (action) return Math.max(ACTION_DURATION, asked ?? 0);
  if (type === "error") return Math.max(ERROR_DURATION, asked ?? 0);
  return asked ?? DEFAULT_DURATION;
}

let nextId = 1;
const listeners = new Set();
let toasts = [];
// MEH-3173: live auto-dismiss timer per toast key.
const keyedTimers = new Map();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts() {
  return toasts;
}

/** A link action, a button action, or null when the pair is incomplete. */
function actionOf(action) {
  if (!action?.label) return null;
  if (action.href) return { label: action.label, href: action.href };
  return typeof action.onClick === "function" ? { label: action.label, onClick: action.onClick } : null;
}

/** Take one toast off now, by its store key (the Toaster's own handle). @param {string} key */
export function closeToast(key) {
  clearTimeout(keyedTimers.get(key));
  keyedTimers.delete(key);
  if (!toasts.some((t) => t.key === key)) return;
  toasts = toasts.filter((t) => t.key !== key);
  listeners.forEach((l) => l());
}

/** @param {string} key @param {number} duration */
function startTimer(key, duration) {
  clearTimeout(keyedTimers.get(key));
  keyedTimers.set(key, setTimeout(() => closeToast(key), duration));
}

/** A toast with a button waits while a pointer or the focus is on it (WCAG 2.2.1). @param {string} key */
export function holdToast(key) {
  clearTimeout(keyedTimers.get(key));
}

/** …and gets its whole time again when they leave. @param {string} key */
export function releaseToast(key) {
  const entry = toasts.find((t) => t.key === key);
  if (entry) startTimer(key, entry.duration);
}

/**
 * enqueue — shared core for the semantic methods. Safe on the server (no-op).
 *
 * @param {string} message — Hebrew/English text
 * @param {"success"|"error"|"info"} type
 * @param {{ id?: string, duration?: number, icon?: React.ReactNode, action?: { label: string, href?: string, onClick?: () => void } }} options
 */
function enqueue(message, type, options) {
  if (typeof window === "undefined") return;
  // MEH-3173: one visible toast per key (sonner / react-hot-toast `id`
  // semantics). Raising the same key again replaces the visible toast in place
  // and restarts its timer, instead of stacking a copy. The key is the
  // explicit `options.id` when given; otherwise the type + message, so the
  // same sentence raised twice in a row (a double tap, parallel requests that
  // all fail the same way) is never stacked either. Different text → its own
  // toast, as before.
  const key =
    options && options.id != null ? `id:${options.id}` : `msg:${type}:${message}`;
  const id = `${key}#${nextId++}`;
  const existing = toasts.find((t) => t.key === key);
  const action = actionOf(options?.action);
  const duration = lifeOf(type, action, options?.duration);
  // `icon` is opaque to the store. null → Toaster falls back to the
  // default icon for `type`. A truthy node overrides that default.
  const icon = options && options.icon != null ? options.icon : null;
  // Keep the existing entry's React key so the Toaster updates it in place
  // (no exit/enter flicker) rather than remounting it.
  const about = type === "error" ? failedWriteNow() : null;
  // One sentence can stand for two writes that failed the same way: it leaves
  // when both were saved.
  const writes = about ? [...new Set([...(existing?.writes ?? []), about])] : [];
  const entry = { id: existing ? existing.id : id, key, message, type, icon, action, duration, writes };
  toasts = existing
    ? toasts.map((t) => (t.key === key ? entry : t))
    : [...toasts, entry];
  listeners.forEach((l) => l());
  startTimer(key, duration);
}

onWriteSaved((write) => {
  for (const t of toasts.filter((x) => x.writes.includes(write))) {
    t.writes = t.writes.filter((/** @type {string} */ w) => w !== write);
    if (t.writes.length === 0) closeToast(t.key);
  }
});

/** Close the toast raised with this `options.id` now. @param {string} id */
export function dismissToast(id) {
  closeToast(`id:${id}`);
}

/**
 * semantic — builds a `showToast.<type>(message, options)` method. The icon
 * default for the type is applied at render time in Toaster.jsx; an explicit
 * `options.icon` overrides it. `options.duration` sets the time, within the
 * floors of `lifeOf`.
 */
function semantic(type) {
  return (message, options = {}) => {
    enqueue(message, type, options);
  };
}

// MEH-685: methods-only object. There is no bare `showToast(...)` callable —
// the positional shim was removed after the call-site migration. errors.js
// dispatches dynamically via `showToast[type](...)`.
export const showToast = {
  success: semantic("success"),
  error: semantic("error"),
  info: semantic("info"),
};
