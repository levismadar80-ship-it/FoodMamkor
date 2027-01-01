#!/usr/bin/env node
//
// Module:   pr-screenshots.mjs
// Purpose:  Rule 23/38 screenshots without a person (Topaz 18/12/2026: PRs sat
//           waiting for someone to capture and attach them). Run by
//           .github/workflows/pr-screenshots.yml on a PR, against the PR's
//           production build served on localhost (staging backend). Captures the most-affected pages at the rule
//           38 sizes — phone 390×844 WebKit + desktop 1280 Chromium — as
//           compressed JPEGs, for the workflow to upload and link on the PR.
// Input:    env CHANGED_FILES (one path per line), PR_BODY (optional line
//           `Screenshot pages: /a, /b` overrides the derived pages), BASE_URL
//           (default http://localhost:3000), OUT_DIR (default pr-screenshots),
//           PR_SCREENSHOTS_DRY_RUN=1 (print the pages and stop), FRONTEND_DIR
//           (the checkout whose node_modules hold Playwright).
// Output:   OUT_DIR/*.jpg, pages.txt, unresolved.txt (dynamic pages that need a
//           real URL) and manifest.json: one entry per shot with the route,
//           the HTTP status, the route the page ended on, the browser that
//           really ran, the viewport and the file. The workflow turns them
//           into the `PR screenshots` status (scripts/ci/pr-screenshots-verdict.py).
//           Exit 0 with no files when the diff has no UI file (same test as
//           pr-evidence-guard.sh is_ui_file) and no `Screenshot pages:` line.
//           DEMO_ADMIN_PASSWORD / DEMO_OWNER_PASSWORD / DEMO_CONSUMER_PASSWORD
//           (optional): a page behind login (/admin, /producer/dashboard, a
//           buyer's own pages) is shot signed in as that staging demo account
//           (MEH-3816, 21/12: #7046's admin and dashboard shots all ended on
//           /login). Without the variable the page opens signed out and the
//           verdict names the /login it ended on.
//           The cookie banner is closed on every shot, except on a PR that
//           changes the banner or its consent code.
// Does NOT: compare against a baseline (the VRT specs do that), or open
//           anything but BASE_URL.
//
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT_DIR || "pr-screenshots");
// MEH-4854: Chromium can freeze a page for good without it; see chromiumLaunch in frontend/playwright.config.ts.
const CHROMIUM_LAUNCH = { args: ["--disable-best-effort-tasks"] };
const MAX_PAGES = 6;
const SAFE_PATH = /^\/[A-Za-z0-9/_.\-]*$/;

const files = (process.env.CHANGED_FILES || "").split("\n").map((f) => f.trim()).filter(Boolean);

// Same as pr-evidence-guard.sh is_ui_file.
const isUi = (f) =>
  /^frontend\/(app|components)\//.test(f) && !/__tests__|\.test\.|\.spec\.|\.md$/.test(f);

// frontend/app/[locale]/(group)/producers/page.js → { route: "/producers" }
// frontend/app/[locale]/producer/[slug]/page.js → { dynamic: "/producer/[slug]" }:
// a dynamic page has no URL without a real identifier, so it is never
// replaced by its parent (review on #6820, 19/12); the PR names one with a
// `Screenshot pages:` line, and until then the verdict fails.
function routeOf(file) {
  if (!file.startsWith("frontend/app/")) return { route: "/" };
  const segs = file.slice("frontend/app/".length).split("/").slice(0, -1);
  const out = [];
  for (const s of segs) {
    if (s === "[locale]" || /^\(.*\)$/.test(s)) continue;
    if (s === "api") return null;
    if (/^[@_]/.test(s)) break;
    if (s.startsWith("[")) return { dynamic: "/" + [...out, s].join("/") };
    out.push(s);
  }
  return { route: "/" + out.join("/") };
}

const ui = files.filter(isUi);
let pages = [];
const override = (process.env.PR_BODY || "").match(/^[\s>*-]*Screenshot pages:\s*(.+)$/im);
if (override) pages = override[1].split(/[\s,]+/).filter((p) => SAFE_PATH.test(p) && !p.includes("//"));
// An explicit `Screenshot pages:` line asks for a capture even on a diff with
// no UI file (that is how the capture is exercised on a non-UI PR).
if (ui.length === 0 && pages.length === 0) {
  console.log("pr-screenshots: no UI file in the diff — nothing to capture");
  process.exit(0);
}
let unresolved = [];
if (pages.length === 0) {
  const mapped = ui.map(routeOf).filter((m) => m !== null);
  pages = mapped.filter((m) => m.route).map((m) => m.route);
  unresolved = [...new Set(mapped.filter((m) => m.dynamic).map((m) => m.dynamic))];
  if (pages.length === 0 && unresolved.length === 0) pages = ["/"];
}
pages = [...new Set(pages)].slice(0, MAX_PAGES);

