/**
 * Module:   _load-guard
 * Purpose:  Fail any e2e/flows/** test whose page, while the test ran, threw an
 *           uncaught error, logged an application console.error, hit a React
 *           hydration mismatch, or shifted its layout by more than CLS 0.1.
 * Touches:  page.exposeBinding + page.addInitScript (a PerformanceObserver for
 *           `layout-shift`) and page.on("console" | "pageerror"). No app code.
 * Wired:    _cloudinary-stub.ts installs it on the shared `page` fixture, so
 *           every spec that imports `test` from there gets it.
 * Opt out:  `test.use({ loadGuard: "off" })` in a spec that provokes errors on
 *           purpose; `"errors"` keeps the error checks and drops CLS, for a spec
 *           that moves the layout itself (resizes text, synthetic clicks). Both
 *           with a comment saying why. Never to get a spec green.
 * Known:    KNOWN_CLS lists pages that already shift, one card each. It only
 *           shrinks: a fix removes its row. A listed page still fails above its
 *           ceiling, and every page not listed fails at 0.1.
 * History:  MEH-3809 — the footer flash of MEH-3800 passed the whole suite,
 *           because no check looked at the page while it was loading.
 *
 * ── WHAT EACH CHECK CAN AND CANNOT SEE ─────────────────────────────────────
 * - CLS: Chromium only. WebKit has no `layout-shift` entries, so on WebKit this
 *   check does not run — and says so (the `observer` counter below), instead of
 *   reporting 0. On Chromium, a page that navigated but never reported the
 *   observer as installed fails the test: a dead probe must not read as green.
 * - CLS is the web-vitals definition: the largest session window (shifts < 1 s
 *   apart, window ≤ 5 s), shifts within 500 ms of input excluded by the browser
 *   (`hadRecentInput`). Playwright clicks are real input events, so a panel a
 *   test opens is not counted. Same 0.1 limit as scripts/checks/lighthouserc.cjs.
 * - Blind spot on the `mobile` project: Chromium's phone emulation (isMobile)
 *   marks every shift in roughly the first 0.5–0.7 s after a navigation as
 *   `hadRecentInput`, with no input sent (measured 25/11: a block at 300 or
 *   500 ms → flagged, at 700 ms or later → counted; desktop counts all three).
 *   So a shift that early is seen on desktop only. The self-test's late block
 *   lands at 1 s for that reason.
 * - Hydration mismatches are never allowlisted (HYDRATION below).
 */
import type { Page, Request, TestInfo } from "@playwright/test";
import { recordResizeLoops, resizeLoopLines, type ResizeLoop } from "./_resize-loop";

export type LoadGuardMode = "on" | "errors" | "off";

export const CLS_LIMIT = 0.1;

/** React 18 production hydration errors (#418 text, #419 boundary, #421-#425
 *  mismatches) and their dev-build wording. Checked BEFORE the allowlist. */
const HYDRATION =
  /Minified React error #(418|419|421|422|423|425)\b|Hydration failed|did not match\. Server|Text content does not match server-rendered HTML|while hydrating/i;

/** `kind` defaults to "console". `browser` limits an entry to one engine. */
type Allow = { pattern: RegExp; reason: string; card: string; kind?: "console" | "pageerror"; browser?: string };

/** Console errors that are not application errors. Each entry: why, and the
 *  card that owns it. Widening one until it matches arbitrary text is caught
 *  by the self-test (00-load-guard-selftest.spec.ts, sentinel case). */
