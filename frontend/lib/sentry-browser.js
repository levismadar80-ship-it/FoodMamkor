// @ts-check
/**
 * Module:   sentry-browser
 * Purpose:  Start the browser Sentry SDK: init with the claim-token scrub, the
 *           sampling and the environment, and the consent-gated replay. Then
 *           report the errors that happened before it loaded.
 * Does NOT: decide WHEN it loads. instrumentation-client.js imports this module
 *           only after the page has loaded (MEH-4277), so the SDK, about 72KB gzip,
 *           is not part of the first load.
 * Related:  instrumentation-client.js (the loader and the early-error buffer),
 *           lib/claim-token.js, lib/sentry-replay-gate.js.
 * History:  MEH-2536 (init moved to instrumentation-client.js); MEH-4088 (lazy
 *           replay); MEH-4277 (moved here, loaded after the page).
 */
// MEH-4088: named imports, never `import * as`. A namespace object (passed to
// attachSentry, or read by key) keeps every export of @sentry/nextjs, feedback,
// profiling and the rest, in the chunk: 466KB raw measured on 08/12.
import {
  init,
  addIntegration,
  captureException,
  captureMessage,
  setTag,
  captureRouterTransitionStart,
} from "@sentry/nextjs";
import { scrubClaimTokens } from "./claim-token";
import { clientTracesSampleRate } from "./sentry-sampling";
import { replayAllowed } from "./sentry-replay-gate";
import { hasFullCookieConsent, COOKIE_CONSENT_EVENT } from "./cookie-consent";
import { clientSentryEnvironment, shouldDropClientEvent } from "./sentry-environment";
import { attachSentry } from "./sentry-capture";

const currentNavigator = () => (typeof navigator !== "undefined" ? navigator : undefined);

// MEH-2324 / MEH-3193: a replay records the page URL in rrweb events, which
// replays send without beforeSend and which beforeAddRecordingEvent cannot
// modify — so a tab that opens on a bearer-token link (/claim/<token>,
// /owner-invite/<token>) records no replay at all. A replay is also a session
// recording, so it waits for the "all" cookie answer, like Clarity does.
// The path is the one the tab OPENED on, which instrumentation-client.js
// records at once: by the time this loads, a client navigation may have left it.
// MEH-4088: loaded only once a replay is allowed. A static reference put the
// Replay recorder (rrweb) in the first-load bundle of every page, for every
// visitor, although most never accept all cookies. Sentry documents this
// lazy pattern (Session Replay → "Lazy-loading Replay").
const makeReplay = () =>
  import("./sentry-replay").then((lazy) =>
    lazy.replayIntegration({
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
    }),
  );

/**
 * Init Sentry and report what happened before it loaded.
 * @param {{ dsn: string, openedOn: string, early?: unknown[] }} options
 *   openedOn: the path the tab opened on; early: errors and rejection reasons
 *   caught before the SDK loaded.
 * @returns {typeof captureRouterTransitionStart}
 */
export function startSentry({ dsn, openedOn, early = [] }) {
  const pathname = openedOn;
  init({
    dsn,
    // Where the page runs, not NODE_ENV (which is "production" on staging too).
    environment:
      process.env.NEXT_PUBLIC_SENTRY_ENV ||
      clientSentryEnvironment(typeof window !== "undefined" ? window.location.hostname : ""),
    // MEH-2887: 0.1 on mehamakor.co.il, 0.01 on staging / previews (span quota).
    tracesSampleRate: clientTracesSampleRate(typeof window !== "undefined" ? window.location.hostname : ""),
    // MEH-3382 (rulings 17/11 §א2): 50 replays a month. At 1.0 one repeating
    // error burns them all in hours; 0.25 keeps a replay for most bugs.
    replaysOnErrorSampleRate: 0.25,
    replaysSessionSampleRate: 0,
    integrations: [],
    beforeSend(event) {
      // Local dev, and our own E2E runs / QA probes (navigator.webdriver),
      // which stub API failures on purpose: noise, not user errors.
      if (shouldDropClientEvent(process.env.NODE_ENV, currentNavigator())) return null;
      // MEH-2324: the owner-claim link is a bearer credential in its path
      // (/claim/<token>). Redact it from the URL, breadcrumbs and context.
      return scrubClaimTokens(event);
    },
    // MEH-2324: @sentry/nextjs 11 streams spans by default
    // (traceLifecycle "stream"), and then ignores beforeSendTransaction: a
    // claim-token URL would reach Sentry unredacted (the SDK warns so in the
    // console). "static" keeps the transaction path the scrub runs on.
    traceLifecycle: "static",
    beforeSendTransaction: (event) =>
      shouldDropClientEvent(process.env.NODE_ENV, currentNavigator()) ? null : scrubClaimTokens(event),
  });

  // Added after init, only once allowed: now if she already accepted all
  // cookies, otherwise the moment she does (the banner fires the event).
  let replayOn = false;
  const maybeAddReplay = () => {
    if (replayOn || !replayAllowed(pathname, hasFullCookieConsent())) return;
    replayOn = true;
    makeReplay().then(
      (replay) => addIntegration(replay),
      () => {
        // A failed chunk load only means no replay; a later consent event retries.
        replayOn = false;
      },
    );
  };
  if (typeof window !== "undefined") {
    maybeAddReplay();
    window.addEventListener(COOKIE_CONSENT_EVENT, maybeAddReplay);
  }

  // MEH-4277: the calls the app made through lib/sentry-capture.js while the
  // SDK loaded go out now, and later ones go straight through.
  attachSentry({ captureException, captureMessage, setTag });
  // What the page threw before the SDK arrived, reported now, as
  // Sentry's own Loader Script does with the errors it queues.
  for (const error of early) {
    captureException(error, { mechanism: { type: "onerror", handled: false } });
  }
  return captureRouterTransitionStart;
}
