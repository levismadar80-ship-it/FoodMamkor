// @ts-check
/**
 * Module:   production-api-guard
 * Purpose:  Only Vercel builds and serves the site against the production
 *           server. Anywhere else (a thread, a laptop, CI) it stops before the
 *           first request.
 * Touches:  nothing. A pure check; next.config.js runs it on build, start and
 *           dev.
 * Does NOT: limit what a browser or a script asks production directly.
 * Related:  next.config.js, scripts/local-frontend.sh.
 * History:  MEH-4467 (creation, issue 8225). One `next build` asks /producers
 *           hundreds of times, many at once, and the production server is one
 *           process. On 28/12/2026 local builds and their browser tests were
 *           most of its load, and visitors waited seconds.
 */

const PRODUCTION_API_HOSTS = [
  "mehamakor.co.il",
  "www.mehamakor.co.il",
  "foodmamkor-production.up.railway.app",
];

/** @param {string | undefined} url */
function isProductionApi(url) {
  if (!url) return false;
  try {
    // A name may end in a dot («host.») and still be the same host.
    return PRODUCTION_API_HOSTS.includes(new globalThis.URL(url).hostname.replace(/\.$/, ""));
  } catch {
    return false; // not a URL: lib/env.client.js says so
  }
}

/** @param {Record<string, string | undefined>} env */
function assertNotLocalBuildOnProduction(env) {
  if (env.VERCEL) return;
  for (const name of ["BACKEND_URL", "NEXT_PUBLIC_API_URL"]) {
    if (!isProductionApi(env[name])) continue;
    throw new Error(
      `${name} is the production server (${env[name]}). A build or a local site ` +
        "sends it hundreds of requests and slows it for visitors. Start " +
        "scripts/local-backend.sh and use http://localhost:8000.",
    );
  }
}

module.exports = { assertNotLocalBuildOnProduction };