export const CONSOLE_ALLOW: readonly Allow[] = [
  {
    pattern: /^Failed to load resource: /,
    reason:
      "The browser's own network log for a non-2xx response. Many specs stub 4xx/5xx on purpose and assert the UI's handling; an error in our handling surfaces as pageerror or as our own console.error.",
    card: "MEH-3809",
  },
  {
    // WebKit: `Refused to execute <url> as script because …nosniff…`.
    // Chromium: `Refused to execute script from '<url>' because its MIME type …`.
    pattern: /^Refused to execute (?:script from ')?\S+\/_vercel\/(?:speed-insights|insights)\/script\.js(?:' because its MIME type| as script\b)/,
    reason:
      "CI runs E2E on a local `next start`, which has no Vercel edge, so /_vercel/speed-insights/script.js is a 404 that both engines refuse to run as script. On Vercel the script exists. Measured: PR #5280 first run — WebKit 49 of 84 guard failures, Chromium 1,395 of 1,632 tests (the same script, Chromium's wording).",
    card: "MEH-3809",
  },
  {
    pattern: /^\[GSI_LOGGER\]: The given origin is not allowed for the given client ID\.$/,
    reason:
      "CI builds with the real Google client id but serves the app from http://localhost:3000, which is not an authorised JavaScript origin of that client, so Google's own script logs this on every page with a sign-in button. On the real origins it does not appear. Measured: PR #5280 second run, 82 guard failures.",
    card: "MEH-3809",
  },
  {
    pattern: /^Access to XMLHttpRequest at 'https:\/\/(?:accounts\.google\.com\/gsi\/|ssl\.gstatic\.com\/_\/gsi\/)\S*' from origin 'http:\/\/localhost:\d+' has been blocked by CORS policy/,
    reason:
      "The same unauthorised localhost origin, seen from Google's sign-in script's own requests to its servers. Limited to Google's GSI paths and to a localhost origin, so a CORS block on our API or on a real origin still fails. Measured: PR #5280 second run, 5 guard failures.",
    card: "MEH-3809",
  },
  {
    pattern: /^Loading the image 'https:\/\/bread\.jpg\/' violates the following Content Security Policy directive/,
    reason:
      "A fixture, not a bug: admin-producers-queue.spec.ts gives a business the image URL https://bread.jpg on purpose to show the \"תמונה שבורה\" marker, and CSP refuses it. Only that one fake host is allowed; a CSP refusal of any other image still fails.",
    card: "MEH-3809",
  },
  {
    pattern: /^Refused to load https:\/\/bread\.jpg\/ because it does not appear in the img-src directive of the Content Security Policy\.$/,
    browser: "webkit",
    reason:
      "The same bread.jpg fixture as the entry above, in WebKit's wording of a CSP refusal. Only that fake host, and only on WebKit; a CSP refusal of any other image still fails. Measured: WebKit nightly 26/11, job 139631217906, admin-producers-queue.spec.ts:407.",
    card: "MEH-3909",
  },
  {
    pattern: /due to access control checks\.$/,
    kind: "pageerror",
    browser: "webkit",
    reason:
      "WebKit reports a fetch it cancelled because the page navigated away as 'Fetch API cannot load <url> due to access control checks'. It is the same text as a real CORS block, but Chromium runs every one of these tests and reports a real CORS block as 'blocked by CORS policy', which is not allowlisted. Measured: PR #5280 first WebKit run, same-origin /api/* reads cancelled by a click away.",
    card: "MEH-3809",
  },
];

/** `query`, when set, must also match the URL's query string ("?city=x"), so a
 *  row can cover one state of a page without loosening every load of it. */
type KnownCls = { path: RegExp; query?: RegExp; ceiling: number; reason: string; card: string };

/** Pages that already shift above CLS_LIMIT, measured on PR #5280's E2E runs
 *  and the first staging runs after it (Chromium, desktop + mobile). `path` is matched against the pathname with
 *  no locale prefix and no query (`query`, when set, is matched against the
 *  query string). `ceiling` is 1.5 × the largest value seen,
 *  so a page that gets worse still fails. Remove a row when its card is fixed;
 *  never add one to get a new shift green — a new shift gets a fix. */
