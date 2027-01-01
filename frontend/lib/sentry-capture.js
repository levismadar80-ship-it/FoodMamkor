// @ts-check
/**
 * Module:   sentry-capture
 * Purpose:  The calls the app makes into Sentry (captureException,
 *           captureMessage, setTag), without importing the SDK. In the browser
 *           a call made before the SDK has loaded is queued; a report asks it
 *           to load now, a tag only waits (MEH-4088). Once lib/sentry-browser.js has started the SDK it hands it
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
    // Each export named, never read by key: a key read keeps the whole
    // namespace in the browser chunk too (MEH-4088).
    // Only the one export this call needs is read: vitest throws on a mock
    // export that is missing, and a test may mock the SDK with setTag alone.
    import("@sentry/nextjs").then((sdk) => {
      if (method === "captureException") /** @type {any} */ (sdk.captureException)(...args);
      else if (method === "captureMessage") /** @type {any} */ (sdk.captureMessage)(...args);
      else /** @type {any} */ (sdk.setTag)(...args);
    }).catch(() => { /* the Sentry SDK itself failed to load on the server: there is nowhere left to report it */ });
    return;
  }
  if (queue.length < MAX_QUEUED) queue.push([method, args]);
  // A tag goes out only with an event, so it waits in the queue and does not
  // start the SDK. useLaunchCohortTag sets one on every page mount, which
  // loaded the SDK during hydration, before the load event (MEH-4088).
  if (method !== "setTag") requestLoad?.();
}

/** @param {...any} args */
export const captureException = (...args) => call("captureException", args);
/** @param {...any} args */
export const captureMessage = (...args) => call("captureMessage", args);
/** @param {...any} args */
export const setTag = (...args) => call("setTag", args);

/**
 * The loader in instrumentation-client.js: called on the first queued report
 * (captureException or captureMessage); a queued tag alone does not call it.
 * Never set without a DSN, so with no DSN every call stays a quiet no-op.
 * @param {() => void} load
 */
export function onFirstCapture(load) {
  requestLoad = load;
  if (queue.some(([method]) => method !== "setTag")) load();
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
