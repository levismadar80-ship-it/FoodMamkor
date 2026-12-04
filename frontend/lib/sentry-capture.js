// @ts-check
/**
 * Module:   sentry-capture
 * Purpose:  The calls the app makes into Sentry (captureException,
 *           captureMessage, setTag), without importing the SDK. In the browser
 *           a call made before the SDK has loaded is queued and asks it to load
 *           now; once lib/sentry-browser.js has started the SDK it hands it
 *           here and the queue is replayed.
 * Does NOT: start Sentry or decide when it loads (instrumentation-client.js),
 *           or configure it (lib/sentry-browser.js). Server code may call it
 *           too: there the SDK is imported on demand, outside any browser bundle.
 * Related:  instrumentation-client.js (registers the loader), lib/sentry-browser.js
 *           (calls attachSentry after init).
 * History:  MEH-4277 (creation: a static `import * as Sentry` in lib/api.js or
 *           an error boundary put the whole SDK back in every page's first load).
 */

/** Calls kept while the SDK loads. A page that throws in a loop does not grow it past this. */
const MAX_QUEUED = 30;

/** @typedef {"captureException" | "captureMessage" | "setTag"} Method */

/** @type {null | Record<Method, (...args: any[]) => unknown>} */
let sdk = null;
/** @type {Array<[Method, any[]]>} */
const queue = [];
/** @type {null | (() => void)} */
let requestLoad = null;

/**
 * @param {Method} method
 * @param {any[]} args
 */
function call(method, args) {
  if (sdk) {
    sdk[method](...args);
    return;
  }
  if (typeof window === "undefined") {
    // Server: the SDK is set up by instrumentation.js; importing it here costs no browser bytes.
    import("@sentry/nextjs").then((s) => /** @type {any} */ (s)[method](...args), () => {});
    return;
  }
  if (queue.length < MAX_QUEUED) queue.push([method, args]);
  requestLoad?.();
}

/** @param {...any} args */
export const captureException = (...args) => call("captureException", args);
/** @param {...any} args */
export const captureMessage = (...args) => call("captureMessage", args);
/** @param {...any} args */
export const setTag = (...args) => call("setTag", args);

/**
 * The loader in instrumentation-client.js: called on the first queued call.
 * Never set without a DSN, so with no DSN every call stays a quiet no-op.
 * @param {() => void} load
 */
export function onFirstCapture(load) {
  requestLoad = load;
  if (queue.length) load();
}

/**
 * Called by lib/sentry-browser.js once the SDK is initialised: the queue is
 * sent in order, and later calls go straight through.
 * @param {Record<Method, (...args: any[]) => unknown>} started
 */
export function attachSentry(started) {
  sdk = started;
  for (const [method, args] of queue.splice(0)) started[method](...args);
}