export const KNOWN_CLS: readonly KnownCls[] = [
  {
    // MEH-3817: #5292 fixed the dashboard home; the edit groups are still open
    // on the card. The other rows (MEH-3818 admin #5302, MEH-3819 business
    // page #5294, MEH-3820 map #5301, MEH-3821 home with a city #5298) were
    // removed when their fixes merged.
    path: /^\/producer\/dashboard\/edit$/,
    ceiling: 1.5,
    reason: "Owner dashboard edit groups: late cards push the page down (largest 0.981, mobile, measured before #5292).",
    card: "MEH-3817",
  },
  {
    // MEH-3871: a late block above the delivery / reviews section. Only the
    // pages measured are listed; any other business page still fails at 0.1.
    path: /^\/ruach-hasadeh$/,
    ceiling: 0.86,
    reason: "Business page: a late block pushes the delivery or reviews section down (largest 0.571, mobile, PR #5280 2e5e78a).",
    card: "MEH-3871",
  },
  {
    // MEH-3871: same family, section#section-bio (staging f08f421, mobile).
    path: /^\/(beit-habad-sivan|sdot-zahav)$/,
    ceiling: 0.16,
    reason: "Business page: a late block pushes the bio section down (largest 0.101, mobile, staging f08f421).",
    card: "MEH-3871",
  },
  {
    // MEH-3871: the business page by id (the owner's preview link). Same late
    // block above the reviews section (staging 2b777a0, mobile, flaky).
    path: /^\/producer\/(?!dashboard$|new$)[^/]+$/,
    ceiling: 0.88,
    reason: "Business page by id (?preview=1): a late block pushes the reviews section down (largest 0.581, mobile, staging 2b777a0).",
    card: "MEH-3871",
  },
  {
    // MEH-3863: the register form moves during the load on CI (also behind the
    // MEH-3833 / MEH-3862 flakes). Staging 2b777a0, mobile, hard fail both tries.
    path: /^\/register$/,
    ceiling: 0.2,
    reason: "Register: the page grows at ~2 s and pushes the footer (largest 0.130, mobile, staging 2b777a0).",
    card: "MEH-3863",
  },
  {
    // MEH-3878: /recommend, the footer moves at load. Release PR run
    // 45826156160 (staging c8ea4a4), share.spec.ts:115, flaky.
    path: /^\/recommend$/,
    ceiling: 0.62,
    reason: "Recommend: the page grows at load and pushes the footer (largest 0.410, staging c8ea4a4).",
    card: "MEH-3878",
  },
];

