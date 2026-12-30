import fs from "fs";
import path from "path";
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import he from "../../messages/he.json";
import { discoveryChecks, repeatedCardChecks, repeatedFactChecks } from "../_screen-checks.mjs";
import { readList } from "./_list-read";

/**
 * MEH-4451 — a sentence of ours is said once on a page, not on every row.
 *
 * WHAT THE REST OF THE SUITE CANNOT SEE. Every string in he.json can be fine
 * on its own and still repeat on screen: a hint rendered inside a .map() shows
 * once per row («מופיע בדף החוויה כשנשארו 3 מקומות או פחות» under every
 * experience, «מה הוא יכול לעשות» under every connected AI assistant). A text
 * linter (Vale, the brand-lexicon guard, scripts/checks/copy-repeat-guard.sh)
 * reads strings, not pages, so only a rendered page shows it.
 *
 * HOW. Open the page as its real user, wait until the text has been still for
 * STILL_FRAMES frames, then count every painted text block whose whole text is
 * one of OUR plain strings (a he.json value with no placeholder, at least
 * MIN_CHARS long). A block that appears MAX_TIMES or more is a repeat. Data
 * (business names, reviews, category chips) is never one of our plain strings,
 * so it cannot trip this; field labels (<label>, <legend>) are skipped, since a
 * label sits next to every field by design. A button or link that a list draws
 * once in each row is that row's own action («תזכורת תשלום בוואטסאפ» on every
 * unpaid order), so the rows of <main> count once for it; a second one inside a
 * row still adds up. A sentence on every row is still a repeat.
 *
 * CONTROL. Before trusting a green, the first test injects one of our strings
 * MAX_TIMES times into a real page and requires the collector to report it.
 * If the collector were dead, that test goes red and every green is void.
 *
 * A NUMBER SAID TWICE («3 יישובים» in a row's summary and in its button) is
 * the other half, at the end of this file: repeatedFactChecks, on a phone and
 * on a desktop, since the desktop is where a closed row's summary meets its
 * open details (MEH-4467, Sapir 26/12).
 *
 * A TAB'S NAME AGAIN AS THE HEADING UNDER IT («מוצרים», 28/12): discoveryChecks
 * finds it; the last test here blocks on it, at the three widths of a page.
 *
 * ONE BUSINESS IN TWO ROWS, OR ONE SHORT LINE ON EVERY SMALL CARD (the empty
 * cart, Sapir 29/12): repeatedCardChecks, on the pages that draw such rows. A
 * row appears only from three businesses up, so a page can pass because it had
 * none: the cart test brings its own three and requires the row to be there.
 *
 * NOT COVERED: a repeat shorter than MIN_CHARS outside a row of small cards and
 * with no number in it, a sentence said twice (not three times), pages
 * outside PAGES, text inside a closed card of an edit group, and the same
 * words reached through two different keys.
 * The heading-vs-intro and in-sentence repeats are the static guard's job.
 */

const MIN_CHARS = 20;
const MAX_TIMES = 3;
const STILL_FRAMES = 30;
const MAX_FRAMES = 900;

/** Known repeats, reviewed. Only shrinks. key → why it stays for now. */
const KNOWN: Record<string, string> = {};

function plainStrings(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === "string") {
      const v = node.trim();
      if (v.length >= MIN_CHARS && !/[{}<>]/.test(v) && /[א-ת]/.test(v)) out.set(v, prefix);
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : k);
    }
  };
  walk(he, "");
  return out;
}
const OURS = plainStrings();

async function textStill(page: Page): Promise<void> {
  await page.evaluate(
    ([still, max]) =>
      new Promise<void>((resolve) => {
        let last = -1;
        let same = 0;
        let n = 0;
        const tick = () => {
          const len = document.body.innerText.length;
          same = len === last ? same + 1 : 0;
          last = len;
          if (same >= still || ++n >= max) return resolve();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    [STILL_FRAMES, MAX_FRAMES],
  );
}

/** Every painted block's text → how many times it appears. */
async function blockCounts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const seen = new Set<Element>();
    const counts: Record<string, number> = {};
    const rowActions = new Map<Element, Record<string, number>>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent?.trim()) continue;
      let el = node.parentElement;
      while (el && el !== document.body && getComputedStyle(el).display.startsWith("inline")) el = el.parentElement;
      if (!(el instanceof HTMLElement) || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("label, legend, option, script, style, noscript, [aria-hidden='true']")) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const text = el.innerText.replace(/\s+/g, " ").trim();
      if (!text) continue;
      // An inline button's block is its parent, so look inside `el` too.
      const action = el.closest("button, a[href]") ?? el.querySelector<HTMLElement>("button, a[href]");
      const isAction = action instanceof HTMLElement && action.innerText.replace(/\s+/g, " ").trim() === text;
      const row = isAction ? action.closest("main li") : null;
      if (!row) {
        counts[text] = (counts[text] ?? 0) + 1;
        continue;
      }
      const own = rowActions.get(row) ?? {};
      own[text] = (own[text] ?? 0) + 1;
      rowActions.set(row, own);
    }
    // All rows together say it once; every extra time inside a row adds one.
    const fromRows: Record<string, number> = {};
    for (const own of rowActions.values())
      for (const [text, n] of Object.entries(own)) fromRows[text] = (fromRows[text] ?? 1) + n - 1;
    for (const [text, n] of Object.entries(fromRows)) counts[text] = (counts[text] ?? 0) + n;
    return counts;
  });
}

