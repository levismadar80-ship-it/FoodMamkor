#!/usr/bin/env node
//
// Module:   screen-states.mjs
// Purpose:  Pictures of the states of a screen that no address opens: a paused
//           business, a rejected one, a closed one (MEH-4467, Sapir 24/12/2026).
//           pr-screenshots.mjs shoots a page as the demo account happens to be, so a
//           change that breaks only the rejected owner's screen was never seen.
//           Each state is drawn twice in one run, from the PR's build and from the
//           commit it grew from, with the same answers and the same clock. A script
//           compares the two, and only a picture that changed reaches the visual
//           reviewer, which is paid.
// Usage:    select   prints `states=<screens>` ("" when no changed file is part of
//                    a screen listed here, and then nothing else runs)
//           capture  <screens>
// Input:    select:  CHANGED_FILES, PAGES (routes the capture shoots anyway), REPO
//                    (the checkout to read), BASE_MESSAGES (he.json before the PR)
//           capture: HEAD_URL, BASE_URL (empty: there is nothing to compare with),
//                    STATES_API (the staging server), OUT_DIR, FRONTEND_DIR,
//                    DEMO_OWNER_PASSWORD
// Output:   capture adds the changed pictures to OUT_DIR/manifest.json (cut to the
//           part that changed) and writes OUT_DIR/states.json, every state with its
//           result, and OUT_DIR/states.md, the lines for the PR comment.
// Limits:   MAX_READ pictures reach the reader; the rest are named, never dropped
//           in silence. Two states with the same changed part are read once.
// Does NOT: write to staging (every request that is not a GET is answered here),
//           cover loading, a failed read or large text (the e2e specs of the hard
//           conditions do), or judge a picture (visual-review.py's reader does).
// Related:  e2e-select-specs.mjs (the import graph), docs/STATE_MACHINES.md (the states).
//
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { changedKeys, closure, keyHit, keyLiterals, reverseGraph, sourceFiles } from "./e2e-select-specs.mjs";

const MAX_READ = 12;
const PARALLEL = 4;
// How far a colour may move (0 to 255) before it counts. The page's cream and white
// differ by 10 to 23, so anything near that hides a real change of background.
const NOISE = 8;
// A state not started by then is named as not checked, so that the step's own limit
// (8 minutes) never throws away what was already found.
const DRAW_SECONDS = 330;
// One picture is given up after this, and none runs past the last moment: a page that
// never settles is a finding, and it must not take the other states with it.
const PICTURE_SECONDS = 60;
const LAST_SECONDS = 430;
// Far enough ahead to be a real pause on any day this runs.
const NEXT_WEEKS = new Date(Date.now() + 17 * 86400e3).toISOString().slice(0, 10);

const OWNER_STATES = {
  "draft-missing": { me: { status: "draft", phone_verified: false, images: [], description: "" } },
  "draft-verify": { me: { status: "draft", phone_verified: false } },
  "draft-ready": { me: { status: "draft", phone_verified: true } },
  pending: { me: { status: "pending" } },
  changes: { me: { status: "pending", requested_changes: "חסרה תמונה של המאפים", changes_requested_at: "2026-12-22T09:00:00Z" } },
  rejected: {
    me: { status: "rejected", rejection_reason_code: "missing_image", resubmission_count: 1 },
    auth: { producer_rejection_reason: "התמונות מטושטשות, אפשר להעלות אחרות?" },
  },
  "rejected-capped": {
    me: { status: "rejected", rejection_reason_code: "not_eligible", resubmission_count: 3 },
    auth: { producer_rejection_reason: "" },
  },
  inactive: { me: { status: "inactive" } },
  approved: { me: { status: "approved" } },
  "new-number": { me: { status: "approved", phone_verified: false } },
  vacation: { me: { status: "approved", availability_state: "on_vacation", vacation_until: NEXT_WEEKS } },
  closed: { me: { status: "approved", availability_state: "on_vacation", vacation_until: null } },
};