/** "/en/producer/dashboard/edit?group=x" → "/producer/dashboard/edit". */
function barePath(url: string): string {
  return url.replace(/[?#].*$/, "").replace(/^\/en(?=\/|$)/, "") || "/";
}

/** "/?city=x#y" → "?city=x". */
function queryOf(url: string): string {
  return url.replace(/#.*$/, "").replace(/^[^?]*/, "");
}

type Shift = { doc: number; url: string; t: number; v: number; src: string };
type Ready = { doc: number; supported: boolean };

export type LoadGuardState = {
  errors: string[];
  /** MEH-3879: every request that ended in `requestfailed`, with the
   *  browser's reason and the HTTP status it got first (null = none).
   *  Chromium also fires `requestfailed` (net::ERR_ABORTED) for a script that
   *  got a 404, so the status is what tells a cancelled load from a missing
   *  file. Optional so a hand-built state in the self-test still type-checks. */
  failedRequests?: { path: string; errorText: string; status: number | null }[];
  /** The `requestfailed` handlers still awaiting their response; teardown
   *  waits for them so a late push cannot turn an excused error into a fail. */
  pending?: Promise<void>[];
  /** MEH-4502: every /api answer of 500 or more, and who made it. Locally the
   *  /api rewrite is proxied by `next start`, which answers its own bare 500
   *  when the backend connection fails; the backend's answers carry
   *  X-Request-ID (and x-railway-request-id through Railway's edge). Printed
   *  next to a failure, never a failure by itself. */
  apiErrors?: { method: string; path: string; status: number; madeBy: string }[];
  /** MEH-4821: which elements a «ResizeObserver loop» error left out. */
  resizeLoops?: ResizeLoop[];
  /** MEH-3879 follow-up: every chunk request the page made, and the status it
   *  got (null = none yet). Read only to word a ChunkLoadError that is not
   *  excused, so the red says what happened to that request (13/12: one on
   *  WebKit, PR 6450 run 49138360457, with no failed request on record). */
  chunkRequests?: { path: string; status: number | null }[];
  /** MEH-3879 follow-up: the indexes in `errors` of the errors the old page
   *  raised while the main frame was on its way to the next page (its
   *  navigation request had left and the new document had not committed).
   *  Indexes, not texts: the same text raised earlier while the page stayed
   *  is not excused. Measured 14/12 on WebKit 27.2: a chunk script the old
   *  page added just as a `goto` began is cancelled before its request is
   *  ever reported, and its ChunkLoadError lands in this window. */
  leavingErrors?: number[];
  shifts: Shift[];
  ready: Ready[];
};

/** Install the probes on a page. Call before the first navigation. */
export async function installLoadGuard(page: Page): Promise<LoadGuardState> {
  const state: LoadGuardState = { errors: [], shifts: [], ready: [], failedRequests: [], pending: [], apiErrors: [], chunkRequests: [], leavingErrors: [], resizeLoops: [] };
  // True from the main frame's navigation request until the new document
  // commits (or the navigation fails and the old page stays).
  let leaving = false;
  const mainNavigation = (r: Request) => r.isNavigationRequest() && r.frame() === page.mainFrame();
  page.on("request", (r) => {
    if (mainNavigation(r)) leaving = true;
  });
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) leaving = false;
  });
  // A navigation that commits nothing leaves the old page in place: a 204/205
  // answer or a download (reviewer finding: otherwise the flag stays up).
  page.on("response", (r) => {
    if ((r.status() === 204 || r.status() === 205) && mainNavigation(r.request())) leaving = false;
  });
  page.on("download", () => {
    leaving = false;
  });
  const recordError = (e: string) => {
    state.errors.push(e);
    if (leaving) state.leavingErrors?.push(state.errors.length - 1);
  };
  const chunkPath = (url: string): string | null => {
    try {
      const p = new URL(url).pathname;
      return p.startsWith("/_next/static/chunks/") ? p : null;
    } catch {
      return null;
    }
  };
  page.on("request", (r) => {
    const path = chunkPath(r.url());
    if (path) state.chunkRequests?.push({ path, status: null });
  });
  // Pushed to `pending` like requestfailed, so teardown waits for it.
  const recordFinished = async (r: Request) => {
    const path = chunkPath(r.url());
    if (!path) return;
    const status = (await r.response().catch(() => null))?.status() ?? null;
    const open = state.chunkRequests?.find((c) => c.path === path && c.status === null);
    if (open) open.status = status;
  };
  page.on("requestfinished", (r) => state.pending?.push(recordFinished(r)));
  page.on("response", (r) => {
    if (r.status() < 500) return;
    let path = r.url();
    try {
      const u = new URL(r.url());
      path = u.pathname + u.search;
    } catch {
      /* keep the raw url */
    }
    if (!path.startsWith("/api/")) return;
    state.apiErrors?.push({ method: r.request().method(), path, status: r.status(), madeBy: apiErrorSource(r.headers()) });
  });
  page.on("requestfailed", (r) => {
    if (mainNavigation(r)) leaving = false;
    state.pending?.push(recordFailed(r));
  });
  const recordFailed = async (r: Request) => {
    let path = r.url();
    try {
      path = new URL(r.url()).pathname;
    } catch {
      /* keep the raw url */
    }
    const errorText = r.failure()?.errorText ?? "";
    const status = (await r.response().catch(() => null))?.status() ?? null;
    state.failedRequests?.push({ path, errorText, status });
    // Chromium reports a chunk that got a 404 here and not as finished.
    const open = state.chunkRequests?.find((c) => c.path === path && c.status === null);
    if (open && status !== null) open.status = status;
  };
  page.on("pageerror", (e) => recordError(`pageerror: ${e?.message ?? String(e)}`));
  page.on("console", (m) => {
    if (m.type() === "error") recordError(`console.error: ${m.text()}`);
  });
  await recordResizeLoops(page, (loop) => state.resizeLoops?.push(loop));
  await page.exposeBinding("__loadGuardShift", (_src, s: Shift) => {
    state.shifts.push(s);
  });
  await page.exposeBinding("__loadGuardReady", (_src, r: Ready) => {
    state.ready.push(r);
  });
  await page.addInitScript(() => {
    const w = window as unknown as {
      __loadGuardShift?: (s: unknown) => void;
      __loadGuardReady?: (r: unknown) => void;
    };
    if (window.top !== window) return; // main frame only
    const doc = performance.timeOrigin;
    const nodeName = (n: Node | null | undefined): string => {
      if (!n || n.nodeType !== 1) return "";
      const el = n as Element;
      const testid = el.getAttribute("data-testid");
      const cls = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 3).join(".");
      return `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${testid ? `[data-testid=${testid}]` : ""}${cls ? "." + cls : ""}`;
    };
    let supported = false;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as Array<{
          hadRecentInput: boolean;
          startTime: number;
          value: number;
          sources?: Array<{ node?: Node | null; previousRect?: DOMRectReadOnly; currentRect?: DOMRectReadOnly }>;
        }>) {
          if (e.hadRecentInput) continue;
          // MEH-3893: name WHERE each moved element went, not just which one.
          // "div.vv-pin moved" alone cannot tell a late block above it from the
          // element itself resizing; its old and new box can. Up to 3 sources,
          // the first named one stays first, then the viewport and scroll.
          const rect = (r?: DOMRectReadOnly) =>
            r ? `y${Math.round(r.y)} h${Math.round(r.height)} w${Math.round(r.width)}` : "?";
          const named = (e.sources || [])
            .map((s) => ({ name: nodeName(s.node), from: rect(s.previousRect), to: rect(s.currentRect) }))
            .filter((s) => s.name)
            .slice(0, 3);
          const src = named.length
            ? named.map((s) => `${s.name} (${s.from} → ${s.to})`).join("; ") +
              ` · viewport ${window.innerWidth}x${window.innerHeight} scrollY ${Math.round(window.scrollY)}`
            : "";
          w.__loadGuardShift?.({ doc, url: location.pathname + location.search, t: e.startTime, v: e.value, src });
        }
      }).observe({ type: "layout-shift", buffered: true });
      supported = true;
    } catch {
      supported = false;
    }
    w.__loadGuardReady?.({ doc, supported });
  });
  return state;
}

