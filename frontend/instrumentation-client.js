// Sentry client-side init, after the page has loaded.
//
// Next.js runs instrumentation-client.js in the browser before the app
// hydrates. MEH-2536: this used to be sentry.client.config.js, which
// @sentry/nextjs only injects through webpack; Next 16 builds with Turbopack,
// so the file was never loaded and the browser sent Sentry nothing.
// Runs only when NEXT_PUBLIC_SENTRY_DSN is set so local dev and CI stay quiet.
//
// MEH-4277: the SDK (about 72KB gzip since MEH-4088) is NOT imported here any more.
// A static import put it in the first load of every page, ahead of the page's
// own code; PageSpeed charges the home page's LCP for every byte asked for
// before it. Same shape as Sentry's own Loader Script (docs.sentry.io →
// JavaScript → Loader Script): a few lines now that queue the page's
// unhandled errors, and the SDK later — after the `load` event and an idle
// moment, or at once when the first error arrives. The init itself lives in
// lib/sentry-browser.js.
// App code reports through lib/sentry-capture.js, never `@sentry/nextjs`
// directly: a report made before the SDK has loaded is queued there and loads
// it now; a tag is queued and waits (MEH-4088). Unhandled errors and rejections are queued here.
// MEH-3733: before anything that could parse — turns off Zod's eval probe.
import "./lib/zod-csp";
// MEH-4467: before any module that reads storage — a browser that blocks it
// throws on the read. Zod, above it, reads none.
import "./lib/storage-fallback";
import { onFirstCapture } from "./lib/sentry-capture";
import { navigationStarted } from "./lib/nav-progress";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

// Idle after load, but never later than this (ms) on a page that stays busy.
const IDLE_TIMEOUT_MS = 3000;
// Errors kept until the SDK arrives; a page that throws in a loop stops here.
const MAX_EARLY = 20;

/** @type {null | ((...args: any[]) => void)} */
let routerHook = null;

if (dsn && typeof window !== "undefined") {
  /** @type {unknown[]} */
  const early = [];
  // The path the tab opened on: the replay gate (MEH-2324) reads it, and a
  // client navigation may leave it before the SDK arrives.
  const openedOn = window.location.pathname + window.location.search;
  const onError = (/** @type {ErrorEvent} */ e) => {
    if (early.length < MAX_EARLY) early.push(e.error ?? e.message);
    start();
  };
  const onRejection = (/** @type {PromiseRejectionEvent} */ e) => {
    if (early.length < MAX_EARLY) early.push(e.reason);
    start();
  };
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    import("./lib/sentry-browser").then(
      ({ startSentry }) => {
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        routerHook = startSentry({ dsn, openedOn, early: early.splice(0) });
      },
      () => {
        // The chunk failed to load (offline, a deploy in between): no Sentry
        // on this page, as with an ad blocker. The page itself is unaffected.
      },
    );
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  onFirstCapture(start);
  const whenIdle = () =>
    "requestIdleCallback" in window
      ? window.requestIdleCallback(start, { timeout: IDLE_TIMEOUT_MS })
      : setTimeout(start, 0);
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}

// Navigation spans for the App Router (Sentry's instrumentation-client hook),
// and the top progress bar (MEH-2109: no route loading.js any more). The bar
// starts on every navigation, with or without a DSN; before the SDK has loaded
// there is no span to record into.
/** @param {string} url @param {"push" | "replace" | "traverse"} type */
export function onRouterTransitionStart(url, type) {
  navigationStarted(url, type);
  routerHook?.(url, type);
}
