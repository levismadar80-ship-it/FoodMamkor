import { defineConfig, devices } from "@playwright/test";
import { defineGoldenProject, GOLDEN_DIR, GOLDEN_PROJECT } from "./e2e/golden-selection";
import { webkitTlsEnabled, WEBKIT_TLS_URL } from "./e2e/webkit-tls";

// MEH-3153: the WebKit run talks to the app over HTTPS (see e2e/webkit-tls.ts).
const WEBKIT_TLS = webkitTlsEnabled();
const webkitBase = WEBKIT_TLS ? { baseURL: WEBKIT_TLS_URL } : {};

// MEH-4854: on a machine that draws in software, a page can stop for good while
// it waits for its own frame: a click hangs 20 s and even `Debugger.pause` gets
// no answer (CI, Chromium 160.0.8195.19, 1 of 540 editor tests on 28/12). Same
// symptoms: github.com/microsoft/playwright/issues/44939. Likely cause, from the
// analysis in github.com/zoonk/zoonk/issues/3991 (Chromium bug 590693531): a
// background tile job ends without waking the thread that shows the frame. The
// switch holds back ALL of Chromium's best-effort work, those jobs included.
// Remove it, here and wherever else it is set (grep the switch), once that bug
// is fixed. Per project and not in the shared `use`: WebKit does not know it.
const chromiumLaunch = { launchOptions: { args: ["--disable-best-effort-tasks"] } };

// MEH-1044 — CI runs E2E against a local `next start`. PLAYWRIGHT_BASE_URL is
// the explicit override; TEST_URL is kept for manual runs against
// staging/preview URLs (testing.md TLS note).
const BASE_URL =
  process.env.PLAYWRIGHT_BASE_URL || process.env.TEST_URL || "http://localhost:3000";

// MEH-1727 — the two `x-vercel-*` headers below are sent by Playwright on
// EVERY request, including cross-origin ones. A cross-origin @font-face fetch
// is always CORS-mode, so it preflights, and fonts.gstatic.com does not list
// `x-vercel-skip-toolbar` in Access-Control-Allow-Headers — the preflight is
// rejected and ALL 11 .woff2 files fail. The page then renders in system
// fallback fonts, which is what the VRT baselines were measuring.
//
// Both headers only ever meant anything against a Vercel-hosted target. Since
// MEH-1044 the CI target is http://localhost:3000 (vrt-update.yml:119 sets it
// explicitly), where there is no Deployment Protection to bypass and no Vercel
// toolbar to suppress — so on a local target they are pure cost. Gate them on
// the target instead of deleting them, so a manual run against a preview URL
// still gets MEH-264's bypass and MEH-306 sub-B's toolbar suppression.
function remoteHeaders(): Record<string, string> {
  if (isLocalTarget) return {};
  return { "x-vercel-skip-toolbar": "1" };
}
// MEH-4467: the backend leaves "HeadlessChrome" out of the page views owners see
// and out of the admin list of searches that found nothing
// (backend services/analytics.py `_BOT_UA_NEEDLES`). The device profiles below
// report an ordinary Chrome, so against a real site they were counted as people.
function withTestMark(device: (typeof devices)[string]) {
  if (isLocalTarget) return device;
  return { ...device, userAgent: `${device.userAgent} HeadlessChrome` };
}
const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(BASE_URL);

// MEH-2897 — the golden-path project (anchor plan §C.2) walks seeded personas
// on STAGING. It must never run in the default suite, so:
//   1. every other project ignores e2e/golden/ (GOLDEN_DIR below), and
//   2. the project itself is defined only when `--project=golden` is on the
//      command line (or in Playwright's own child processes, which re-load
//      this file to find their project). A bare `npx playwright test` — what
//      CI runs — therefore has no golden project to run. See
//      e2e/golden-selection.ts for why argv and not an env var.
const goldenProject = defineGoldenProject(process.argv, typeof process.send === "function")
  ? [
      {
        name: GOLDEN_PROJECT,
        testMatch: /[\\/]e2e[\\/]golden[\\/].+\.spec\.ts$/,
        // One persona at a time, in file order (01-g1 … 07-a1, then 08 sweep and privacy): logins stay
        // serial against the 5/minute per-IP limit, and a later file may read
        // what an earlier persona's walk proved exists.
        fullyParallel: false,
        workers: 1,
        // A retry would replay writes (a product, a bag, a group buy) whose
        // cleanup already ran; every spec cleans up in a finally instead.
        retries: 0,
        timeout: 120_000,
        use: { ...withTestMark(devices["Desktop Chrome"]), ...chromiumLaunch, viewport: { width: 1440, height: 900 } },
      },
    ]
  : [];