// MEH-3816 follow-up: a changed state that no URL opens (a picked map card, an open
// sheet) is captured from a `Screenshot state:` line: a route, then steps, e.g.
// `Screenshot state: /map click [data-testid="map-marker"]`. Up to 3 lines; each
// is shot at both widths after its steps, unless it names its own (`at`). A step that fails is recorded with its
// error, and the visual reviewer reports the state as not captured. #6413's broken
// row lived in such a state; the CI shot of `/` could never have shown it.
//
// The steps, in the order written:
//   click <selector>
//   fill <selector> with "<text>"   type into a field (MEH-4467). The shot is of
//                                   the whole page, unless a later step aims it.
//   type "<text>" into <selector>   the same, and the shot stays one screen
//                                   (23/12: #7266's products row shows only for a
//                                   town no button offers).
//   drag <selector> by <x>,<y>      drag with the mouse, in pixels (MEH-2944)
//   show <selector>                 scroll it to the middle of the shot
//   answer <path> with <json>       GET <path> answers this when, and only when,
//                                   the staging server says 404: a route this
//                                   PR adds is not there before the merge. A
//                                   route that exists keeps its real answer.
//   pretend <path> with <json>      GET <path> answers this always. For a screen
//                                   behind a switch that is off on staging (#7281,
//                                   24/12: the billing choice), which nobody can
//                                   reach there. The reader is told the answer was
//                                   written in the PR, so it proves how the screen
//                                   looks and nothing about the server. The
//                                   buyer's order page too, though it reads by
//                                   POST (#7574, 25/12): the bare /order/<id> is
//                                   a 404 without her token. So can the price of a
//                                   cart (/api/product-orders/quote), and the form
//                                   behind a joining link, on /c/<any code>
//                                   (/api/producer-claim/preview, #8460). Not for
//                                   /auth/me: who is signed in is `as`, below.
//                                   Here and in `answer` the json may stand in a code
//                                   span: a sample order that is "pending" is then
//                                   code, not a claim about missing evidence
//                                   (pr-evidence-guard.sh skips code spans).
//   pretend <path> header X-<name> with <json>   GET <path> keeps the server's own
//                                   answer, and this header is added to it. For a
//                                   screen that waits for a header the staging
//                                   server does not send before the merge (#8195,
//                                   28/12: the numbers that bring a new filter into
//                                   the panel). X- headers only: never a cookie.
//   pretend POST <path> with <json>   a send to this path is answered this, inside the
//                                   browser: the server never gets it. For the screen
//                                   after a form was sent (#8582, 30/12: «the update is
//                                   published»), which a real send would show only by
//                                   writing to staging and alerting people. Every other
//                                   write of that state is stopped. A path the page
//                                   never sent to fails the state. Not for /auth/. The
//                                   reader is told the answer was written in the PR.
//   fail <path>                     the site gets no answer from this path, read or
//                                   send, as with no connection: what a page says
//                                   when it did not load, or when an order may not
//                                   have been sent (#7597, #7678, 25/12). The request
//                                   never leaves the browser. A path the page never
//                                   asked for fails the state. Not for /auth/.
//   fail <path> with <4xx|5xx> <json>   the server refuses this path with this
//                                   answer, a send too: the sentence a form shows
//                                   when the server will not take a value, which no
//                                   typing reaches (#8416, 29/12: a wrong Instagram
//                                   name). Nothing leaves the browser here either.
//   built with NEXT_PUBLIC_X=value  as if the site was built with that public
//                                   setting. For a part drawn only when it is set
//                                   (#7612, 24/12: the Apple button), which no
//                                   answer of the server brings up. Needs a `show` of
//                                   that part: a setting that was read proves nothing
//                                   about what is on the screen.
//   crash frame                     the frame of the site (its header) fails, so
//                                   app/global-error.js takes the page: no address,
//                                   click or answer leads there (#7612).
//   keyboard on <selector>          types into nothing, but puts the cursor there and
//                                   opens a phone's keyboard, drawn as a grey block. For
//                                   a window that must move above the keys (#8486): no
//                                   browser here has a keyboard. Needs a phone's width,
//                                   `at 390`.
// A state that types, or pretends a send, sends no write to the server: only the screen is captured. The
// price of an order goes out (unless a `pretend` answers it), though it is a POST: it
// reads, and saves nothing.
// A part that is none of these fails the state: a dropped `fill` would let the next
// click run on an empty form and pass for the screen that was asked.
//
// Before the steps, a line can say three more things, in this order, and each may
// stand alone:
//   at <width>                the screen width in pixels, 280 to 1920. The state is
//       then shot once: up to 767 on the phone browser, from 768 on the desktop one.
//       For a change that shows only on a narrow phone (#7352, 24/12: a footer row
//       that wrapped at 320 and looked right in every shot at 390).
//   as <field>=<true|false>   WHO is signed in, which no click reaches (#7386,
//       23/12: a row drawn only for an unverified phone, and the demo customer's
//       is verified). The answer of /auth/me is edited on its way in; nothing is
//       written to staging. Only the fields below, so a line can never show a role
//       or a permission the account does not have. A screen that reads the same fact
//       from another answer (the owner dashboard reads /producers/me) still shows
//       the real one. Anything else after `as` is an error on the shot.
//   hold <api path>           keeps the page's own request to that path unanswered
//       until the shot is taken, so a loading state can be photographed (MEH-3068).
//       A path no request asked for is an error, never a shot of the loaded page
//       passed off as the loading one.
const USER_STATE_FIELDS = ["phone_verified", "email_verified"];
const MAX_STATES = 3;
// Where the next step starts. `fill` alone does not count: «How to fill the form»
// is the text of a link.
const NEXT = String.raw`(?=\s+(?:click\s|fill\s.+?\swith\s|type\s+"|drag\s.+?\sby\s|show\s|answer\s+/|pretend\s+(?:POST\s+)?/|fail\s+/|hold\s+/|built\s+with\s+NEXT_PUBLIC_|crash\s+frame(?:\s|$)|keyboard\s+on\s)|\s*$)`;
const isJson = (text) => { try { return Boolean(JSON.parse(text)); } catch { return false; } };
const STEPS = [
  [`^fill\\s+(.+?)\\s+with\\s+"(.*?)"${NEXT}`, (m) => ({ fill: m[1], value: m[2] })],
  [`^type\\s+"(.*?)"\\s+into\\s+(.+?)${NEXT}`, (m) => ({ type: m[2], value: m[1] })],
  [`^drag\\s+(.+?)\\s+by\\s+(-?\\d+)\\s*,\\s*(-?\\d+)${NEXT}`, (m) => ({ drag: m[1], by: [Number(m[2]), Number(m[3])] })],
  [`^answer\\s+(/\\S+)\\s+with\\s+\`?(\\{.*?\\}|\\[.*?\\])\`?${NEXT}`, (m) => ({ answer: m[1], json: m[2] })],
  [`^pretend\\s+(/\\S+)\\s+with\\s+\`?(\\{.*?\\}|\\[.*?\\])\`?${NEXT}`, (m) => (m[1].includes("/auth/") ? { unread: m[0] } : { answer: m[1], json: m[2], always: true })],
  [`^pretend\\s+POST\\s+(/\\S+)\\s+with\\s+\`?(\\{.*?\\}|\\[.*?\\])\`?${NEXT}`, (m) => (m[1].includes("/auth/") || !isJson(m[2]) ? { unread: m[0] } : { sent: m[1], json: m[2] })],
  [`^pretend\\s+(/\\S+)\\s+header\\s+(X-[A-Za-z0-9-]+)\\s+with\\s+\`?(\\{.*?\\}|\\[.*?\\])\`?${NEXT}`, (m) => (m[1].includes("/auth/") ? { unread: m[0] } : { answer: m[1], header: m[2], json: m[3], always: true })],
  [`^fail\\s+(/\\S+)\\s+with\\s+([45]\\d\\d)\\s+\`?(\\{.*?\\}|\\[.*?\\])\`?${NEXT}`, (m) => (m[1].includes("/auth/") || !isJson(m[3]) ? { unread: m[0] } : { fail: m[1], status: Number(m[2]), json: m[3] })],
  [`^fail\\s+(/\\S+)${NEXT}`, (m) => (m[1].includes("/auth/") ? { unread: m[0] } : { fail: m[1] })],
  [`^built\\s+with\\s+(NEXT_PUBLIC_[A-Z0-9_]+)=([\\w.-]+)${NEXT}`, (m) => ({ built: m[1], value: m[2] })],
  [`^crash\\s+frame${NEXT}`, () => ({ crash: true })],
  [`^keyboard\\s+on\\s+(.+?)${NEXT}`, (m) => ({ keyboard: m[1] })],
  [`^show\\s+(.+?)${NEXT}`, (m) => ({ show: m[1] })],
  [`^click\\s+(.+?)${NEXT}`, (m) => ({ click: m[1] })],
].map(([source, step]) => [new RegExp(source), step]);
function parseSteps(text) {
  const steps = [];
  for (let rest = text.trim(); rest; ) {
    const [match, step] = STEPS.map(([re, make]) => [rest.match(re), make]).find(([m]) => m) || [];
    if (!match) return [...steps, { unread: rest }];
    steps.push(step(match));
    rest = rest.slice(match[0].length).trim();
  }
  return steps;
}
function stepText(s) {
  if (s.fill) return `fill ${s.fill} with "${s.value}"`;
  if (s.type) return `type "${s.value}" into ${s.type}`;
  if (s.drag) return `drag ${s.drag} by ${s.by.join(",")}`;
  if (s.answer) return `${s.always ? "pretend" : "answer"} ${s.answer}${s.header ? ` header ${s.header}` : ""} with ${s.json}`;
  if (s.sent) return `pretend POST ${s.sent} with ${s.json}`;
  if (s.fail) return `fail ${s.fail}${s.status ? ` with ${s.status} ${s.json}` : ""}`;
  if (s.built) return `built with ${s.built}=${s.value}`;
  if (s.crash) return "crash frame";
  if (s.keyboard) return `keyboard on ${s.keyboard}`;
  if (s.show) return `show ${s.show}`;
  return s.unread || `click ${s.click}`;
}
const AS = new RegExp(String.raw`^as\s+([a-z_]+)=(true|false)${NEXT}`);
const WIDTHS = { min: 280, desktop: 768, max: 1920 };
function parseState(route, text) {
  let rest = text.trim();
  // A width out of range stays in the text, where it is reported as unread.
  const wide = rest.match(/^at\s+(\d+)(?=\s|$)\s*/);
  const at = wide && wide[1] >= WIDTHS.min && wide[1] <= WIDTHS.max ? Number(wide[1]) : null;
  if (at) rest = rest.slice(wide[0].length);
  let as = null;
  if (/^as\b/i.test(rest)) {
    const m = rest.match(AS);
    const label = m ? m[0] : rest.split(/\s+(?:click|hold)\s+/)[0];
    as = m && USER_STATE_FIELDS.includes(m[1])
      ? { field: m[1], value: m[2] === "true", label: `as ${m[1]}=${m[2]}` }
      : { label: label.slice(0, 80), error: `\`as\` takes one of ${USER_STATE_FIELDS.join(", ")} with =true or =false, then the steps` };
    rest = rest.slice(label.length).trim();
  }
  const held = rest.match(/^hold\s+(\/\S+)\s*/);
  if (held) rest = rest.slice(held[0].length);
  return { route, at, as, hold: held ? held[1] : null, steps: parseSteps(rest) };
}
const states = [...(process.env.PR_BODY || "").matchAll(/^[\s>*-]*Screenshot state:\s*(\S+)\s+(.+)$/gim)]
  .map((m) => parseState(m[1], m[2]))
  .filter((st) => SAFE_PATH.test(st.route) && !st.route.includes("//") && (!st.hold || SAFE_PATH.test(st.hold)))
  .slice(0, MAX_STATES);
