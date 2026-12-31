import { test, expect, type Page, type Locator } from "./_cloudinary-stub";
import { readAllBusinesses, readList } from "./_list-read";

/**
 * Spec:     card-grid-equal-height (MEH-2802)
 * Purpose:  the geometric guard for «Grid card does not fill its cell»
 *           (docs/BUG_PATTERNS.md). A CSS grid stretches every CELL to the
 *           row's height, but a card inside the cell ends where its content
 *           ends unless it fills the cell — so three cards in one row came out
 *           at three heights, the tick and bottom border stopping short, the
 *           chip+price rows on three lines. jsdom has no layout, so only a real
 *           browser can see this; the class half is __tests__/EventEntryRow.test.jsx.
 *
 *           At 1280px on `/`, per visual row of a 3-up grid: the seasonal
 *           ProducerCard grid has equal card height (±1px).
 *
 *           MEH-2859 removed the «אירועים קרובים» case — see the note in the
 *           describe below. The home page no longer renders a 3-up grid of
 *           EventEntryRow compact cards, so that case had no subject left.
 *
 * Skips:    a grid with fewer than 2 cards has nothing to compare, so the test
 *           SKIPS with the reason — never passes. The skip is decided by the
 *           API's answer, not by counting the rendered cards: a guard that
 *           skips when its subject is missing could never go red if the
 *           section itself vanished (testing.md, MEH-1619). When the API says
 *           ≥2, the cards MUST render.
 * Does NOT: mock anything (e2e/CLAUDE.md, MEH-417) — the data is whatever the
 *           target backend holds, which is why the skips exist.
 */

const DESKTOP = { width: 1280, height: 900 };
const TOLERANCE_PX = 1;
const MIN_CARDS = 2;
// HomeSeasonalNow renders only from 3 producers (SEASONAL_MIN_PRODUCERS).
const SEASONAL_MIN = 3;

type Box = { x: number; y: number; width: number; height: number };

async function apiCount(page: Page, path: string): Promise<number> {
  const res = await readList(page.request, path);
  expect(res.ok(), `GET ${path} answered ${res.status()}`).toBe(true);
  return ((await res.json()) as unknown[]).length;
}

async function boxes(loc: Locator): Promise<Box[]> {
  const n = await loc.count();
  const out: Box[] = [];
  for (let i = 0; i < n; i += 1) {
    const b = await loc.nth(i).boundingBox();
    if (b) out.push(b);
  }
  return out;
}

/** Group cards into visual rows by their top edge — a grid row shares it. */
function rowsOf(items: Box[]): Box[][] {
  const rows: Box[][] = [];
  for (const b of [...items].sort((a, c) => a.y - c.y)) {
    const row = rows.find((r) => Math.abs(r[0].y - b.y) <= TOLERANCE_PX);
    if (row) row.push(b);
    else rows.push([b]);
  }
  return rows;
}