/** MEH-4502: who answered an /api 5xx — the backend (its request-id headers)
 *  or the local `next start` proxy, whose own error page carries neither. */
export function apiErrorSource(headers: Record<string, string>): string {
  const railway = headers["x-railway-request-id"];
  const app = headers["x-request-id"];
  if (railway || app) return `the backend (${railway ? `x-railway-request-id ${railway}` : `x-request-id ${app}`})`;
  return "no backend header came back: under next start, the local Next proxy (see \"Failed to proxy\" in its log)";
}

/** web-vitals CLS: the largest session window of one document's shifts. */
function maxSessionCls(shifts: readonly Shift[]): { value: number; worst: Shift[] } {
  const sorted = [...shifts].sort((a, b) => a.t - b.t);
  let best = { value: 0, worst: [] as Shift[] };
  let cur: Shift[] = [];
  let sum = 0;
  for (const s of sorted) {
    const first = cur[0];
    const prev = cur[cur.length - 1];
    if (first && (s.t - prev.t > 1000 || s.t - first.t > 5000)) {
      cur = [];
      sum = 0;
    }
    cur.push(s);
    sum += s.v;
    if (sum > best.value) best = { value: sum, worst: [...cur] };
  }
  return best;
}

/** MEH-3879: a ChunkLoadError (Turbopack's wording, the one this build
 *  emits) for a chunk whose request the browser cancelled. WebKit cancels the
 *  in-flight chunk scripts of a page the test navigates away from (a `goto`
 *  right after an assertion, a tap on a link), fires the script's error event,
 *  and the old page logs ChunkLoadError on its way out. Excused only when the
 *  chunk's request failed with no response or mid-way through a 2xx body. A
 *  chunk that is really missing (stale build, wrong path) got a 404 first, and
 *  one that never failed a request at all is not excused either. Deliberately
 *  not gated on the engine or on the reason text: a chunk request that never
 *  got an answer from the local server is not an application error on either
 *  engine, and WebKit's cancel wording is not measured. */