if (process.env.PR_SCREENSHOTS_DRY_RUN) {
  for (const st of states) console.log(`state ${st.route} ${JSON.stringify(st.steps)}`);
  console.log(pages.join("\n"));
  for (const u of unresolved) console.log(`unresolved ${u}`);
  process.exit(0);
}

// MEH-3816 (21/12): the demo passwords are read here and removed from the
// environment before any code from the PR head (the screenChecks helper
// below) is imported into this process.
const PASSWORDS = {};
for (const k of ["DEMO_ADMIN_PASSWORD", "DEMO_OWNER_PASSWORD", "DEMO_CONSUMER_PASSWORD"]) {
  PASSWORDS[k] = process.env[k] || "";
  delete process.env[k];
}

// FRONTEND_DIR: the PR checkout whose build is captured; this script itself
// may come from another checkout (the workflow's own revision).
const require = createRequire(path.join(process.env.FRONTEND_DIR || path.join(root, "frontend"), "package.json"));
const { chromium, webkit } = require("@playwright/test");

// The measured half of the screenshot-review skill (MEH-3816 follow-up): screenChecks
// from the PR head's frontend/e2e/_screen-checks.mjs (overflow, cut-off bars,
// tap targets, broken images, axe, the same label twice, layout shift). Its
// lines go into the manifest, and scripts/ci/visual-review.py hands them to
// the fresh reviewer with the images. Best effort: a head without the helper
// still gets its screenshots, and the manifest says the checks did not run.
let screenChecks = null;
// A head from before MEH-4778 has no waitForLoadedState; its shots are taken as before.
let waitForLoadedState = null;
try {
  const helper = path.join(process.env.FRONTEND_DIR || path.join(root, "frontend"), "e2e", "_screen-checks.mjs");
  ({ screenChecks, waitForLoadedState = null } = await import(pathToFileURL(helper).href));
} catch (e) {
  console.log(`pr-screenshots: screenChecks unavailable (${e.message.split("\n")[0]})`);
}

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "unresolved.txt"), unresolved.map((u) => u + "\n").join(""));
// localePrefix is "as-needed": Hebrew has no prefix, so the path is the route.
const normRoute = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
// One file name per route: every character but [A-Za-z0-9-/] is hex-escaped
// after "_", then "/" becomes "__", so /food/a-b and /food/a/b differ.
// Reserve "_root": escaped characters start with two hex digits and "/" is "__".
const slug = (p) =>
  p === "/"
    ? "_root"
    : p
        .slice(1)
        .replace(/[^A-Za-z0-9\-/]/g, (c) => "_" + c.charCodeAt(0).toString(16).padStart(2, "0"))
        .replace(/\//g, "__");

const manifest = [];

// MEH-3816 (21/12): pages behind login, and the staging demo account that sees
// each (the same three accounts frontend/e2e/global-setup.ts signs in).
const ROLES = [
  { role: "admin", match: /^\/admin(\/|$)/, email: "demo-admin@example.com", env: "DEMO_ADMIN_PASSWORD" },
  { role: "owner", match: /^\/producer\/dashboard(\/|$)/, email: "demo-owner@example.com", env: "DEMO_OWNER_PASSWORD" },
  {
    role: "consumer",
    // `c` is a business's joining link: its form shows only to someone signed in, and
    // the code in the address is made up, so a line has to `pretend` its preview.
    match: /^\/(my-orders|my-group-buys|settings|messages|favorites|cart|c)(\/|$)/,
    email: "demo-consumer@example.com",
    env: "DEMO_CONSUMER_PASSWORD",
  },
];
// The role is picked on the path without its locale prefix and query, so
// «/he/settings» and «/en/admin?x=1» sign in like «/settings» and «/admin»;
// the page is still opened at the URL as written.
const rolePath = (route) => {
  const path = String(route).split(/[?#]/)[0];
  return path.replace(/^\/(he|en)(?=\/|$)/, "") || "/";
};
const roleFor = (route) => ROLES.find((r) => r.match.test(rolePath(route))) || null;
const FGP = "__Secure-Fgp";
// LEGACY(2027-02-28, MEH-4467): "refresh_token" is the name before the prefix.
const REFRESH = ["__Secure-Refresh", "refresh_token"];

// One browser context per role, so a signed-in page never shares a session
// with a public one. Each role logs in once per run (/auth/login allows 5 a
// minute per IP), through the local server's /api proxy, and both browsers
// reuse that session. Any failure leaves the page signed out, and the verdict
// then names the /login it ended on.
const logins = new Map();
async function loginOnce(context, account) {
  if (logins.has(account.role)) return logins.get(account.role);
  let session = null;
  const password = PASSWORDS[account.env];
  if (!password) {
    console.log(`pr-screenshots: ${account.env} is not set; ${account.role} pages open signed out`);
  } else {
    try {
      let res = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        res = await context.request.post(BASE + "/api/auth/login", {
          data: { email: account.email, password },
          failOnStatusCode: false,
          maxRedirects: 0,
        });
        if (res.status() !== 429 || attempt === 2) break;
        await new Promise((r) => setTimeout(r, 61000));
      }
      const token = res.ok() ? (await res.json()).access_token : null;
      const cookies = (await context.cookies()).filter((c) => c.name === FGP || REFRESH.includes(c.name));
      if (token && cookies.some((c) => c.name === FGP)) session = { token, cookies };
      else console.log(`pr-screenshots: the demo ${account.role} login answered HTTP ${res.status()}`);
    } catch (e) {
      console.log(`pr-screenshots: the demo ${account.role} login failed (${e.message.split("\n")[0]})`);
    }
  }
  logins.set(account.role, session);
  return session;
}

// The `as` of the state being shot now, and whether /auth/me was edited for it.
let userState = null;
let userStateSeen = false;

const CHANGES_COOKIE_BANNER = /cookie-?(banner|consent|settings)/i.test(process.env.CHANGED_FILES || "");

async function openPage(browser, contextOptions, account) {
  // Reduced motion: a still of a card halfway through its fade, or an arrow
  // halfway through its turn, reads as a broken screen (22/12, train 22).
  // No service worker: in WebKit a page it controls sends its /api calls past
  // context.route below, so they left without the session cookies and
  // /producer/dashboard ended on /login (26/12, #7945, twice).
  const context = await browser.newContext({ locale: "he-IL", reducedMotion: "reduce", serviceWorkers: "block", ...contextOptions });
  // The consent banner covered cards and prices on every public shot (22/12).
  // It has its own specs; here it hides the change under review, unless the
  // banner IS the change.
  if (!CHANGES_COOKIE_BANNER) {
    await context.addInitScript(() => {
      if (window.top === window) localStorage.setItem("cookieConsent", "essential");
    });
  }
  const page = await context.newPage();
  if (!account) return page;
  const session = await loginOnce(context, account);
  if (!session) return page;
  await context.addCookies(session.cookies);
  // The token is bound to the __Secure-Fgp cookie. WebKit does not send a
  // Secure cookie to http://localhost (measured 21/12 with Playwright's WebKit),
  // and route.continue() cannot add a Cookie header (measured: dropped), so an
  // /api call that lacks the session cookies is fetched with them and
  // fulfilled. Chromium sends them itself and goes through untouched.
  await context.route(BASE + "/api/**", async (route) => {
    try {
      const headers = await route.request().allHeaders();
      const have = headers.cookie || "";
      const add = session.cookies
        .filter((c) => !have.includes(c.name + "=") && (c.name === FGP || route.request().url().includes(c.path)))
        .map((c) => `${c.name}=${c.value}`);
      const edit = new URL(route.request().url()).pathname === "/api/auth/me" ? userState : null;
      if (add.length === 0 && !edit) return await route.continue();
      const cookie = [have, ...add].filter(Boolean).join("; ");
      const response = await route.fetch({ headers: { ...headers, cookie }, maxRedirects: 0 });
      if (edit && response.ok()) {
        const user = await response.json();
        await route.fulfill({ response, json: { ...user, [edit.field]: edit.value } });
        userStateSeen = true;
        return undefined;
      }
      return await route.fulfill({ response });
    } catch {
      return route.continue().catch(() => {});
    }
  });
  await context.addInitScript((t) => {
    if (window.top !== window) return;
    if (!localStorage.getItem("token")) localStorage.setItem("token", t);
  }, session.token);
  console.log(`pr-screenshots: signed in as the demo ${account.role}`);
  return page;
}

// A full-page shot does not scroll, so loading="lazy" images, the map and
// reveal-on-scroll blocks stayed empty and read as broken (22/12, first
// working runs of Visual review). Scroll down once, wait, go back up.
async function loadBelowTheFold(page) {
  await page
    .evaluate(async () => {
      for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 60; y += window.innerHeight * 0.8, n++) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
    })
    .catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  // «Network idle» is not «drawn»: a lazy map was photographed mid-load (MEH-4778).
  await waitForLoadedState?.(page);
  await allPhotosLoaded(page);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(400);
}

// The page was idle once already, before the scroll, so «network idle» returns at
// once and waits for no photo the scroll started: two photos on /about were shot
// as empty boxes (#7780, 25/12). A photo off to the side (a carousel) may never
// start, so it is not waited for; one that failed counts as finished.
async function allPhotosLoaded(page) {
  await page
    .waitForFunction(
      () =>
        [...document.images].every((img) => {
          const r = img.getBoundingClientRect();
          return img.complete || r.width === 0 || r.right <= 0 || r.left >= document.documentElement.clientWidth;
        }),
      null,
      { timeout: 10000, polling: 100 },
    )
    .catch(() => console.log("pr-screenshots: some photos were still loading after 10 s"));
}

// Leaves the page's own fetches to `path` waiting. A prefetch (`_rsc`) of a page
// with the same path is not one of them.
async function holdRequests(page, path) {
  const waiting = [];
  let seen;
  const asked = new Promise((resolve) => (seen = resolve));
  const isHeld = (url) => url.pathname.includes(path) && !url.searchParams.has("_rsc");
  const handler = (route) => {
    if (!["fetch", "xhr"].includes(route.request().resourceType())) return route.fallback();
    waiting.push(route);
    seen(true);
  };
  await page.route(isHeld, handler);
  return {
    asked: () => Promise.race([asked, page.waitForTimeout(10000).then(() => false)]),
    async release() {
      await page.unroute(isHeld, handler);
      await Promise.all(waiting.map((route) => route.fallback().catch(() => {})));
    },
  };
}

// Answers GETs to one path from the PR's line; returns the way to stop. JSON that
// cannot be parsed fails the state here, not inside the page.
// The reads the site sends as a POST: the buyer's order page keeps its token out
// of the address (lib/buyer-order.js readStatus), and the price of a cart, which saves
// nothing (MEH-4857: a free-delivery sum no business on staging has), and what a joining
// link opens (#8460: its code stays out of the address). A path here must only read.
const READS_BY_POST = new Set(["/api/product-orders/status", "/api/product-orders/quote", "/api/producers/me/product-orders/manual/quote", "/api/producer-claim/preview"]);
async function answerRequests(page, { answer, header, json, always }) {
  const oneLine = JSON.stringify(JSON.parse(json));
  const asked = (url) => url.pathname === answer;
  await page.route(asked, async (route) => {
    const read = always && READS_BY_POST.has(answer) ? ["GET", "POST"] : ["GET"];
    if (!read.includes(route.request().method())) return route.fallback();
    if (header) {
      const response = await route.fetch();
      return route.fulfill({ response, headers: { ...response.headers(), [header.toLowerCase()]: oneLine } });
    }
    if (!always) {
      const response = await route.fetch();
      if (response.status() !== 404) return route.fulfill({ response });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: json });
  });
  return () => page.unroute(asked);
}