// One entry per screen. `needs` are the answers a state is written into: without one
// of them the picture is not that state, and it is not checked. `patch` puts a state into a real answer of the staging
// server; a path it does not name keeps its answer. Add a screen here only after
// the minutes and tokens of the ones before it were measured. owner-home, measured in
// CI on 24/12: 2 minutes 20 seconds more (65 s the older build, 70 s 24 pictures twice).
export const SCREENS = {
  "owner-home": {
    route: "/producer/dashboard",
    entries: [
      "frontend/app/[locale]/producer/dashboard/page.js",
      "frontend/app/[locale]/producer/dashboard/layout.js",
      "frontend/app/[locale]/layout.js",
    ],
    ready: '[data-testid="producer-overview"]',
    email: "demo-owner@example.com",
    secretName: "DEMO_OWNER_PASSWORD",
    states: OWNER_STATES,
    needs: ["/producers/me", "/producers/me/dashboard", "/auth/me"],
    patch(pathname, json, state) {
      if (pathname === "/producers/me") return { ...json, requested_changes: null, ...state.me };
      if (pathname === "/producers/me/dashboard" && json.producer) {
        const own = Object.entries(state.me).filter(([k]) => k in json.producer);
        return { ...json, producer: { ...json.producer, ...Object.fromEntries(own) } };
      }
      if (pathname === "/auth/me") return { ...json, producer_status: state.me.status, ...state.auth };
      return json;
    },
  },
};

// ── which screens a PR touches ────────────────────────────────────────────

const STYLE = /^frontend\/(tailwind|postcss|theme-)[^/]*$/;

/** The screens whose files a PR changed; more is cheap (the comparison drops them), fewer is a miss. */
export function touched({ repo, changed, pages = [], baseMessages = null, screens = SCREENS }) {
  const source = sourceFiles(repo);
  const rev = reverseGraph(repo, source);
  const uses = (file, entries) => {
    const reach = closure(file, rev);
    return entries.some((e) => reach.has(e));
  };
  let keys = null;
  if (changed.includes("frontend/messages/he.json") && baseMessages !== null) {
    keys = changedKeys(baseMessages, readFileSync(path.join(repo, "frontend/messages/he.json"), "utf8"));
  }
  return Object.entries(screens).filter(([, screen]) => {
    if (pages.includes(screen.route)) return true;
    return changed.some((f) => {
      if (STYLE.test(f)) return true;
      if (f !== "frontend/messages/he.json") return f.startsWith("frontend/") && uses(f, screen.entries);
      if (!keys) return true; // no text to compare with: draw it rather than miss it
      const shown = source.filter((s) => uses(s, screen.entries)).map((s) => keyLiterals(readFileSync(path.join(repo, s), "utf8")));
      return keys.some((key) => shown.some((lits) => keyHit(key, lits)));
    });
  }).map(([name]) => name);
}

// ── what to do with the two pictures of a state ───────────────────────────

/**
 * @param {object[]} shots  one per state and width:
 *   { name, width, head: error|null, base: error|null, compared, diff, digest,
 *     late: the time ran out before it, unserved: the server did not give an answer the state needs }
 *   in the order they should be read
 * @returns the same shots, each with `result`:
 *   same · read · like (a picture already read shows the same thing) · over (past
 *   the cap) · broken (only the PR's build fails) · stale (both builds fail,
 *   or the server did not answer) · uncompared (no earlier build: nobody knows what changed, so no one is paid to read)
 */