const CHUNK_LOAD_ERROR = /^ChunkLoadError: Failed to load chunk (\/\S+) from module \d+$/;

/** What the guard saw of a chunk's requests, for the message of a
 *  ChunkLoadError that is not excused. */
function chunkHistory(index: number, text: string, state: LoadGuardState): string {
  const m = CHUNK_LOAD_ERROR.exec(text);
  if (!m) return "";
  const when = (state.leavingErrors ?? []).includes(index) ? "raised while leaving the page" : "raised while the page stayed";
  const asked = (state.chunkRequests ?? []).filter((c) => c.path === m[1]);
  const failed = (state.failedRequests ?? []).filter((f) => f.path === m[1]);
  const parts = [
    asked.length === 0
      ? "the page made no request for it that Playwright saw"
      : `requested ${asked.length}×, answered ${asked.map((c) => c.status ?? "no response recorded").join(", ")}`,
    ...failed.map((f) => `failed: ${f.errorText || "(no reason)"}, status ${f.status ?? "none"}`),
  ];
  return ` (that chunk: ${parts.join("; ")}; ${when})`;
}

function isCancelledChunk(text: string, state: LoadGuardState): boolean {
  const m = CHUNK_LOAD_ERROR.exec(text);
  if (!m) return false;
  return (state.failedRequests ?? []).some((f) => f.path === m[1] && (f.status === null || (f.status >= 200 && f.status < 300)));
}

/** MEH-3879 follow-up (14/12): a ChunkLoadError the old page raised while the
 *  test was already taking it to the next page, for a chunk that no request
 *  showed missing (never requested, still open, or answered 2xx). WebKit cancels the script before its request is reported, so
 *  `isCancelledChunk` has no failed request to go on. Reproduced 14/12 on
 *  WebKit 27.2 (playwright 1.65.1): a script added 5-200 ms before a `goto`
 *  fired its error with no `request` event in 15 of 45 runs, every time after
 *  the navigation request and before `framenavigated`. Real case: CI runs
 *  49203219464 and 49203227333 (producer-detail.spec.ts:471, chunk
 *  3gcttu1y6z72_.js, "no request that Playwright saw"). The requests are
 *  recorded per tab, not per document, so the next page asking for the same
 *  chunk with a 200 is on record too: CI run 49240323461 (:557, the same
 *  chunk, "requested 1×, answered 200") went red on the first version of this
 *  rule, which excused only a chunk never requested. A chunk that is really
 *  missing got a 404 (or a 5xx from a broken server), so it is never excused.
 *  A 304 is the same file answered from the revalidated cache (Chromium records
 *  the next page's request that way), so it counts as a 2xx. Excusing these is
 *  safe: a chunk that is really broken fails again for the next page, after it
 *  commits and outside the leaving window, where this rule does not apply. */