function spread(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

test.describe("Home card grids — every card fills its grid cell (MEH-2802)", () => {
  test.use({ viewport: DESKTOP });

  // MEH-2859: the «אירועים קרובים» case that led this describe is gone with its
  // subject. The home page's events-only preview (the one caller that passed
  // EventEntryRow `compact`, and so the only place a 3-up grid of those cards
  // ever rendered) was replaced by the HomeWhatsOn text strip, which is a
  // single-column row list with no grid cell to fill. The class half of the
  // MEH-2802 guard is untouched in __tests__/EventEntryRow.test.jsx, and the
  // seasonal ProducerCard case below still guards the pattern in a real
  // browser. `compact` itself is now caller-less — removing it is a separate
  // card, not this one's business.

  test("«עכשיו בעונה» row: equal card heights", async ({ page }) => {
    // Counted on the whole list, so a filter that finds nothing fails here and is not taken for a quiet month.
    const n = (await readAllBusinesses<{ in_season?: boolean }>(page.request)).filter((p) => p.in_season).length;
    expect(await apiCount(page, "/api/producers?in_season=true"), "the filter finds the businesses marked in season").toBe(n);
    test.skip(n < SEASONAL_MIN, `only ${n} in-season producer(s) on this backend — the strip renders from ${SEASONAL_MIN}`);

    await page.goto("/");
    const cards = page.locator('[data-testid="home-seasonal-now"] [data-testid="producer-card"]');
    await expect(cards.first()).toBeVisible({ timeout: 15_000 });
    await cards.first().scrollIntoViewIfNeeded();

    const rows = rowsOf(await boxes(cards)).filter((r) => r.length >= MIN_CARDS);
    expect(rows.length, "the row holds ≥2 cards side by side at 1280px").toBeGreaterThan(0);
    for (const row of rows) {
      expect(spread(row.map((b) => b.height)), `card heights ${row.map((b) => b.height)}`).toBeLessThanOrEqual(
        TOLERANCE_PX,
      );
    }
  });
});

/**
 * Sapir 28/12/2026: «הכרטיסים בגדלים שונים». Every business card of a list is
 * one size, whatever its name, description and services are, and the town and
 * the services stand at one height in it (globals.css «Six text lines»).
 * The names in the list may all be short, so the test makes the hard cards
 * itself: on the real page it gives the first card a name of two lines, and
 * takes the rating, the description and the services out of the second.
 * Nothing is mocked; only text on the page is changed.
 *
 * `/` puts the card straight in the grid, `/producers` wraps it once.
 * Does NOT see: a card in a row that this page does not have today.
 */
const LONG_NAME = "מאפיית הלחם והחלות של משפחת אברהמי מהגליל העליון";
const SHORT_NAME = "דבש";

test.describe("Business cards — every card of a list is one size", () => {
  const HOME = { path: "/", grid: "home-producers-grid" };
  const LIST = { path: "/producers", grid: "producers-grid" };
  for (const { path, grid, width } of [
    ...[320, 375, 768, 1440].map((width) => ({ ...HOME, width })),
    ...[320, 375, 768, 1440].map((width) => ({ ...LIST, width })),
    { ...HOME, path: "/en", width: 375 },
  ]) {
    test(`${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const list = page.getByTestId(grid).filter({ visible: true }).first();
      await expect(list.getByTestId("producer-card").nth(1)).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);

      const seen = await list.evaluate(
        (el, names) => {
          // The «עכשיו בעונה» row stands between the grid's rows on home and has
          // its own card width; the first test in this file measures it.
          const cards = [...el.querySelectorAll<HTMLElement>('[data-testid="producer-card"]')].filter(
            (c) => !c.closest('[data-testid="home-season-slot"]'),
          );
          cards.slice(0, 2).forEach((card, i) => {
            card.querySelector("h3")!.textContent = names[i];
          });
          for (const part of ["card-rating", "card-description", "card-fulfillment"])
            cards[1].querySelector(`[data-testid="${part}"]`)?.remove();
          const inCard = (sel: string, edge: "top" | "bottom") =>
            cards.flatMap((c) =>
              [...c.querySelectorAll(sel)].map((n) => n.getBoundingClientRect()[edge] - c.getBoundingClientRect().top),
            );
          return {
            nameHeights: cards.slice(0, 2).map((c) => c.querySelector("h3")!.getBoundingClientRect().height),
            widths: cards.map((c) => c.getBoundingClientRect().width),
            heights: cards.map((c) => c.getBoundingClientRect().height),
            towns: inCard('[data-testid="card-context"]', "bottom"),
            details: inCard('[data-testid="card-logistics"]', "top"),
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        },
        [LONG_NAME, SHORT_NAME],
      );

      expect(seen.nameHeights[0], "the test made one name longer than its neighbour").toBeGreaterThan(seen.nameHeights[1]);
      expect(spread(seen.widths), `card widths ${seen.widths}`).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(spread(seen.heights), `card heights ${seen.heights}`).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(spread(seen.towns), `town lines at ${seen.towns}`).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(spread(seen.details), `details rows at ${seen.details}`).toBeLessThanOrEqual(TOLERANCE_PX);
      expect(seen.sideways, "the page scrolls sideways").toBeLessThanOrEqual(0);
    });
  }
});

/** Two cards in a row at 200% text left about one word a line, and names cut to it. */
test.describe("Business cards on a phone with enlarged text", () => {
  // Enlarging the text after load moves the page on purpose (as in 44-text-scale); page errors still fail.
  test.use({ loadGuard: "errors" });

  // PR 8337: «פרדס חנ…» with a pin beside it. The pin goes before a letter does.
  test("a long town takes the place of its pin before it is cut", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto("/producers");
    const place = page.getByTestId("card-place").filter({ visible: true }).first();
    await expect(place).toBeVisible({ timeout: 15_000 });
    const seen = await place.evaluate((el) => {
      const box = el.parentElement!;
      const pin = box.querySelector("svg")!;
      const read = (town: string) => {
        el.firstElementChild!.textContent = town;
        const [line, sign, name] = [box, pin, el].map((x) => x.getBoundingClientRect());
        return {
          cut: el.scrollWidth > el.clientWidth,
          pin: sign.top < line.bottom && sign.bottom > line.top,
          town: Math.abs(name.top - line.top) < 1.5,
        };
      };
      // The length that was seen cut: it has room without the pin, not beside it.
      let grown = "כפר ";
      while (read(grown).pin && grown.length < 60) grown += "ס";
      return { short: read("לוד"), between: read(grown), long: read("מודיעין-מכבים-רעות, ליד הכניסה הצפונית") };
    });
    expect(seen).toEqual({ between: { cut: false, pin: false, town: true }, short: { cut: false, pin: true, town: true }, long: { cut: true, pin: false, town: true } });
  });

  for (const { path, grid } of [
    { path: "/", grid: "home-producers-grid" },
    { path: "/producers", grid: "producers-grid" },
  ]) {
    test(`${path} on a phone: two in a row, one in a row when the text is enlarged`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(path);
      // Not the cards of the season row that stands inside home's grid.
      const cards = page.getByTestId(grid).filter({ visible: true }).first()
        .locator('[data-testid="producer-card"]:not([data-testid="home-season-slot"] *)');
      await expect(cards.nth(1)).toBeVisible({ timeout: 15_000 });
      const inFirstRow = () =>
        cards.evaluateAll((all) => {
          const tops = all.map((c) => Math.round(c.getBoundingClientRect().top));
          return tops.filter((t) => t === tops[0]).length;
        });
      expect(await inFirstRow(), "cards in a row at the normal text size").toBe(2);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await expect.poll(inFirstRow, { message: "cards in a row at 200% text" }).toBe(1);
      const heights = (await boxes(cards)).map((b) => b.height);
      expect(spread(heights), `card heights at 200% text ${heights}`).toBeLessThanOrEqual(TOLERANCE_PX);
    });
  }

  // The rule above once caught the side-scrolling rows too (the holiday shelf,
  // «עוד בתי עסק»): its first cards came out narrower than the rest, with a
  // white gap under their photos. Which rows a page has depends on the day, so
  // the test turns the first cards of /producers into one.
  test("a side-scrolling row keeps one card width on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto("/producers");
    const list = page.getByTestId("producers-grid").filter({ visible: true }).first();
    await expect(list.getByTestId("producer-card").nth(2)).toBeVisible({ timeout: 15_000 });
    const widths = await list.evaluate((el) => {
      el.setAttribute("class", "grid");
      el.style.gridAutoFlow = "column";
      el.style.gridAutoColumns = "78%";
      el.setAttribute("data-card-rail", "");
      return [...el.querySelectorAll('[data-testid="producer-card"]')].slice(0, 3).map((c) => c.getBoundingClientRect().width);
    });
    expect(widths).toHaveLength(3);
    expect(spread(widths), `card widths ${widths}`).toBeLessThanOrEqual(TOLERANCE_PX);
  });
});