export function decide(shots, cap = MAX_READ) {
  const seen = new Map();
  let read = 0;
  return shots.map((s) => {
    if (!s.compared) return { ...s, result: "uncompared" };
    if (s.late) return { ...s, result: "late" };
    if (s.unserved) return { ...s, result: "stale" }; // the server's fault, not the PR's
    if (s.head) return { ...s, result: s.base ? "stale" : "broken" };
    if (!s.base && !s.diff) return { ...s, result: "same" };
    const twin = seen.get(s.digest);
    if (twin) return { ...s, result: "like", like: twin };
    if (read >= cap) return { ...s, result: "over" };
    read += 1;
    seen.set(s.digest, `${s.name} ${s.width}`);
    return { ...s, result: "read" };
  });
}

/** The Hebrew lines of the PR comment. */
export function report(shots, { compared, twins = [] }) {
  const by = (r) => shots.filter((s) => s.result === r);
  const names = (list) => list.map((s) => `${s.name} ${s.width}`).join(", ");
  if (!compared) {
    const shut = shots.filter((s) => s.head);
    return "**מצבי מסך: לא נבדקו.** הגרסה שלפני השינוי לא עלתה, אז לא היה למה להשוות. הרצה חוזרת תנסה שוב.\n"
      + (shut.length ? `- לא נפתחו בגרסה של ה-PR, ולא ידוע אם נפתחו לפניו: ${names(shut)}\n` : "");
  }
  const changed = by("read").length + by("like").length + by("over").length;
  const unchecked = by("late").length + by("stale").length;
  const lines = [unchecked && unchecked === shots.length ? "**מצבי מסך: לא נבדקו.**" : `**מצבי מסך:** צולמו ${shots.length - unchecked} תמונות, השתנו ${changed}, הקורא קיבל ${by("read").length}.`];
  if (by("like").length) lines.push(`- אותו שינוי בדיוק כמו בתמונה שנקראה: ${names(by("like"))}`);
  if (by("over").length) lines.push(`- השתנו ולא נקראו, מעבר ל-${MAX_READ}: ${names(by("over"))}`);
  if (by("broken").length) lines.push(`- לא נפתחו בגרסה של ה-PR, ולפניו כן: ${names(by("broken"))}`);
  if (by("late").length) lines.push(`- לא נבדקו, כי נגמר הזמן: ${names(by("late"))}`);
  if (by("stale").length) lines.push(`- לא נבדקו, כי לא נפתחו גם בלי השינוי או שהשרת לא ענה: ${names(by("stale"))}`);
  if (twins.length) lines.push(`- מצבים שנראים זהים, אז אולי ההכנה שלהם כבר לא עובדת: ${twins.join(", ")}`);
  return lines.join("\n") + "\n";
}

/** Pairs of states that came out as the same picture at one width. */
export function sameLooking(shots) {
  const first = new Map();
  const out = [];
  for (const s of shots.filter((x) => x.whole)) {
    const key = `${s.width} ${s.whole}`;
    if (first.has(key)) out.push(`${first.get(key)} = ${s.name} (${s.width})`);
    else first.set(key, s.name);
  }
  return out;
}

/** One answer per address, so both builds draw the same data; a failed one is asked again. */
export function answerOnce(ask) {
  const kept = new Map();
  return (key) => {
    if (!kept.has(key)) {
      const asked = ask(key);
      const forget = () => kept.get(key) === asked && kept.delete(key);
      kept.set(key, asked);
      asked.then(({ status }) => (status === 429 || status >= 500) && forget(), forget);
    }
    return kept.get(key);
  };
}

/**
 * Where picture `a` differs from `b` (RGBA rows, same width): null when nowhere.
 * Matched from the bottom up too, so a new row does not mark all that it pushed down.
 * Self-contained: it is also sent to the browser as text.
 */
