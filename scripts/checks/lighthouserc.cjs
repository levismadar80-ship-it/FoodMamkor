/**
 * Purpose:  Fail when a page is slower or heavier than its performance
 *           budget, measured by Lighthouse on a phone profile (MEH-2749).
 * Does NOT: open a page that is not in its url list, or one behind a sign-in.
 *
 * Lighthouse CI performance budget — MEH-2749.
 *
 * Runs after each deploy (staging and production) against the live site, on a
 * phone profile (Lighthouse default: Moto G Power, slow 4G). Three runs per
 * page; every assertion reads the MEDIAN run, so one noisy run cannot redden
 * the job.
 *
 * Two kinds of line, on purpose:
 *   error — things a code change moves and a slow CI machine does not:
 *           bytes shipped, layout shift, a11y / SEO / best-practices scores.
 *           A red here is a regression in the diff.
 *   warn  — timing (performance score, LCP, TBT). Shared GitHub runners vary
 *           by tens of percent run to run; failing a deploy on them would be
 *           a flaky gate. They print in the log and the uploaded report.
 *
 * The numbers are a RATCHET from today, not the goal. Measured 06/11/2026 on
 * production, 3 runs × 5 pages (sandbox, median):
 *   page        perf  LCP ms  TBT ms  CLS    total KB  JS KB  a11y  seo
 *   /            57    5519    917   0.000    1157     685    99   100
 *   /producers   59    5521    755   0.057     901     571   100   100
 *   /map         56    6364    850   0.039     995     667   100   100
 *   /events      70    4186    611   0.064     836     515   100    92
 *   /about       63    5265    692   0.000     941     501   100   100
 * Two findings the first run surfaced (06/11), each red here until fixed:
 *   - / CLS 0.42 on staging every run, on production 1 run in 3: the
 *     route loading fallback is 40vh tall, so on a phone the footer is in the
 *     first screen and jumps out when the page streams in.
 *   - /events: Lighthouse reports "no meta description". The tag IS in the
 *     HTML, but in <body>: generateMetadata awaits getHubCount(), so Next
 *     streams the metadata after the shell (measured with curl, browser and
 *     Googlebot UA alike). Google renders JS and reads it; Lighthouse reads
 *     <head> only. That is why the SEO line is 0.85, not 0.9 — staging
 *     /events scores 0.86 once robots.txt is skipped.
 * MEH-3748 (23/11, v1.5.12/13 red): / weighed 1,424,116 bytes. Two cuts, no visible
 * change: the home «הצגה במפה» link prefetched static /map in full (76,656 B),
 * now on touch only; and the hero photo got a 1.75x step (w_1320, 131,681 B
 * JPEG XL instead of w_1600's 171,419 B) — Lighthouse's phone is DPR 1.75.
 * Expected ~1,307,700 bytes against the 1,331,200-byte line (23 KB margin);
 * the next post-deploy run is the measurement.
 * LCP 5–6 s is MEH-2233 (in progress) — when it lands, tighten the warn
 * lines here. Byte budgets sit ~10% above the heaviest page so normal growth
 * fits and a new heavy dependency does not.
 *
 * Base URL: LHCI_BASE_URL (default production). post-deploy-checks.yml runs
 * this on production only; since 20/12 e2e.yml also runs it, warn-only, on a
 * PR's own build at http://localhost:3000 (shard 2, one run per page), where
 * no secret exists. That build stays under these production lines (seed data,
 * no Sentry), so the PR gate is a comparison with staging instead:
 * page-weight-gate.mjs (MEH-4088, docs/ci/page-weight-gate.patch.md). It never reads VERCEL_AUTOMATION_BYPASS_SECRET: Lighthouse
 * applies extra headers to EVERY request the page makes (Chrome
 * Network.setExtraHTTPHeaders), so the staging bypass secret would reach
 * Cloudinary, Google, PostHog and Sentry. A staging run is a local one-off
 * (see docs/TESTING.md), never this config with the secret.
 */
const base = (process.env.LHCI_BASE_URL || "https://mehamakor.co.il").replace(/\/$/, "");

