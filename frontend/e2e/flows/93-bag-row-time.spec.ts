/**
 * Module:   93-bag-row-time
 * Purpose:  In a surprise-bag row the pickup time stays inside its own column.
 *           At the events row's 64/88px «17:00» ran over the green rule on one
 *           side and touched the business name on the other (24/12/2026).
 * Does NOT: check the bag's own page, or the row on the home page: the same
 *           component, narrower only on a screen this wide or wider.
 * Related:  components/rescue/BagRow.jsx
 */
import type { Locator } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { EXAMPLE } from "../axe-routes";
import { buildHasFlagOn } from "./_owner-sweep";

const HOUR = 3_600_000;
const WIDTHS = [320, 390, 768, 1280];
// The tick at the row's start edge is 3px wide.
const TICK = 3;

const bag = (n: number, name: string) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  date: new Date().toISOString().slice(0, 10),
  qty_total: 5,
  qty_left: 3,
  price_agorot: 3500,
  value_min_agorot: 7000,
  // Evening in Israel, summer and winter: two wide figures, a zero in each.
  pickup_start: `${new Date(Date.now() + n * HOUR).toISOString().slice(0, 11)}18:00:00Z`,
  pickup_end: `${new Date(Date.now() + n * HOUR).toISOString().slice(0, 11)}18:30:00Z`,
  cancel_until: new Date(Date.now() + HOUR).toISOString(),
  status: "active",
  state: "available",
  producer: {
    id: "00000000-0000-4000-8000-0000000000a1",
    name,
    slug: "demo",
    city: "חיפה",
    location_city: "חיפה",
    location_address: "הרצל 3",
    reviews_count: 0,
  },
});

/** Where an element is on the screen. Throws when it is not there. */
const box = (el: Locator) =>
  el.evaluate((node) => {
    const { x, width } = node.getBoundingClientRect();
    return { x, width };
  });

// @example: the nightly «Every form» job builds with the bags on and runs this
// tag. Every other E2E build has them off, so there the test skips itself.
test("the pickup time of a bag stays between the green rule and the name", EXAMPLE, async ({ page, request }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the build's pilot flag, which the row cannot move; the nightly @example run has it on
  test.skip(!(await buildHasFlagOn(request, "/rescue")), "surprise bags are off in this build");
  await page.route((u) => /\/api\/rescue\/offers\/?$/.test(u.pathname), (route) =>
    route.fulfill({ json: [bag(1, "מאפיית הכרמל"), bag(2, "מאפיית הבוקר הטוב של חיפה והקריות")] }));

  await page.goto("/rescue");
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    const rows = page.getByTestId("rescue-bag-row");
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) {
      await expect(row.getByTestId("rescue-row-from")).toHaveText(/^2\d:00$/);
      const [line, rail, time] = await Promise.all([
        box(row),
        box(row.getByTestId("rescue-row-pickup")),
        box(row.getByTestId("rescue-row-from")),
      ]);
      expect(time.width).toBeGreaterThan(0);
      expect(time.x, `${width}px: the time ends before the name`).toBeGreaterThanOrEqual(rail.x);
      expect(time.x + time.width, `${width}px: the time starts after the green rule`)
        .toBeLessThanOrEqual(line.x + line.width - TICK);
    }
  }
});
