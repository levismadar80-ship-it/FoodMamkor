// @ts-check
/**
 * Module:   counted-visit
 * Purpose:  Is this a visit the owners' numbers should count? On the live site
 *           a browser driven by a program is not a visitor. The browser says so
 *           itself (navigator.webdriver, W3C WebDriver), whatever name the
 *           program gives it, so no list of names has to be kept.
 * Does NOT: replace the server's list (services/analytics.py
 *           is_bot_user_agent): crawlers that never run this code are held
 *           there. Off the live site everything is sent, because the E2E runs
 *           on staging and locally check that the clicks are counted.
 * Related:  lib/contact-tracking.js, lib/item-clicks.js,
 *           lib/search-impressions.js: every sender asks here
 *           (__tests__/countedVisit.test.js holds it).
 * History:  MEH-4467 (30/12/2026: about 95% of a week's page views on the live
 *           site came from browsers driven by a program, most of them ours).
 */

import {
  clientSentryEnvironment,
  isAutomatedBrowser,
} from "./sentry-environment.js";

/** @returns {boolean} */
export function isCountedVisit() {
  if (typeof globalThis.location === "undefined") return true;
  const live =
    clientSentryEnvironment(globalThis.location.hostname) === "production";
  return !(live && isAutomatedBrowser(globalThis.navigator));
}