const PAGES = ["/", "/producers", "/map", "/events", "/about"];

// Staging answers robots.txt "Disallow: /" on purpose (it must never be
// indexed), which costs every staging page ~8 SEO points that production does
// not lose. Skip exactly those two audits off production, so the SEO line
// measures the same thing on both. Because robots-txt runs on production
// only, a robots.txt line the Lighthouse version does not know reds the first
// release that ships it and never staging: Lighthouse 12.6.1 (@lhci/cli
// 0.15.1) scored the MEH-2109 Agentmap/Schemamap lines 0 on v1.5.40, so the
// workflow runs @lhci/cli 0.17.0 (Lighthouse 13.8.0, which knows both). A new
// robots.txt directive is checked against the bundled version's safelist
// (core/audits/seo/robots-txt.js) first (MEH-4088).
const isProduction = /^https:\/\/mehamakor\.co\.il$/.test(base);

// MEH-3748: /events is noindex ON PURPOSE while its hub is known to be empty
// (MEH-2369, lib/listing-supply.js hubRobots), and a noindex page loses the
// is-crawlable weight of the SEO score (0.69 measured on v1.5.12/13). The same
// count decides the sitemap (hubBelongsInSitemap), so the sitemap is the
// product's own statement of intent: /events absent from it = noindex
// expected. Only then does /events trade the SEO score for the SEO audits one
// by one, minus is-crawlable. /events IN the sitemap, or a sitemap that could
// not be read, keeps the full 0.85 line — so an unintended noindex stays red.
const SEO_AUDITS_EXCEPT_CRAWLABLE = [
  "document-title",
  "http-status-code",
  "link-text",
  "crawlable-anchors",
  "robots-txt",
  "hreflang",
  "canonical",
  "image-alt",
];

/** @returns {boolean|null} true/false = /events is / is not in the sitemap; null = unknown */
function eventsInSitemap(origin) {
  const { execFileSync } = require("node:child_process");
  try {
    // Synchronous on purpose: LHCI loads this config with require().
    const xml = execFileSync(
      process.execPath,
      ["-e", "fetch(process.argv[1]).then(r=>{if(!r.ok)process.exit(2);return r.text()}).then(t=>process.stdout.write(t),()=>process.exit(3))", origin + "/sitemap.xml"],
      { encoding: "utf8", timeout: 20000 },
    );
    if (!xml.includes("<urlset")) return null;
    return /<loc>[^<]*\/events\/?<\/loc>/.test(xml);
  } catch {
    return null;
  }
}

/**
 * MEH-4088 (Sapir 09/12, option «גם וגם»): one byte line per page, not one
 * for the whole site. The single 1,300 KiB line was red on every release from
 * 27/11 on the two catalog pages only — they carry one card per business, and
 * the catalog grew to 32 businesses — so it no longer warned about anything.
 * Measured on v1.5.39 (run 48347644896, median of 3): / 1,419,858 B,
 * /producers 1,441,038 B. Each line below is that page's weight after
 * PR #6222 (about 10 KB less) plus about 5%: a new heavy dependency or a
 * payload regression still goes red. THE LINES ONLY GO DOWN: each cut from
 * the follow-up card lowers its page's line in the same PR. A page not listed
 * keeps the site line.
 * MEH-4519 (22/12): both lines re-set from a build of staging 663106a55 with
 * Sentry and PostHog on, Lighthouse 12, 3 runs: / 1,250,785 B, /producers
 * 1,228,582 B. Home gets 76 KB on top: six photos the sandbox could not load,
 * at their production size. Then 5% each, rounded to 10 KiB. v1.5.48 on
 * production was 1,738,447 and 1,777,308 B, red on both lines.
 */
const SITE_BYTE_BUDGET = 1300 * 1024;
const PAGE_BYTE_BUDGETS = { "/": 1360 * 1024, "/producers": 1260 * 1024 };

/** `matchingUrlPattern` for exactly one page path (no query, optional trailing slash). */
function pagePattern(path) {
  return `^https?://[^/]+${path === "/" ? "" : path}/?$`;
}