// Answers a send to one path from the PR's line, and never passes it on. `asked` says
// whether the page sent it, as in failRequests below.
async function answerSends(page, { sent, json }) {
  let seen;
  const wanted = new Promise((resolve) => (seen = resolve));
  const isIt = (url) => url.pathname === sent;
  await page.route(isIt, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    seen(true);
    return route.fulfill({ status: 200, contentType: "application/json", body: json });
  });
  return {
    asked: () => Promise.race([wanted, page.waitForTimeout(1000).then(() => false)]),
    stop: () => page.unroute(isIt),
  };
}

// Leaves one path without an answer, or refuses it with the one in the line. `asked` says whether the page wanted it: without
// that, a misspelled path would pass a page that loaded for one that did not.
async function failRequests(page, { fail, status, json }) {
  let seen;
  const wanted = new Promise((resolve) => (seen = resolve));
  const isIt = (url) => url.pathname === fail;
  await page.route(isIt, (route) => {
    if (!["fetch", "xhr"].includes(route.request().resourceType())) return route.fallback();
    seen(true);
    return status ? route.fulfill({ status, contentType: "application/json", body: json }) : route.abort();
  });
  return {
    asked: () => Promise.race([wanted, page.waitForTimeout(1000).then(() => false)]),
    stop: () => page.unroute(isIt),
  };
}

