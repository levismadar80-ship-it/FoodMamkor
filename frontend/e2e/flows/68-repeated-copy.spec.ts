import { test, expect, type Page } from "./_cloudinary-stub";
import he from "../../messages/he.json";
import { discoveryChecks, repeatedCardChecks, repeatedFactChecks } from "../_screen-checks.mjs";
import { keepRefreshedSession, notProvisioned, sessionOf } from "./_every-page";
import { readList } from "./_list-read";
import { blockCounts, MAX_TIMES, OURS, repeats, textStill } from "./_repeated-copy";
import { lineChecks } from "../_line-checks.mjs";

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
 * WHERE. 94-every-page-big-text.spec.ts asks it of every page of
 * ../axe-routes.ts (_page-looks.ts), as the role that uses the page; until
 * 29/12/2026 this file held a list of 24. Here: the controls, and the groups of
 * the owner's edit page, which share one address.
 *
 * HOW (_repeated-copy.ts). Open the page as its real user, wait until the text has been still for
 * STILL_FRAMES frames, then count every painted text block whose whole text is
 * one of OUR plain strings (a he.json value with no placeholder, at least
 * MIN_CHARS long). A block that appears MAX_TIMES or more is a repeat. Data
 * (business names, reviews, category chips) is never one of our plain strings,
 * so it cannot trip this; the names of fields and values (<label>, <legend>,
 * <dt>) are skipped, since each sits next to its own field by design. A button or link that a list draws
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
 * The same pages also hold lineChecks (MEH-4821): a « · » a line break left alone,
 * and a card's line that only says its title again.
 *
 * A TAB'S NAME AGAIN AS THE HEADING UNDER IT («מוצרים», 28/12): discoveryChecks
 * finds it; the last test here blocks on it, at the three widths of a page.
 *
 * ONE BUSINESS IN TWO ROWS, OR ONE SHORT LINE ON EVERY SMALL CARD (the empty
 * cart, Sapir 29/12): repeatedCardChecks, on every page (_page-looks.ts). A
 * row appears only from three businesses up, so a page can pass because it had
 * none: the cart test brings its own three and requires the row to be there.
 *
 * A SENTENCE SAID TWICE: 103-every-page-said-twice.spec.ts.
 *
 * NOT COVERED: a repeat shorter than MIN_CHARS outside a row of small cards and
 * with no number in it, text inside a closed card of an edit group, and the same
 * words reached through two different keys.
 * The heading-vs-intro and in-sentence repeats are the static guard's job.
 */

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

/** Screens of one address, which the list of pages opens once (94 reads every page). */
const EDIT_GROUPS = ["profile", "contact", "location", "trust", "products"];

test.describe("repeated copy — the groups of the owner's edit page (MEH-4451)", () => {
  const reason = notProvisioned("producer");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the login fixture and env, not on the page under test
  test.skip(reason !== null, reason ?? "");
  test.use({ storageState: async ({}, use) => use(sessionOf("producer")) });
  for (const group of EDIT_GROUPS) {
    test(group, async ({ page }) => {
      await open(page, `/producer/dashboard/edit?group=${group}`);
      // The error boundary also has a heading, so open() alone would pass on
      // a crashed page and measure nothing.
      await expect(page.getByText(he.errors.boundary.heading), `${group} crashed`).toHaveCount(0);
      expect(repeats(await blockCounts(page)), `our text repeated in ${group}`).toEqual([]);
      await keepRefreshedSession(page, "producer");
    });
  }
});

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
        // MEH-4821: a « · » alone at a row's edge, a card's line that repeats its title.
        const lines = await lineChecks(page);
        expect(lines.metrics.dots + lines.metrics.titles, "no line was read").toBeGreaterThan(0);
        expect(lines.out.map((f) => `${f.checkName}: ${f.detail}`), `an untidy line on ${route}`).toEqual([]);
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
  });
}
