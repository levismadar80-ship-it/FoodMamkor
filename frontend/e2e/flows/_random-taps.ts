import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import path from "node:path";
import type { Page, Request, Route } from "@playwright/test";
import { fingerDrag } from "./_real-touch";
import { loadGuardFailures, type LoadGuardState } from "./_load-guard";

/**
 * Module:   _random-taps
 * Purpose:  A «monkey»: random real touch taps, double taps, thumb drags,
 *           typing and Back on a page, looking for what no written journey
 *           presses: a crash, an error screen, a page that stops answering.
 * Touches:  the page, and one context route: every /api write and every
 *           document outside the site is answered here, so nothing a random
 *           tap sends reaches a backend (nightly runs talk to staging).
 * Does NOT: judge layout or copy (71, 78), or decide which console errors
 *           count: that is `_load-guard.ts`, one owner.
 * Replay:   the same seed on the same page makes the same choices. Every
 *           problem carries the seed and the steps that led to it.
 * Why not gremlins.js (the card's first idea, MEH-4300): its last release is
 *           July 2020, and it makes its events with `dispatchEvent`, which the
 *           browser does not treat as a finger: no scroll, no focus, no tap
 *           on what really lies on top. Playwright's touchscreen does.
 * History:  MEH-4300 (creation).
 */

export type Walk = { steps: string[]; acted: number; writes: string[]; problems: string[] };

/** Between two steps, about a quick finger. */
const STEP_PAUSE_MS = 120;
/** A page that answers neither the finger nor a one-line question, each for
 *  this long, is frozen. Two chances: a document still arriving on a busy
 *  machine held one of them for 10 s (measured 23/12), a hung page holds both. */
const FROZEN_MS = 6_000;
const TYPED = ["שלום", "0", "-1", "a@b", "🙂🙂🙂", "<b>x</b>", "'; --", " ", "9".repeat(40), "אבג ".repeat(60)];

const APP_FILE = (...parts: string[]) => fs.readFileSync(path.join(__dirname, "..", "..", ...parts), "utf8");

const GLOBAL_ERROR_TITLES = [...APP_FILE("app", "global-error.js").matchAll(/^\s*heading: "([^"]+)"/gm)].map((m) => m[1]);
if (GLOBAL_ERROR_TITLES.length !== 2) throw new Error("app/global-error.js: a heading in Hebrew and one in English were not found");

/** The crash screens' titles: app/[locale]/error.js in both languages, and
 *  app/global-error.js, which types its own, one per language. All are read from the
 *  source: a copy here went stale when the wording changed. The two
 *  screens may say the same words, so each title is kept once. */
export const ERROR_TITLES: string[] = [...new Set([
  ...["he", "en"].map((l) => JSON.parse(APP_FILE("messages", `${l}.json`)).errors.boundary.heading as string),
  ...GLOBAL_ERROR_TITLES,
])];

/** mulberry32 over an FNV-1a hash of the seed text: small, and the same everywhere. */
export function seededRandom(seed: string): () => number {
  let a = 2166136261;
  for (const ch of seed) a = Math.imul(a ^ ch.codePointAt(0)!, 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A page of its own, not an iframe or a file. A new tab's first request has no frame yet. */
function isWholePage(req: Request): boolean {
  if (!req.isNavigationRequest()) return false;
  try {
    return req.frame().parentFrame() === null;
  } catch {
    return true;
  }
}

/**
 * Nothing leaves: a write gets a 503 (which is also a case the page must
 * survive), a document off the site gets a 204 (the browser stays where it
 * is), and a new tab is closed. The token refresh goes through: without it a
 * signed-in walk would end on /login.
 */
async function keepInside(page: Page, origin: string): Promise<string[]> {
  const writes: string[] = [];
  const context = page.context();
  context.on("page", (p) => void p.close().catch(() => {}));
  const answer = async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin && isWholePage(req)) return route.fulfill({ status: 204 });
    const write = url.pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method());
    if (!write || url.pathname === "/api/auth/refresh") return route.fallback();
    writes.push(`${req.method()} ${url.pathname}`);
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "השירות אינו זמין כרגע" }) });
  };
  // On the page as well: page routes win over context ones (signInAs has one
  // that fails the test on any write).
  await context.route(/^https?:/, answer);
  await page.route(/^https?:/, answer);
  return writes;
}