function isChunkLeftBehind(index: number, text: string, state: LoadGuardState): boolean {
  const m = CHUNK_LOAD_ERROR.exec(text);
  if (!m || !(state.leavingErrors ?? []).includes(index)) return false;
  const path = m[1].replace(/[?#].*$/, ""); // the recorder keeps pathnames only
  return (state.chunkRequests ?? []).every((c) => c.path !== path || c.status === null || (c.status >= 200 && c.status < 300) || c.status === 304);
}

/** Every reason this test's pages fail the guard. Empty = clean. */
export function loadGuardFailures(
  state: LoadGuardState,
  opts: { browserName: string; navigated: boolean; allow?: readonly Allow[]; known?: readonly KnownCls[]; cls?: boolean },
): string[] {
  const allow = opts.allow ?? CONSOLE_ALLOW;
  const known = opts.known ?? KNOWN_CLS;
  const out: string[] = [];

  for (const [index, e] of state.errors.entries()) {
    const text = e.replace(/^(pageerror|console\.error): /, "");
    if (HYDRATION.test(text)) {
      out.push(`hydration mismatch — ${e}`);
      continue;
    }
    if (isCancelledChunk(text, state) || isChunkLeftBehind(index, text, state)) continue;
    const kind = e.startsWith("pageerror: ") ? "pageerror" : "console";
    if (allow.some((a) => (a.kind ?? "console") === kind && (!a.browser || a.browser === opts.browserName) && a.pattern.test(text))) continue;
    out.push(e + chunkHistory(index, text, state));
  }

  if (opts.cls !== false && opts.browserName === "chromium" && opts.navigated) {
    if (!state.ready.some((r) => r.supported)) {
      out.push(
        "load guard: the layout-shift observer never reported as installed on Chromium — the CLS check did not run, so it cannot be read as green",
      );
    }
    const byDoc = new Map<number, Shift[]>();
    for (const s of state.shifts) byDoc.set(s.doc, [...(byDoc.get(s.doc) ?? []), s]);
    for (const list of byDoc.values()) {
      const { value, worst } = maxSessionCls(list);
      if (value > CLS_LIMIT) {
        const top = [...worst].sort((a, b) => b.v - a.v)[0];
        const k = known.find((x) => x.path.test(barePath(top.url)) && (!x.query || x.query.test(queryOf(top.url))));
        if (k && value <= k.ceiling) continue;
        if (k) {
          out.push(
            `layout shift got worse: CLS ${value.toFixed(3)} > the ${k.ceiling} ceiling of known page ${top.url} (${k.card}) — element ${top.src || "(unknown)"}`,
          );
          continue;
        }
        out.push(
          `layout shift: CLS ${value.toFixed(3)} > ${CLS_LIMIT} on ${top.url} — largest shift ${top.v.toFixed(3)} at ${Math.round(top.t)} ms, element ${top.src || "(unknown)"}`,
        );
      }
    }
  }
  return out;
}

/** Fixture teardown: fail a passing test whose pages broke the guard. */
export async function enforceLoadGuard(
  page: Page,
  state: LoadGuardState,
  testInfo: TestInfo,
  opts: { browserName: string; mode: LoadGuardMode },
): Promise<void> {
  const { browserName } = opts;
  await Promise.all(state.pending ?? []);
  const navigated = state.ready.length > 0 || !/^about:blank$/.test(page.url());
  const failures = loadGuardFailures(state, { browserName, navigated, cls: opts.mode === "on" });
  if (failures.length === 0) return;
  await testInfo.attach("load-guard.json", {
    body: JSON.stringify(
      { failures, errors: state.errors, failedRequests: state.failedRequests, chunkRequests: state.chunkRequests, apiErrors: state.apiErrors, resizeLoops: state.resizeLoops, shifts: state.shifts },
      null,
      2,
    ),
    contentType: "application/json",
  });
  // A test that already failed keeps its own error as the headline. The
  // problems still go to the job log: the attachment cannot be read from a
  // sandbox (artifact downloads are blocked), and a hydration error is often
  // the cause of the headline (MEH-4710: spec 17's lost search).
  if (testInfo.status !== "passed") {
    console.log(`Load guard (MEH-3809), test already failed — ${failures.length} problem(s):\n- ${failures.join("\n- ")}${resizeLoopLines(state.resizeLoops)}`);
    return;
  }
  throw new Error(
    `Load guard (MEH-3809) — ${failures.length} problem(s) while this test's pages loaded:\n- ` +
      failures.join("\n- ") +
      (state.apiErrors ?? []).map((a) => `\n  · ${a.method} ${a.path} → ${a.status}, answered by ${a.madeBy}`).join("") +
      resizeLoopLines(state.resizeLoops) +
      "\nA real bug gets a card and a fix. Noise that is not an app error goes into CONSOLE_ALLOW in e2e/flows/_load-guard.ts with a reason and a card. KNOWN_CLS only shrinks.",
  );
}