export function changedRows(a, b, noise) {
  const rowDiff = (ya, yb) => {
    let n = 0;
    for (let x = 0, i = ya * a.w * 4, j = yb * a.w * 4; x < a.w; x++, i += 4, j += 4) {
      if (Math.max(Math.abs(a.d[i] - b.d[j]), Math.abs(a.d[i + 1] - b.d[j + 1]), Math.abs(a.d[i + 2] - b.d[j + 2])) > noise) n++;
    }
    return n;
  };
  const least = Math.min(a.h, b.h);
  if (a.h === b.h) {
    let total = 0;
    for (let y = 0; y < a.h; y++) total += rowDiff(y, y);
    if (total < 20) return null;
  }
  let top = 0;
  while (top < least && rowDiff(top, top) === 0) top++;
  let tail = 0;
  while (tail < least - top && rowDiff(a.h - 1 - tail, b.h - 1 - tail) === 0) tail++;
  return { top, bottom: a.h - tail, removed: Math.max(0, b.h - a.h) };
}

// ── drawing ───────────────────────────────────────────────────────────────

/** Runs in a blank page: where two PNGs differ, and the head picture cut to it. */
async function compareInPage({ head, base, scale, noise }) {
  const load = async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return { c, w: c.width, h: c.height, d: g.getImageData(0, 0, c.width, c.height).data };
  };
  const a = await load(head);
  let [top, bottom, removed] = [0, a.h, 0];
  if (base) {
    const b = await load(base);
    if (a.w === b.w) {
      const rows = window.changedRows(a, b, noise);
      if (!rows) return null;
      // What touches the change belongs to it: a removed row leaves only the new gap.
      const near = 40 * scale;
      [top, bottom, removed] = [Math.max(0, rows.top - near), Math.min(a.h, rows.bottom + near), rows.removed];
    }
  }
  const room = 120 * scale;
  let from = Math.max(0, top - room);
  const to = Math.min(a.h, Math.max(bottom + room, from + 700 * scale));
  from = Math.max(0, Math.min(from, to - 700 * scale));
  const cut = document.createElement("canvas");
  [cut.width, cut.height] = [a.w, to - from];
  cut.getContext("2d").drawImage(a.c, 0, -from);
  // In pixels of the picture that is written, which is what its reader sees.
  return { height: to - from, top: top - from, bottom: bottom - from, removed, jpeg: cut.toDataURL("image/jpeg", 0.8).split(",")[1] };
}

export async function steady(page) {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await page.evaluate(async () => {
    for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 60; y += innerHeight * 0.8, n++) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    scrollTo(0, 0);
    await document.fonts.ready;
  });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 8000 }).catch(() => {});
  let last = null;
  for (let i = 0; i < 6; i++) {
    const shot = await page.screenshot({ fullPage: true, animations: "disabled" });
    if (last && last.equals(shot)) return shot;
    last = shot;
    await page.waitForTimeout(400);
  }
  return last;
}