/** The centre of a random control whose centre is on screen, or null. */
async function randomControl(page: Page, r: number) {
  return page.evaluate((rand) => {
    const list = [...document.querySelectorAll("a[href], button, input, select, textarea, summary, [role=button], [role=tab], [role=radio], [role=switch]")]
      .map((el) => ({ el, b: el.getBoundingClientRect() }))
      .filter(({ b }) => b.width > 0 && b.height > 0)
      .map(({ el, b }) => ({ el, x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }))
      .filter(({ el, x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return !!hit && (el.contains(hit) || hit.contains(el));
      });
    const pick = list[Math.floor(rand * list.length)];
    if (!pick) return null;
    const words = (pick.el.getAttribute("data-testid") || pick.el.getAttribute("aria-label") || pick.el.textContent || "").trim().replace(/\s+/g, " ");
    return { x: pick.x, y: pick.y, name: `${pick.el.tagName.toLowerCase()}[${words.slice(0, 30)}]` };
  }, r);
}

/** One random action; returns what it did, for the replay log. */
async function act(page: Page, random: () => number): Promise<string> {
  const { width, height } = page.viewportSize()!;
  const kind = random();
  const [a, b] = [random(), random()];
  const spot = { x: Math.round(a * (width - 2)) + 1, y: Math.round(b * (height - 2)) + 1 };
  if (kind < 0.6) {
    const c = await randomControl(page, a);
    const at = c ?? { ...spot, name: "empty screen" };
    await page.touchscreen.tap(at.x, at.y);
    if (b < 0.25) await page.touchscreen.tap(at.x, at.y);
    return `${b < 0.25 ? "double tap" : "tap"} ${at.name} (${at.x}, ${at.y})`;
  }
  if (kind < 0.7) {
    await page.touchscreen.tap(spot.x, spot.y);
    return `tap (${spot.x}, ${spot.y})`;
  }
  if (kind < 0.88) {
    const dy = b < 0.7 ? -300 : 300;
    await fingerDrag(page, { x: spot.x, y: Math.round(height / 2) - dy / 2 }, dy);
    return `drag ${dy}`;
  }
  if (kind < 0.95) {
    const words = TYPED[Math.floor(a * TYPED.length)];
    await page.keyboard.insertText(words);
    return `type ${JSON.stringify(words.slice(0, 20))}`;
  }
  // Only within the site. Two entries are kept in hand: the empty tab before
  // the walk is not the site, and closing a sheet can go back by itself.
  const depth = await page.evaluate(() => (window as unknown as { navigation?: { currentEntry: { index: number } } }).navigation?.currentEntry.index ?? 0);
  if (depth < 2) return "back (nowhere to go)";
  await page.goBack({ waitUntil: "commit", timeout: 5_000 }).catch(() => null);
  return "back";
}

const FROZEN = `frozen: no answer for ${(2 * FROZEN_MS) / 1000} s`;

/** `work`, or FROZEN when the page holds it longer than FROZEN_MS. */
function unlessFrozen(work: Promise<string>): Promise<string> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve(FROZEN), FROZEN_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** "ok", or what is wrong with the page a person would now be looking at. */
async function health(page: Page): Promise<string> {
  const read = page
    .evaluate((titles) => {
      const failed = [...document.querySelectorAll("h1")].some((h) => titles.some((t) => h.textContent?.trim().startsWith(t)));
      if (failed) return "error screen";
      const empty = (document.body?.innerText ?? "").trim().length === 0;
      return empty && document.readyState === "complete" ? "blank page" : "ok";
    }, ERROR_TITLES)
    // The page is between two documents: not a verdict either way.
    .catch(() => "ok");
  return unlessFrozen(read);
}

/**
 * Marks a document whose Back was pressed before React took it over. Next
 * 16.5 then hydrates the old HTML with the new address, React throws #418,
 * and Next's own `hasMissedTraversal` (client/components/app-router.js) goes
 * to the right page. Measured 23/12 with slowed chunks: #418 in 3 of 3, the
 * right page in 3 of 3. Nothing on our side draws it wrong, so a hydration
 * report from such a document, once, is not a find.
 *
 * Returns a filter for the guard's hydration reports. The guard keeps every
 * error of the walk and lists them in order, so an excused one is remembered
 * by its place: it stays excused on the next page, and a new one is judged
 * by itself.
 */
async function excuseEarlyBack(page: Page, hydrationReports: () => string[]) {
  const MARK = "random-taps: early back";
  let early = false;
  let excused = 0;
  const settle = () => {
    const n = hydrationReports().length;
    if (early && n > excused) {
      excused = n;
      early = false;
    }
  };
  page.on("console", (m) => {
    if (m.text() === MARK) early = true;
  });
  // The document that had the early Back is being left: judge what it threw.
  page.on("request", (r) => {
    if (!r.isNavigationRequest() || r.frame() !== page.mainFrame()) return;
    settle();
    early = false;
  });
  await page.addInitScript((mark) => {
    window.addEventListener("popstate", () => {
      const reactOwns = Object.keys(document).some((k) => k.startsWith("__reactContainer$"));
      if (!reactOwns) console.debug(mark);
    }, true);
  }, MARK);
  return () => {
    settle();
    return hydrationReports().slice(excused);
  };
}

/**
 * `rounds` walks of `perRound` steps, each from `path`. Stops at the first
 * step after which the page is broken. `guard` is the load guard's own state,
 * so a page error is judged by its rules and named with the step it followed.
 */
export async function randomWalk(
  page: Page,
  o: { path: string; seed: string; rounds: number; perRound: number; origin: string; guard: LoadGuardState; browserName: string },
): Promise<Walk> {
  const random = seededRandom(o.seed);
  // A 429 is the API's limit per address: ten walks from one machine reach
  // it, a person does not.
  const reported = () => loadGuardFailures(o.guard, { browserName: o.browserName, navigated: true, cls: false }).filter((e) => !/\bstatus code 429\b/.test(e));
  const isHydration = (e: string) => e.startsWith("hydration mismatch");
  const newHydration = await excuseEarlyBack(page, () => reported().filter(isHydration));
  // Reads of a dead tab only fail, and a failed read is no verdict (health).
  let crashed = false;
  page.on("crash", () => { crashed = true; });
  const walk: Walk = { steps: [], acted: 0, writes: await keepInside(page, o.origin), problems: [] };
  for (let round = 0; round < o.rounds; round += 1) {
    await page.goto(o.origin);
    await page.goto(o.path);
    walk.steps.push(`open ${o.path}`);
    for (let i = 0; i < o.perRound; i += 1) {
      // A tap can replace the document under the next read; that step is
      // logged as lost, and `acted` counts only the ones that happened.
      const did = await unlessFrozen(act(page, random).catch((e: Error) => `lost (${e.message.split("\n")[0].slice(0, 80)})`));
      walk.steps.push(did === FROZEN ? "lost (no answer yet)" : did);
      if (did !== FROZEN && !did.startsWith("lost")) walk.acted += 1;
      // Not page.waitForTimeout: under a trace (CI's first attempt) that takes a
      // snapshot, which waits for a frozen page to come back and hides the freeze.
      await sleep(STEP_PAUSE_MS);
      const state = crashed ? "the tab crashed" : await health(page);
      const errors = [...newHydration(), ...reported().filter((e) => !isHydration(e))];
      if (state === "ok" && errors.length === 0) continue;
      walk.problems = [...(state === "ok" ? [] : [state]), ...errors].map(
        (p) => `${p}\n  on ${page.url()}, seed «${o.seed}», after:\n  ${walk.steps.slice(-6).join("\n  ")}`,
      );
      return walk;
    }
  }
  return walk;
}
