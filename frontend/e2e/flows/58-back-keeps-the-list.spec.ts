/**
 * Module:   58-back-keeps-the-list.spec
 * Purpose:  MEH-3987 — Back from a business page shows the list she left, not
 *           a list built again. The list page stays alive while the business
 *           page is open (Next `cacheComponents` + React Activity), so on Back
 *           it is the same DOM: the cards are there on the first frame, at the
 *           same scroll position, and the page height does not move.
 * Does NOT: cover Back after a full reload of the business page: a reload
 *           drops every kept page, and the list is then built again as before.
 *           Nor a frame WebKit fails to paint (MEH-4161): it reads the DOM on
 *           each frame, not pixels, and Linux WebKit did not show that bug.
 *           It runs in the blocking WebKit core list (MEH-4165).
 * Related:  next.config.js (`cacheComponents`), the Next guide
 *           «preserving UI state», flows/15-map-list-sync.spec.ts (MEH-2714,
 *           scroll restore before this change).
 * History:  MEH-3987 (creation). Drafted under MEH-4064 and held back until
 *           the keep-alive change, because before it the desktop run was
 *           intermittently red (the list was remounted on Back). MEH-4165:
 *           added to e2e/webkit-core.txt.
 */
import { test, expect } from "./_cloudinary-stub";
import { stableCatalog } from "./_stable-catalog";

type BackFrame = { y: number; cards: number; height: number; same: boolean; cardTop: number | null };

/** Frames recorded after Back; ~2 s at 60 fps. */
const BACK_FRAMES = 120;
/** MEH-2714's own tolerance for a restored scroll position. */
const SCROLL_TOLERANCE = 120;
/** A kept page has nothing left to load, so what she looks at may not move. */
const STILL_TOLERANCE = 2;
/**
 * Where the page height is held too. Not on the home page: the business she
 * just opened joins «נצפו לאחרונה» below the grid, which is new content, and
 * the card she tapped is still held in place there.
 */
const HEIGHT_HELD = new Set(["/producers"]);