async function capture(names) {
  const OUT = path.resolve(process.env.OUT_DIR || "pr-screenshots");
  const { HEAD_URL, BASE_URL: OLD_URL = "", STATES_API } = process.env;
  const front = process.env.FRONTEND_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend");
  // Read, then taken out of the environment, before any code of the PR loads.
  const secrets = {};
  for (const { secretName } of Object.values(SCREENS)) {
    secrets[secretName] = process.env[secretName] || "";
    delete process.env[secretName];
  }
  const { chromium, request, webkit } = createRequire(path.join(front, "package.json"))("@playwright/test");
  mkdirSync(OUT, { recursive: true });
  const now = new Date();
  // A sandbox run needs the bypass header; the CI reaches the server directly. It goes on this
  // API client only, never on a browser, which would hand it to every host a page loads (MEH-3607).
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {};
  const desk = await chromium.launch({ args: ["--ssl-version-max=tls1.2", "--disable-best-effort-tasks"] }); // MEH-4854: see chromiumLaunch in frontend/playwright.config.ts
  const phone = await webkit.launch().catch((e) => {
    console.log(`screen-states: WebKit unavailable (${e.message.split("\n")[0]}), the phone pictures use Chromium`);
    return chromium.launch({ args: ["--disable-best-effort-tasks"] });
  });
  const widths = [
    { width: 390, browser: phone, scale: 2, options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { width: 1280, browser: desk, scale: 1, options: { viewport: { width: 1280, height: 800 } } },
  ];
  const blank = await (await desk.newContext()).newPage();
  await blank.addScriptTag({ content: `window.changedRows = ${changedRows}` });
  const all = [];

  for (const screenName of names) {
    const screen = SCREENS[screenName];
    const up = await request.newContext({ baseURL: STATES_API, extraHTTPHeaders: bypass });
    const login = await up.post(`${STATES_API}/auth/login`, { data: { email: screen.email, password: secrets[screen.secretName] }, failOnStatusCode: false });
    if (!login.ok()) throw new Error(`the demo login for ${screenName} answered HTTP ${login.status()}`);
    const { access_token: token } = await login.json();
    const answer = answerOnce((key) => up.get(`${STATES_API}${key}`, { headers: { authorization: `Bearer ${token}` }, failOnStatusCode: false })
      .then(async (r) => ({ status: r.status(), body: await r.text() })));

    const shoot = async (origin, w, state) => {
      let unserved = null;
      const asked = new Set();
      const left = LAST_SECONDS * 1000 - (Date.now() - now);
      if (left <= 0) return { late: true };
      const context = await w.browser.newContext({ locale: "he-IL", timezoneId: "Asia/Jerusalem", reducedMotion: "reduce", serviceWorkers: "block", ...w.options });
      let gaveUp = false;
      // Closing the page is what ends a script that never answers.
      const limit = setTimeout(() => { gaveUp = true; context.close().catch(() => {}); }, Math.min(left, PICTURE_SECONDS * 1000));
      try {
        await context.addInitScript((t) => {
          if (window.top !== window) return;
          localStorage.setItem("token", t);
          localStorage.setItem("cookieConsent", "essential");
        }, token);
        await context.route((u) => u.origin === origin && u.pathname.startsWith("/api/"), async (route) => {
          const u = new URL(route.request().url());
          const api = u.pathname.slice("/api".length);
          const reply = (status, body) => route.fulfill({ status, contentType: "application/json", body }).catch(() => {});
          if (route.request().method() !== "GET") return reply(200, api === "/auth/refresh" ? JSON.stringify({ access_token: token }) : "{}");
          asked.add(api);
          try {
            const { status, body } = await answer(api + u.search);
            if (status !== 200 && screen.needs.includes(api)) unserved = `${api} answered HTTP ${status}`;
            if (status !== 200) return reply(status, body);
            return reply(200, JSON.stringify(screen.patch(api, JSON.parse(body), state)));
          } catch (e) {
            if (screen.needs.includes(api)) unserved = `${api}: ${e.message.split("\n")[0]}`;
            return route.abort().catch(() => {});
          }
        });
        const page = await context.newPage();
        await page.clock.setFixedTime(now);
        await page.goto(origin + screen.route, { waitUntil: "load", timeout: 60000 });
        await page.locator(screen.ready).first().waitFor({ timeout: 20000 });
        const png = await steady(page);
        // A state is written into these answers: one the page did not ask for is not in the picture.
        unserved ||= screen.needs.filter((api) => !asked.has(api)).map((api) => `${api} was never asked for`)[0] || null;
        return unserved ? { unserved, error: unserved } : { png };
      } catch (e) {
        if (gaveUp && left < PICTURE_SECONDS * 1000) return { late: true };
        if (gaveUp && !unserved) return { unserved, error: `the page did not settle in ${PICTURE_SECONDS} seconds` };
        return { unserved, error: unserved || e.message.split("\n")[0].slice(0, 200) };
      } finally {
        clearTimeout(limit);
        await context.close().catch(() => {});
      }
    };

    const one = async (w, [name, state]) => {
      const late = { screen: screenName, route: screen.route, name, width: w.width, head: null, base: null, compared: Boolean(OLD_URL), diff: false, late: true };
      const timeLeft = () => Date.now() - now <= DRAW_SECONDS * 1000;
      if (!timeLeft()) return late;
      const pair = async () => {
        const head = await shoot(HEAD_URL, w, state);
        const base = OLD_URL ? await shoot(OLD_URL, w, state) : {};
        const cut = head.png
          ? await blank.evaluate(compareInPage, { head: head.png.toString("base64"), base: base.png?.toString("base64") || null, scale: w.scale, noise: NOISE })
          : null;
        return { head, base, cut };
      };
      let got = await pair();
      // A late photo or a slow answer is not a change: what differs is drawn again.
      if (timeLeft() && (got.cut || got.head.error || got.base.error)) got = await pair();
      if (got.head.late || got.base.late) return late;
      const { head, base, cut } = got;
      const shot = {
        screen: screenName, route: screen.route, name, width: w.width, browser: w.browser.browserType().name(), height: w.options.viewport.height,
        head: head.error || null, base: base.error || null, compared: Boolean(OLD_URL), diff: Boolean(cut),
        unserved: Boolean(head.unserved || base.unserved),
        whole: head.png ? createHash("sha1").update(head.png).digest("hex") : null,
        digest: cut ? createHash("sha1").update(cut.jpeg).digest("hex") : null,
        area: cut && { height: cut.height, top: cut.top, bottom: cut.bottom, removed: cut.removed },
      };
      if (cut) shot.jpeg = cut.jpeg;
      return shot;
    };

    for (const w of widths) {
      const queue = Object.entries(screen.states).map((s, i) => [i, s]);
      const done = [];
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let job; (job = queue.shift()); ) done[job[0]] = await one(w, job[1]);
      }));
      all.push(...done);
    }
  }
  await Promise.all([desk.close(), phone.close()]);

  const file = path.join(OUT, "manifest.json");
  const manifest = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  // A state's phone and desktop side by side, so the cap never leaves one width unread.
  const states = [...new Set(all.map((s) => `${s.screen} ${s.name}`))];
  const sides = states.flatMap((key) => all.filter((s) => `${s.screen} ${s.name}` === key));
  const decided = decide(sides).map(({ jpeg, ...s }) => {
    if (s.result !== "read" && s.result !== "broken") return s;
    const name = `${s.screen}-${s.name}-${s.width}.jpg`;
    if (s.result === "read") writeFileSync(path.join(OUT, name), Buffer.from(jpeg, "base64"));
    manifest.push({
      route: s.route, state: `business state: ${s.name}`, status: null, final_route: null, browser: s.browser,
      viewport: { width: s.width, height: s.height }, file: s.result === "read" ? name : null, problems: null,
      error: s.head, business_state: { area: s.area, compared: !s.base },
    });
    return { ...s, file: name };
  });
  if (manifest.length) writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(path.join(OUT, "states.json"), JSON.stringify(decided, null, 2) + "\n");
  const text = report(decided, { compared: Boolean(OLD_URL), twins: sameLooking(decided) });
  writeFileSync(path.join(OUT, "states.md"), text);
  console.log(text);
  for (const s of decided) if (s.head || s.base) console.log(`${s.name} ${s.width}: head ${s.head || "ok"} · base ${s.base || "ok"}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = (v) => (v || "").split(/\s+/).filter(Boolean);
  if (process.argv[2] === "select") {
    const base = process.env.BASE_MESSAGES;
    console.log(`states=${touched({
      repo: path.resolve(process.env.REPO || "."),
      changed: list(process.env.CHANGED_FILES),
      pages: list(process.env.PAGES),
      baseMessages: base && existsSync(base) ? readFileSync(base, "utf8") : null,
    }).join(" ")}`);
  } else if (process.argv[2] === "capture" && process.argv.length > 3) {
    await capture(process.argv.slice(3));
  } else {
    console.error("usage: screen-states.mjs select | capture <screen>…");
    process.exit(2);
  }
}