// `built with`: Next writes a public setting into the page only when the build has
// it; an unset one is read in the browser from process.env, which is empty there. A
// setting the page never read (misspelled, or already in the build) fails the state.
// Not enumerable: something on the page lists every setting, which is not reading it.
async function buildWith(page, settings) {
  await page.addInitScript((values) => {
    const env = {};
    window.__builtUnread = new Set(Object.keys(values));
    for (const [name, value] of Object.entries(values)) {
      Object.defineProperty(env, name, { enumerable: false, get() { window.__builtUnread.delete(name); return value; } });
    }
    window.process = { env };
  }, Object.fromEntries(settings.map((s) => [s.built, s.value])));
}
async function builtSettingsRead(page) {
  return page
    .waitForFunction(() => window.__builtUnread?.size === 0, undefined, { timeout: 10000 })
    .then(() => true, () => false);
}

// `crash frame`: the first key listener the site itself adds is the header's, in an
// effect, and an error there reaches app/global-error.js. React's own listeners pass a
// third argument, and are let through.
async function crashFrame(page) {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const add = document.addEventListener;
    document.addEventListener = function (type, ...rest) {
      if (type === "keydown" && rest.length === 1 && !window.__frameCrashed && document.readyState !== "loading") {
        window.__frameCrashed = true;
        throw new Error("pr-screenshots: crash frame");
      }
      return add.call(this, type, ...rest);
    };
  });
}
// Only app/global-error.js styles <body> itself, and it offers both a retry button and
// the way home: another error page can have a heading and no main content too.
async function frameCrashed(page) {
  return page
    .waitForFunction(() => window.__frameCrashed && document.body?.style.minHeight === "100svh" &&
      ["body h1", "body button", 'body a[href="/"]'].every((part) => document.querySelector(part)?.checkVisibility()), undefined, { timeout: 10000 })
    .then(() => true, () => false);
}