test.describe("MEH-3987 Back to a list shows the list she left", () => {
  let slugs: string[] = [];
  test.beforeAll(async ({ request }) => {
    const res = await request.get("/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    slugs = stableCatalog((await res.json()) as Array<{ id: string; name?: string; slug?: string }>)
      .map((p) => p.slug)
      .filter((s): s is string => !!s);
    expect(slugs.length, "the seeded backend must list businesses").toBeGreaterThan(0);
  });

  for (const [start, grid] of [
    ["/producers", "producers-grid"],
    ["/", "home-producers-grid"],
  ] as const) {
    test(`${start}: Back from a business page`, async ({ page }) => {
      const gridSel = `[data-testid="${grid}"]`;
      const cardSel = `${gridSel} [data-testid="producer-card"]`;
      await page.goto(start);
      await expect(page.locator(cardSel).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
      // The last stable business in the grid (not another run's temporary one).
      const link = page
        .locator(gridSel)
        .locator(slugs.map((s) => `a[href^="/${s}?"]`).join(", "))
        .filter({ visible: true })
        .last();
      await link.scrollIntoViewIfNeeded();
      // Armed before the click: what she saw at the moment she left, and a
      // mark on the grid element itself. A list that is built again on Back
      // is a new element and does not carry the mark.
      await page.evaluate(
        ({ gridSel, cardSel }) => {
          document.addEventListener(
            "click",
            (ev) => {
              const el = document.querySelector(gridSel) as (Element & { __meh3987?: boolean }) | null;
              if (el) el.__meh3987 = true;
              const card = (ev.target as Element).closest('[data-testid="producer-card"]') as
                | (Element & { __meh3987card?: boolean })
                | null;
              if (card) card.__meh3987card = true;
              sessionStorage.setItem(
                "__meh3987left",
                JSON.stringify({
                  y: Math.round(scrollY),
                  cards: document.querySelectorAll(cardSel).length,
                  cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
                }),
              );
            },
            { capture: true, once: true },
          );
        },
        { gridSel, cardSel },
      );
      await link.click();
      await page.waitForURL((u) => u.pathname !== start && !u.pathname.endsWith("/producers"));
      await expect(page.locator("h1").filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
      const before = await page.evaluate(
        () => JSON.parse(sessionStorage.getItem("__meh3987left") || "null") as {
            y: number;
            cards: number;
            cardTop: number | null;
          } | null,
      );
      expect(before, "the click on the card was recorded").not.toBeNull();
      expect(before!.cards, "the list had cards when she left").toBeGreaterThan(0);
      expect(before!.cardTop, "the card she tapped was found").not.toBeNull();

      await page.evaluate(
        ({ gridSel, cardSel, n }) => {
          const w = window as unknown as { __meh3987back: BackFrame[] };
          w.__meh3987back = [];
          window.addEventListener(
            "popstate",
            () => {
              let i = 0;
              const tick = () => {
                const el = document.querySelector(gridSel) as (Element & { __meh3987?: boolean }) | null;
                const shown = !!el && el.checkVisibility();
                const card = shown
                  ? ([...document.querySelectorAll(cardSel)] as Array<Element & { __meh3987card?: boolean }>).find(
                      (c) => c.__meh3987card === true,
                    )
                  : undefined;
                w.__meh3987back.push({
                  cardTop: card ? Math.round(card.getBoundingClientRect().top) : null,
                  y: Math.round(scrollY),
                  cards: shown ? document.querySelectorAll(cardSel).length : 0,
                  height: document.documentElement.scrollHeight,
                  same: shown && el!.__meh3987 === true,
                });
                i += 1;
                if (i < n) requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            },
            { once: true },
          );
        },
        { gridSel, cardSel, n: BACK_FRAMES },
      );
      await page.goBack();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { __meh3987back?: BackFrame[] }).__meh3987back?.length ?? -1))
        .toBe(BACK_FRAMES);
      const frames = await page.evaluate(() => (window as unknown as { __meh3987back: BackFrame[] }).__meh3987back);

      // Frame 0 can run before React has committed the restored entry; frame 1
      // is the first one the page is held to.
      const settled = frames.slice(1);
      expect(
        settled.every((f) => f.same),
        "the list on screen after Back is the element she left, on every frame",
      ).toBe(true);
      // A floor, not an equality: other specs add and remove businesses on
      // the same backend, and a kept list may refresh itself.
      expect(Math.min(...settled.map((f) => f.cards)), "cards on every frame after Back").toBeGreaterThan(0);
      expect(Math.abs(settled[0].y - before!.y), "the list is back where she left it").toBeLessThanOrEqual(
        SCROLL_TOLERANCE,
      );
      // The card she tapped: on screen on every frame, and not moving.
      const tops = settled.map((f) => f.cardTop);
      expect(tops.every((t) => t !== null), "the card she tapped is there on every frame").toBe(true);
      const topsKnown = tops as number[];
      expect(Math.max(...topsKnown) - Math.min(...topsKnown), "the card she tapped does not move").toBeLessThanOrEqual(
        STILL_TOLERANCE,
      );
      expect(Math.abs(topsKnown[0] - before!.cardTop!), "the card is where it was when she tapped it").toBeLessThanOrEqual(
        SCROLL_TOLERANCE,
      );
      // eslint-disable-next-line playwright/no-conditional-in-test -- the list of held pages is a constant of this file, not page state
      if (HEIGHT_HELD.has(start)) {
        const heights = settled.map((f) => f.height);
        // eslint-disable-next-line playwright/no-conditional-expect -- same constant gate as the line above
        expect(Math.max(...heights) - Math.min(...heights), "page height after Back").toBeLessThanOrEqual(
          STILL_TOLERANCE,
        );
      }
    });
  }
});
