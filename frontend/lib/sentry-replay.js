// @ts-check
/**
 * Module:   sentry-replay
 * Purpose:  The one export lib/sentry-browser.js loads lazily, once a replay is
 *           allowed. A dynamic import of "@sentry/nextjs" itself returns the
 *           whole namespace, so the bundler keeps every export (MEH-4088).
 * Related:  lib/sentry-browser.js.
 */
export { replayIntegration } from "@sentry/nextjs";