// `keyboard on`: a phone's keyboard shrinks only the visual viewport, so that is what the
// page is given (as in e2e/flows/103-window-above-keyboard.spec.ts), from before it opens.
const KEYS_SHARE = 0.4; // of the screen's height: 336 of 844px on an iPhone
async function keyboardReady(page) {
  await page.addInitScript(() => {
    const seen = Object.assign(new EventTarget(), { keys: 0, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
    Object.defineProperties(seen, { height: { get: () => window.innerHeight - seen.keys }, width: { get: () => window.innerWidth } });
    Object.defineProperty(window, "visualViewport", { value: seen });
  });
}
async function openKeyboard(page, field) {
  await field.focus({ timeout: 10000 });
  await page.evaluate((share) => {
    const keys = Math.round(window.innerHeight * share);
    const block = document.createElement("div");
    block.setAttribute("aria-hidden", "true");
    block.style.cssText = `position:fixed;inset:auto 0 0 0;height:${keys}px;background:#c9ccd3;z-index:2147483647;pointer-events:none`;
    document.body.append(block);
    window.visualViewport.keys = keys;
    window.visualViewport.dispatchEvent(new Event("resize"));
  }, KEYS_SHARE);
}

async function runStep(page, step) {
  if (step.always || step.sent || step.fail || step.built || step.crash) return; // already in place before the page opened
  if (step.answer) {
    await answerRequests(page, step);
    return;
  }
  const target = page.locator(step.fill || step.type || step.drag || step.show || step.keyboard || step.click).first();
  if (step.fill || step.type) {
    await target.fill(step.value, { timeout: 10000 });
  } else if (step.show) {
    await target.waitFor({ state: "visible", timeout: 10000 });
    await target.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  } else if (step.keyboard) {
    await openKeyboard(page, target);
  } else if (step.drag) {
    await target.waitFor({ state: "visible", timeout: 10000 });
    await mapTilesDrawn(page); // a pin moves while its map is still settling
    const box = await target.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + step.by[0], y + step.by[1], { steps: 8 });
    await page.mouse.up();
  } else {
    await target.click({ timeout: 10000 });
  }
}

// A map is on the page before its tiles are: wait until every tile is loaded and
// faded in, so the shot is not an empty rectangle. 20 s, because the tile server
// is a public one that is sometimes slow. The shot is taken either way, and the
// log says when it was taken over a map that was not ready.
async function mapTilesDrawn(page) {
  await page
    .waitForFunction(() => [...document.querySelectorAll(".leaflet-container")].every((map) => {
      const tiles = [...map.querySelectorAll(".leaflet-tile")];
      return tiles.length > 0 && tiles.every((el) => el.complete && el.naturalWidth > 0 && getComputedStyle(el).opacity === "1");
    }), undefined, { timeout: 20000 })
    .catch(() => console.log("pr-screenshots: a map's tiles were not all drawn after 20 s"));
  await page.waitForTimeout(300);
}

// A step can start a smooth scroll to lazy photos, and «network idle» came
// before the scroll ended: three product tiles were shot empty (#7266,
// 23/12). Wait until the page stands still and the photos on screen loaded.
async function stillAndPhotosLoaded(page) {
  await page
    .waitForFunction(
      () => {
        const still = window.__shotY === window.scrollY;
        window.__shotY = window.scrollY;
        window.__shotStill = still ? (window.__shotStill || 0) + 1 : 0;
        return (
          window.__shotStill >= 3 &&
          [...document.images].every((img) => {
            const r = img.getBoundingClientRect();
            return img.complete || r.width === 0 || r.bottom < 0 || r.top > window.innerHeight;
          })
        );
      },
      null,
      { timeout: 10000, polling: 100 },
    )
    .catch(() => {});
}

// While a state types or pretends a send, nothing is saved: only reads go out, and the address
// lookup and the price of an order, which ask their question with a POST.
function noWrites(route) {
  const request = route.request();
  const url = new URL(request.url());
  const reads = ["GET", "HEAD", "OPTIONS"].includes(request.method()) || url.host === "places.googleapis.com"
    || (url.origin === new URL(BASE).origin && url.pathname === "/api/product-orders/quote");
  return reads ? route.fallback() : route.abort();
}

async function shootState(shared, name, used, st, i) {
  // What `built with`, `crash frame` and `keyboard on` put in a tab stays in it, so they get their own.
  const settings = st.steps.filter((s) => s.built);
  const crash = st.steps.some((s) => s.crash);
  const keyboard = st.steps.some((s) => s.keyboard);
  const own = settings.length > 0 || crash || keyboard;
  const page = own ? await shared.context().newPage() : shared;
  let status = null;
  let error = null;
  let held = null;
  // Its other writes are stopped, so nothing a state types or sends is saved.
  const writes = st.steps.some((s) => s.fill || s.type || s.sent);
  // A form that was typed into is longer than the screen; an open sheet or card is not.
  const tall = st.steps.some((s) => s.fill) && !st.steps.some((s) => s.show || s.drag);
  userState = st.as?.error ? null : st.as;
  userStateSeen = false;
  const usual = page.viewportSize();
  const failed = [];
  const sends = [];
  const undo = []; // a pretended answer must not reach the next shot in this tab
  try {
    if (st.at) await page.setViewportSize({ ...usual, width: st.at });
    const unread = st.steps.find((s) => s.unread);
    if (writes) await page.route("**/*", noWrites);
    if (st.hold) held = await holdRequests(page, st.hold);
    for (const step of st.steps.filter((s) => s.always)) undo.push(await answerRequests(page, step));
    for (const step of st.steps.filter((s) => s.fail)) {
      const one = await failRequests(page, step);
      failed.push({ path: step.fail, ...one });
      undo.push(one.stop);
    }
    for (const step of st.steps.filter((s) => s.sent)) {
      const one = await answerSends(page, step);
      sends.push({ path: step.sent, ...one });
      undo.push(one.stop);
    }
    if (settings.length) await buildWith(page, settings);
    if (crash) await crashFrame(page);
    if (keyboard) await keyboardReady(page);
    const response = await page.goto(BASE + st.route, { waitUntil: "load", timeout: 30000 });
    status = response ? response.status() : null;
    if (st.as?.error) throw new Error(st.as.error);
    if (unread) throw new Error(`cannot read this part of the Screenshot state line: ${unread.unread}`);
    if (keyboard && (!st.at || st.at >= WIDTHS.desktop)) throw new Error("`keyboard on` needs a phone's width: start the steps with `at 390`");
    if (settings.length && !st.steps.some((s) => s.show)) throw new Error("`built with` needs a `show <selector>` of the part that setting brings up");
    if (held && !(await held.asked())) throw new Error(`no request to ${st.hold} was made`);
    // A held page never goes quiet: give its placeholder time to show instead.
    if (held) await page.waitForTimeout(1000);
    else await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    if (settings.length && !(await builtSettingsRead(page))) throw new Error("the page never read that build setting, so it changed nothing on this shot");
    if (crash && !(await frameCrashed(page))) throw new Error("the frame did not fail, so the last error page is not on this shot");
    for (const step of st.steps) {
      await runStep(page, step);
      if (!held) await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    }
    if (!held) {
      await waitForLoadedState?.(page);
      await stillAndPhotosLoaded(page);
      await mapTilesDrawn(page);
    }
    for (const one of failed) if (!(await one.asked())) throw new Error(`the page never asked for ${one.path}, so nothing failed on this shot`);
    for (const one of sends) if (!(await one.asked())) throw new Error(`the page never sent anything to ${one.path}, so the screen after it is not on this shot`);
    if (st.as && !userStateSeen) throw new Error(`the signed-in user was never read, so \`${st.as.label}\` is not on this shot (it needs a page the capture opens signed in)`);
  } catch (e) {
    error = e.message.split("\n")[0];
    console.log(`pr-screenshots: state ${i + 1} on ${st.route} failed (${error})`);
  }
  const file = path.join(OUT, `${slug(st.route)}-state${i + 1}-${st.at ? name.replace(/\d+/, st.at) : name}.jpg`);
  if (tall) await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {}); // else the sticky bar lands mid-page
  await page.screenshot({ path: file, fullPage: tall, type: "jpeg", quality: 70 }).catch(() => {});
  let problems = null;
  if (!error && screenChecks) {
    try {
      problems = (await screenChecks(page, `${name} state ${i + 1}`)).problems
        // Loading is what a held state shows; the check exists to catch it by accident.
        .filter((line) => !held || !line.includes("Still loading"));
    } catch (e) {
      problems = [`screenChecks failed: ${e.message.split("\n")[0]}`];
    }
  }
  await held?.release();
  for (const stop of undo) await stop();
  userState = null;
  manifest.push({
    route: st.route,
    state: [st.at && `at ${st.at}`, st.as?.label, st.hold && `hold ${st.hold}`, ...st.steps.map(stepText)].filter(Boolean).join(" "),
    built: settings.length > 0,
    crash,
    failed: failed.length > 0,
    sent: sends.length > 0,
    status,
    final_route: error ? null : normRoute(new URL(page.url()).pathname),
    error,
    browser: used.name(),
    viewport: page.viewportSize(),
    file: path.basename(file),
    problems,
  });
  if (writes || undo.length || own) {
    // The next state shares this tab, or at least its localStorage: a saved draft must
    // not open it half filled, nor a pretended answer the page cached.
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
  }
  if (own) return page.close();
  if (st.at) await page.setViewportSize(usual);
  if (writes || undo.length) {
    await page.goto("about:blank").catch(() => {});
    await page.unroute("**/*", noWrites).catch(() => {});
  }
}