/** Every entry of the matrix carries the byte line of the pages it matches. */
function withByteBudget(assertions, budget) {
  return { ...assertions, "total-byte-weight": ["error", { maxNumericValue: budget, aggregationMethod: "median" }] };
}

function buildAssert(eventsNoindexExpected) {
  const assertions = {
    // error — regressions the diff causes
    "total-byte-weight": ["error", { maxNumericValue: SITE_BYTE_BUDGET, aggregationMethod: "median" }],
    "resource-summary:script:size": ["error", { maxNumericValue: 760 * 1024, aggregationMethod: "median" }],
    "cumulative-layout-shift": ["error", { maxNumericValue: 0.1, aggregationMethod: "median" }],
    "categories:accessibility": ["error", { minScore: 0.95, aggregationMethod: "median" }],
    "categories:seo": ["error", { minScore: 0.85, aggregationMethod: "median" }],
    "categories:best-practices": ["error", { minScore: 0.9, aggregationMethod: "median" }],
    // warn — timing, too noisy on shared runners to fail a deploy
    "categories:performance": ["warn", { minScore: 0.5, aggregationMethod: "median" }],
    "largest-contentful-paint": ["warn", { maxNumericValue: 7000, aggregationMethod: "median" }],
    "total-blocking-time": ["warn", { maxNumericValue: 1200, aggregationMethod: "median" }],
  };
  // MEH-4088: the pages with their own byte line, then everything else. The
  // patterns do not overlap, so each page is asserted by exactly one entry.
  const budgeted = Object.entries(PAGE_BYTE_BUDGETS).map(([path, budget]) => ({
    matchingUrlPattern: pagePattern(path),
    assertions: withByteBudget(assertions, budget),
  }));
  const notBudgeted = `^(?!${Object.keys(PAGE_BYTE_BUDGETS).map((path) => pagePattern(path).slice(1)).join("|")})`;
  if (!eventsNoindexExpected) {
    return { assertMatrix: [...budgeted, { matchingUrlPattern: `${notBudgeted}.*$`, assertions }] };
  }
  const { "categories:seo": _seo, ...rest } = assertions;
  const perAudit = Object.fromEntries(
    // Off production robots-txt is skipped at collect (above); asserting it would fail on "did not run".
    SEO_AUDITS_EXCEPT_CRAWLABLE.filter((id) => isProduction || id !== "robots-txt").map((id) => [id, ["error", { minScore: 1, aggregationMethod: "median" }]]),
  );
  return {
    assertMatrix: [
      ...budgeted,
      { matchingUrlPattern: `${notBudgeted}(?!.*/events/?$).*$`, assertions },
      {
        matchingUrlPattern: "/events/?$",
        assertions: {
          ...rest,
          ...perAudit,
          // Streamed into <body> (header note above): Google reads it, Lighthouse does not.
          "meta-description": ["warn", { minScore: 1, aggregationMethod: "median" }],
        },
      },
    ],
  };
}

const eventsListed = eventsInSitemap(base);
const eventsNoindexExpected = eventsListed === false;
console.log(
  `lighthouserc: /events in sitemap = ${eventsListed === null ? "unknown" : eventsListed} → ` +
    (eventsNoindexExpected ? "noindex expected, SEO audits one by one minus is-crawlable" : "full SEO line"),
);

module.exports = {
  buildAssert,
  PAGE_BYTE_BUDGETS,
  ci: {
    collect: {
      url: PAGES.map((p) => base + p),
      numberOfRuns: 3,
      ...(process.env.LHCI_CHROME_PATH ? { chromePath: process.env.LHCI_CHROME_PATH } : {}),
      settings: {
        chromeFlags: "--headless=new --no-sandbox",
        ...(isProduction ? {} : { skipAudits: ["robots-txt", "is-crawlable"] }),
      },
    },
    assert: buildAssert(eventsNoindexExpected),
    upload: { target: "filesystem", outputDir: "./lhci-report" },
  },
};