export default defineConfig({
  testDir: "./e2e",
  // MEH-1241 / MEH-1528: provision authenticated storageState for the seeded QA
  // accounts (demo-owner=producer / demo-consumer / demo-admin), one file per
  // role. No-ops on a local baseURL WHEN no DEMO_*_PASSWORD is set; with the
  // passwords set (seeded local stack) it provisions locally too. Specs opt in
  // via test.use({ storageState: "e2e/.auth/<role>.json" }).
  globalSetup: "./e2e/global-setup.ts",
  // MEH-3153: HTTPS proxy in front of `next start`, WebKit run only. Without
  // it WebKit drops every Secure cookie on http://localhost (e2e/webkit-tls.ts).
  ...(WEBKIT_TLS
    ? {
        webServer: {
          command: "node e2e/tls-proxy.mjs",
          url: WEBKIT_TLS_URL,
          ignoreHTTPSErrors: true,
          reuseExistingServer: false,
          timeout: 30_000,
        },
      }
    : {}),
  // MEH-991 Chunk 3: e2e/visual holds the VRT parity specs; baselines are
  // runner-generated via .github/workflows/vrt-update.yml (workflow_dispatch).
  testMatch: ["e2e/flows/**/*.spec.ts", "e2e/visual/**/*.spec.ts"],
  fullyParallel: true,
  // Playwright best practices (MEH-4707): a stray test.only must fail CI, not
  // quietly run one test and skip the rest of the suite.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
 reporter: process.env.CI
    ? [
        // MEH-3607: first, so a trace is clean before html/blob copy it.
        ["./e2e/_redact-reporter.ts"],
        ["html", { open: "never" }],
        ["list"],
        // MEH-1604: ה-JSON reporter הוא מקור האמת ל"כמה טסטים באמת רצו".
        // ה-summary נקרא ע"י שלב "E2E coverage floor" ב-e2e.yml.
        ["json", { outputFile: "playwright-report/results.json" }],
        // MEH-1904 — annotations דרך Checks API. ה-list reporter כבר מדפיס
        // בלוק כשלונות מלא עם שמות, אבל הוא נקבר: שלב ה-diagnostics שאחריו
        // שופך את /tmp/next-start.log (מאות שורות 401 של Cloudinary) לאותו
        // job log, ולכן כל קריאה מסוג tail מפספסת אותו לגמרי. ה-github
        // reporter מוציא את אותם שמות ל-annotations, שהם ערוץ ממוען — נקרא
        // ב-Checks API לפי מיקום ולא לפי מיקום בלוג, ולכן חסין לשפיכה הזאת.
        //
        // מוחרג מ-job ה-WebKit (PW_WEBKIT=1): הוא shadow ולא חוסם
        // (MEH-1788 step A), ו-annotations בדרגת `error` ממנו ייקראו כחוסמות.
        // ההחרגה שומרת על ההבחנה בין השניים בלי לגעת ב-e2e.yml.
        //
        // בטוח מ-annotation multiplication מסוג matrix: גם עם שני ה-shards
        // (MEH-2895) כל טסט רץ ב-shard אחד בלבד, ולכן כל כשל מופיע פעם אחת.
        //
        // ⚠️ ה-annotations הן מסלול מהיר, ולא הרשימה המלאה. GitHub מגביל
        // ל-**10 annotations מסוג error per step** (50 per job), ו-`retries: 1`
        // מייצר annotation לכל ניסיון — נמדד: 3 טסטים כושלים ⇒ 6 `::error`.
        // לכן ריצה עם 9 כשלים (המצב ב-08/08) פולטת ~18 ונחתכת ב-10. אסור
        // לקרוא את רשימת ה-annotations כרשימת הכשלונות המלאה: מקור האמת
        // המלא נשאר בלוק ה-`N failed` של ה-list reporter בלוג, ו-
        // `playwright-report/results.json` הוא המקור המכונתי.
        ...(process.env.PW_WEBKIT === "1"
          ? []
          : [["github"] as ["github"]]),
        // MEH-2895: ריצה עם `--shard` (ה-shards של e2e.yml) כותבת גם
        // blob-report/, וה-job ‏e2e-report ממזג את שניהם לדוח אחד. המתג הוא
        // הארגומנט עצמו ולא משתנה סביבה, כדי לא להוסיף משתנה חדש (כלל
        // רגרסיה 8, Env drift). בלי `--shard` הרשימה זהה לקודמת.
        ...(process.argv.some((a) => a === "--shard" || a.startsWith("--shard="))
          ? [["blob", { outputDir: "blob-report" }] as ["blob", { outputDir: string }]]
          : []),
      ]
    : [["list"]],
  // MEH-728: timing budgets raised for Vercel preview cold-start. The two
  // documented flakes (PR #885 waitForURL, #886 toBeVisible) hit the 10s
  // ceiling on attempt 1, then passed on retry in ~4-5s once the preview was
  // warm. A 20s expect floor + 45s per-test headroom (paired with the e2e.yml
  // warm-up ping) keeps cold-start latency from tripping --fail-on-flaky-tests
  // (MEH-484). The flake gate itself is unchanged.
  timeout: 45_000,
  expect: {
    timeout: 20_000,
    // MEH-991 Chunk 3 — VRT comparison budget. 2% pixel tolerance absorbs
    // sub-pixel AA jitter between runs on the same runner image; animations
    // disabled + caret hidden so screenshots are frame-stable.
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
      animations: "disabled",
      caret: "hide",
    },
  },
  use: {
    baseURL: BASE_URL,
    locale: "he-IL",
    timezoneId: "Asia/Jerusalem",
    actionTimeout: 20_000, // MEH-728: 10s→20s for preview cold-start headroom
    navigationTimeout: 30_000,
    reducedMotion: "reduce",
    ignoreHTTPSErrors: true,
    // MEH-4793: every visitor now gets public/sw.js, and page.route does not see
    // a request a service worker makes. 87-offline-page.spec.ts turns it on.
    serviceWorkers: "block",
    // MEH-484 — flake visibility: keep trace + video small by default,
    // capture rich evidence only when a test fails or retries.
    screenshot: "only-on-failure",
    // MEH-4450: the trace is taken on the FIRST attempt and kept only when it
    // fails. «on-first-retry» traced the retry, which is the run that passes,
    // so every flaky test reached a thread with no trace of the failure, and
    // the MEH-4365 root fix had nothing to read. Screenshots off: the DOM
    // snapshots carry the evidence and are cheaper (measured ~10% on a spec,
    // vs ~14% with screenshots). Held by __tests__/PlaywrightTraceGuard.test.js.
    trace: { mode: "retain-on-first-failure", screenshots: false, snapshots: true },
    video: "retain-on-failure",
    // MEH-3629: past Vercel Deployment Protection with the host-only bypass
    // cookie global-setup.ts writes here (empty on a local target). The secret
    // used to sit in extraHTTPHeaders, which reaches every host a page loads.
    storageState: "e2e/.auth/bypass.json",
    // MEH-306 sub-B — `x-vercel-skip-toolbar=1` removes the
    // <vercel-live-feedback> widget from preview pages so its overlay
    // doesn't intercept pointer events during tests (per
    // https://vercel.com/docs/vercel-toolbar/managing-toolbar).
    // MEH-1727: gated on the target — see isLocalTarget above. Empty object on
    // localhost so cross-origin font preflights carry no unlisted header.
    // guard-ok: only x-vercel-skip-toolbar, never the bypass secret (MEH-3607)
    extraHTTPHeaders: remoteHeaders(),
  },
  projects: [
    {
      name: "desktop",
      testIgnore: GOLDEN_DIR, // MEH-2897: golden specs run only in `golden`
      use: { ...withTestMark(devices["Desktop Chrome"]), ...chromiumLaunch, viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      testIgnore: GOLDEN_DIR, // MEH-2897: golden specs run only in `golden`
      use: {
        ...withTestMark(devices["Pixel 5"]),
        ...chromiumLaunch,
        // MEH-1788: this project is Chromium by design and stays that way.
        // Precise status of webkit, which this comment has now twice got wrong:
        //   sandbox — AVAILABLE, behind PW_WEBKIT=1 (see the projects below,
        //             and docs/qa/webkit-local.md for the install procedure)
        //   CI      — RUNS, as a NON-VOTING shadow job. Step B landed on
        //             2026-08-03 in 323a1258: `e2e-webkit` (e2e.yml:432)
        //             installs webkit and runs it under the same flag. It is
        //             `continue-on-error: true` (:438) and absent from
        //             `e2e-gate`'s `needs:` (:566), so it can neither red a
        //             run nor block a merge. This comment said "NOT wired
        //             yet" for three weeks after that; MEH-2187 corrected it.
        // So a run that did not set the flag still yields a Chromium claim,
        // and a green shadow run carries no vote. Playwright webkit is also
        // not iOS Safari — Sapir's real-device pass stays required
        // (.claude/rules/workflow.md rule 23, carve-out (e)).
        browserName: "chromium",
      },
    },
    // MEH-1788 step A — real Safari engine coverage, opt-in.
    //
    // Gated on PW_WEBKIT so the default project list is byte-identical to
    // before this change: without the flag the spread contributes nothing, so
    // CI (which does not set it) cannot be affected by this commit. That is
    // asserted, not assumed — see the two runs quoted in the PR body.
    //
    // Deliberately NOT applied to e2e/visual/**: VRT baselines are per-project,
    // so a new project would demand a whole fresh baseline set. Out of scope.
    ...(process.env.PW_WEBKIT === "1"
      ? [
          {
            // Real iPhone 13 metrics — the device class the Israeli consumer
            // audience actually carries.
            name: "webkit-iphone13",
            // VRT baselines are stored PER PROJECT, and no webkit baseline set
            // exists. Without this the project would run visual/parity.spec.ts
            // and mint a fresh baseline for every shot — a bot-authored
            // baseline freezes whatever state the code is in, bug included
            // (MEH-1552 / MEH-1765). Measured: without testIgnore the flag
            // took the suite 224 -> 448 tests, i.e. it had silently inherited
            // the whole VRT set.
            testIgnore: [/visual\//, GOLDEN_DIR],
            use: {
              browserName: "webkit" as const,
              ...webkitBase,
              viewport: { width: 390, height: 664 },
              deviceScaleFactor: 3,
              isMobile: true,
              hasTouch: true,
            },
          },
          {
            // Same viewport as the Chromium `mobile` project, different engine.
            // This is the controlled comparison: when a spec passes on `mobile`
            // and fails here, the viewport is held constant so the engine is
            // the only variable left.
            name: "webkit-pixel5-viewport",
            // VRT baselines are stored PER PROJECT, and no webkit baseline set
            // exists. Without this the project would run visual/parity.spec.ts
            // and mint a fresh baseline for every shot — a bot-authored
            // baseline freezes whatever state the code is in, bug included
            // (MEH-1552 / MEH-1765). Measured: without testIgnore the flag
            // took the suite 224 -> 448 tests, i.e. it had silently inherited
            // the whole VRT set.
            testIgnore: [/visual\//, GOLDEN_DIR],
            use: {
              browserName: "webkit" as const,
              ...webkitBase,
              viewport: { width: 393, height: 727 },
              deviceScaleFactor: 2.75,
              isMobile: true,
              hasTouch: true,
            },
          },
        ]
      : []),
    ...goldenProject,
  ],
});