async function shoot(browserType, name, contextOptions) {
  let browser;
  let used = browserType;
  try {
    browser = await browserType.launch(browserType === chromium ? CHROMIUM_LAUNCH : {});
  } catch (e) {
    if (browserType === chromium) throw e;
    console.log(`pr-screenshots: ${name} browser unavailable (${e.message.split("\n")[0]}), using Chromium`);
    used = chromium;
    browser = await chromium.launch(CHROMIUM_LAUNCH);
    name += "-chromium";
  }
  const sessions = new Map();
  const pageFor = async (route) => {
    const account = roleFor(route);
    const key = account ? account.role : "public";
    if (!sessions.has(key)) sessions.set(key, await openPage(browser, contextOptions, account));
    return sessions.get(key);
  };
  for (const [i, st] of states.entries()) {
    if (st.at && (st.at < WIDTHS.desktop) !== (browserType === webkit)) continue;
    await shootState(await pageFor(st.route), name, used, st, i);
  }
  for (const p of pages) {
    const page = await pageFor(p);
    // The HTTP status and the route the page ended on go in the manifest, so
    // a 404, a login redirect or a failed load cannot pass for the page
    // (review on #6820): the verdict accepts only a 2xx on the asked route.
    let status = null;
    let error = null;
    try {
      const response = await page.goto(BASE + p, { waitUntil: "load", timeout: 30000 });
      status = response ? response.status() : null;
      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
      await loadBelowTheFold(page);
    } catch (e) {
      error = e.message.split("\n")[0];
      console.log(`pr-screenshots: ${p} did not load (${error})`);
    }
    const finalRoute = error ? null : normRoute(new URL(page.url()).pathname);
    const file = path.join(OUT, `${slug(p)}-${name}.jpg`);
    if (!error) await page.screenshot({ path: file, fullPage: true, type: "jpeg", quality: 70 });
    let problems = null;
    if (!error && screenChecks) {
      try {
        problems = (await screenChecks(page, `${name} ${p}`)).problems;
      } catch (e) {
        problems = [`screenChecks failed: ${e.message.split("\n")[0]}`];
      }
    }
    manifest.push({
      route: p,
      status,
      final_route: finalRoute,
      error,
      browser: used.name(),
      viewport: page.viewportSize(),
      file: error ? null : path.basename(file),
      problems,
    });
    console.log(`pr-screenshots: ${p} ${name} status=${status} final=${finalRoute}`);
  }
  await browser.close();
}

await shoot(webkit, "phone-390", {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
await shoot(chromium, "desktop-1280", { viewport: { width: 1280, height: 800 } });
writeFileSync(path.join(OUT, "pages.txt"), pages.join("\n") + "\n");
writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