function repeats(counts: Record<string, number>): string[] {
  return Object.entries(counts)
    .filter(([text, n]) => n >= MAX_TIMES && OURS.has(text) && !(OURS.get(text)! in KNOWN))
    .map(([text, n]) => `${n}× ${OURS.get(text)} «${text}»`);
}

async function open(page: Page, route: string): Promise<void> {
  await page.goto(route);
  await expect(page).not.toHaveURL(/\/login(\/|$|\?)/);
  // An edit group (?group=…) keeps the page's h1 in the DOM, hidden: wait for a heading she can see,
  // inside <main>: the footer has headings of its own on a page that never loaded.
  await expect(page.locator("main").locator("h1, h2").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await textStill(page);
}

test.describe("repeated copy — control (MEH-4451)", () => {
  test("the collector reports one of our strings injected three times", async ({ page }) => {
    const [sample] = OURS.keys();
    await open(page, "/about");
    await page.evaluate(
      ([text, times]) => {
        for (let i = 0; i < times; i++) {
          const p = document.createElement("p");
          p.textContent = text;
          document.body.appendChild(p);
        }
      },
      [sample, MAX_TIMES] as const,
    );
    expect(repeats(await blockCounts(page)).join("\n")).toContain(OURS.get(sample)!);
  });

  for (const [what, tag, perRow, reported] of [
    ["a button once in each row is not a repeat", "button", 1, false],
    ["a sentence once in each row is a repeat", "p", 1, true],
    ["a link once in each row is not a repeat", "a", 1, false],
    ["a button twice in each row is a repeat", "button", 2, true],
  ] as const) {
    test(what, async ({ page }) => {
      const [sample] = OURS.keys();
      await open(page, "/about");
      await page.evaluate(
        ([text, name, each, rows]) => {
          const list = document.createElement("ul");
          for (let i = 0; i < rows; i++) {
            const row = document.createElement("li");
            for (let k = 0; k < each; k++) {
              // Flex, as on the order card: the button is its own block there.
              const box = document.createElement("div");
              if (name === "button") box.style.display = "flex";
              const said = document.createElement(name);
              said.textContent = text;
              if (said instanceof HTMLAnchorElement) said.href = "/about";
              box.appendChild(said);
              row.appendChild(box);
            }
            list.appendChild(row);
          }
          document.querySelector("main")!.appendChild(list);
        },
        [sample, tag, perRow, MAX_TIMES] as const,
      );
      const found = repeats(await blockCounts(page)).filter((line) => line.includes(OURS.get(sample)!));
      expect(found).toHaveLength(reported ? 1 : 0);
    });
  }
});

const PASSWORD_ENV = { producer: "DEMO_OWNER_PASSWORD", admin: "DEMO_ADMIN_PASSWORD" } as const;

const PAGES = {
  anon: ["/", "/events", "/experiences", "/group-buys", "/producers", "/about", "/join", "/cart", "/favorites"],
  producer: [
    "/producer/dashboard",
    "/producer/dashboard/orders",
    "/producer/dashboard/experiences",
    "/producer/dashboard/events",
    "/producer/dashboard/group-buys",
    "/producer/dashboard/tools",
    "/producer/dashboard/insights",
    "/producer/dashboard/rescue/schedule",
    "/producer/dashboard/edit?group=profile",
    "/producer/dashboard/edit?group=contact",
    "/producer/dashboard/edit?group=location",
    "/producer/dashboard/edit?group=trust",
    "/producer/dashboard/edit?group=products",
    "/settings",
  ],
  admin: ["/admin", "/admin/producers", "/admin/settings"],
} as const;

for (const role of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  test.describe(`repeated copy — ${role} (MEH-4451)`, () => {
    if (role !== "anon") {
      // REUSES: flows/12-axe-a11y.spec.ts (MEH-3539) — skip only when the
      // fixture is missing AND the password is unset; a set password with a
      // missing fixture still fails loud.
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the login fixture and env, not on the page under test
      test.skip(
        !fs.existsSync(path.join(__dirname, "..", ".auth", `${role}.json`)) && !process.env[PASSWORD_ENV[role]],
        `no e2e/.auth/${role}.json and ${PASSWORD_ENV[role]} is unset`,
      );
      test.use({ storageState: `e2e/.auth/${role}.json` });
    }
    for (const route of PAGES[role]) {
      test(route, async ({ page }) => {
        await open(page, route);
        // The error boundary also has a heading, so open() alone would pass on
        // a crashed page and measure nothing.
        await expect(page.getByText(he.errors.boundary.heading), `${route} crashed`).toHaveCount(0);
        expect(repeats(await blockCounts(page)), `our text repeated on ${route}`).toEqual([]);
      });
    }
  });
}

// The seeded businesses with a list of towns, a nationwide delivery and
// several pickup points, and one page of every other public kind.
const FACT_PAGES = ["/ruach-hasadeh", "/demo-delivery-pickup", "/", "/producers", "/events", "/group-buys"];

for (const [device, width, height] of [["phone", 390, 844], ["desktop", 1280, 900]] as const) {
  test.describe(`a number said once — ${device} (MEH-4467)`, () => {
    test.use({ viewport: { width, height } });
    for (const route of FACT_PAGES) {
      test(route, async ({ page }) => {
        // The cookie bar covers the rows this test taps on a phone.
        await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
        await open(page, route);
        await expect(page.getByText(he.errors.boundary.heading), `${route} crashed`).toHaveCount(0);
        // On a phone the rows are closed: open them, that is where both lines meet.
        // An opened row leaves this list, so the first closed one is always next.
        const closed = page.locator('[data-testid^="info-"][data-testid$="-toggle"][aria-expanded="false"]').filter({ visible: true });
        for (let left = await closed.count(); left > 0; left -= 1) {
          await closed.first().click();
          await expect(closed).toHaveCount(left - 1);
        }
        const r = await repeatedFactChecks(page);
        expect(r.metrics.blocks, "no text was read").toBeGreaterThan(0);
        expect(r.out.map((f) => f.detail), `the same number twice on ${route}`).toEqual([]);
      });
    }
  });
}

for (const [device, width, height] of [["phone", 390, 844], ["tablet", 768, 1024], ["desktop", 1280, 900]] as const) {
  test.describe(`a tab's name is not the heading under it — ${device} (MEH-4467)`, () => {
    test.use({ viewport: { width, height } });
    for (const route of ["/ruach-hasadeh", "/demo-delivery-pickup"]) {
      test(route, async ({ page }) => {
        await open(page, route);
        // The tab row is what the check reads: without it a green says nothing.
        await expect(page.getByTestId("section-nav-row"), `no tab row on ${route}`).toBeVisible();
        const said = (await discoveryChecks(page)).out.filter((f) => f.checkName === "Tab name repeated as heading");
        expect(said.map((f) => f.detail), `a tab's name twice on ${route}`).toEqual([]);
      });
    }
  });
}

const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(process.env.E2E_API_URL || "http://localhost:8000");
const CARD_PAGES = ["/cart", "/", "/events", "/experiences", "/group-buys", "/favorites"];

for (const [device, width, height] of [["phone", 390, 844], ["desktop", 1280, 900]] as const) {
  test.describe(`a business once on a page — ${device} (MEH-4467)`, () => {
    test.use({ viewport: { width, height } });
    // The first three order businesses are the row on /cart, so a visitor who
    // opened them last had the same three cards twice.
    for (const [seen, left, pick] of [
      ["the ones that take orders", 0, (order: string[]) => order.slice(0, 3)],
      ["some of them and others", 3, (order: string[], others: string[]) => [...order.slice(0, 2), ...others.slice(0, 3)]],
    ] as const) {
      test(`an empty cart after visiting ${seen}`, async ({ page, request }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page: staging has no three businesses that take orders
        test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL): staging has fewer than three businesses that take orders");
        const read = async (url: string) => ((await (await readList(request, url)).json()) as { id: string }[]).map((p) => String(p.id));
        const order = await read("/api/producers?site_orders=true&limit=12");
        const others = (await read("/api/producers")).filter((id) => !order.includes(id));
        expect(order.length, "the seed must have three businesses that take orders").toBeGreaterThanOrEqual(3);
        expect(others.length, "and three that do not").toBeGreaterThanOrEqual(3);
        const ids = pick(order, others);
        await page.addInitScript((viewed) => {
          localStorage.setItem("cookieConsent", "essential");
          localStorage.setItem("recently_viewed", JSON.stringify(viewed.map((id) => ({ id, viewedAt: Date.now() }))));
        }, ids);
        await open(page, "/cart");
        await expect(page.getByTestId("empty-page-strip-card"), "the row of businesses that take orders").toHaveCount(3);
        await expect(page.getByTestId("recent-strip-loading")).toHaveCount(0);
        expect((await repeatedCardChecks(page)).out.map((f) => f.detail)).toEqual([]);
        await expect(page.getByTestId("recent-strip-card"), "«צפית לאחרונה»: what is left, from three up").toHaveCount(left);
      });
    }

    for (const route of CARD_PAGES) {
      test(route, async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
        await open(page, route);
        await expect(page.getByText(he.errors.boundary.heading), `${route} crashed`).toHaveCount(0);
        expect((await repeatedCardChecks(page)).out.map((f) => f.detail), `a repeat on ${route}`).toEqual([]);
      });
    }
  });
}
