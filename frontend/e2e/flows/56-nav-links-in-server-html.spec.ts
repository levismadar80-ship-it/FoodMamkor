import { test, expect } from "@playwright/test";

/**
 * MEH-4060 — the footer's supply-gated links are in the HTML the server sends.
 *
 * Until this, «אירועים», «חוויות» and «קבוצות רכישה» were decided in the browser:
 * every gate hook started hidden and asked the API after hydration, so the
 * server HTML never held them and on a slow phone they landed seconds after
 * the page. The layout now reads the supply once and the hooks start from it.
 *
 * No browser here on purpose. The raw response IS the server's answer; a page
 * would also run the hooks' own reads, and a link that arrived from those
 * would pass for one the server drew.
 *
 * What it compares: the same public feeds the gates read (through the site's
 * own /api proxy) against the footer of the HTML. On a PR run the seeded
 * backend has an open group buy (seed_open_group_buy), so the «yes» branch
 * runs there on every run; which branch ran is written to the report.
 * The page is from build time and the feed is live: on a staging or nightly
 * run a supply change between the two would turn a row red for a reason that
 * is not a bug. Read the annotation before the diff.
 *
 * Shown failing: run against production before this change (30/11, one
 * upcoming event live) the events row was red, «Expected: true, Received:
 * false»; against a build of this branch reading the same backend, green.
 */
const GATES = [
  { name: "group buys", feed: "/api/group-buys", href: "/group-buys", any: (b: unknown) => Array.isArray(b) && b.length > 0 },
  { name: "events", feed: "/api/events/upcoming?limit=1", href: "/events", any: (b: unknown) => Array.isArray(b) && b.length > 0 },
  {
    name: "experiences",
    feed: "/api/experiences/count",
    href: "/experiences",
    // 3 = EXPERIENCES_NAV_THRESHOLD (lib/nav-supply-rules.js).
    any: (b: unknown) => typeof (b as { count?: unknown })?.count === "number" && (b as { count: number }).count >= 3,
  },
];

test.describe("MEH-4060 nav links come in the server HTML", () => {
  // No browser is used, so one project is the whole test; the second would
  // only spend three more reads of feeds that are limited per IP (MEH-2972).

  for (const gate of GATES) {
    test(`${gate.name}: the footer link in the HTML matches the supply`, async ({ request }, testInfo) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: no browser is used, so the second project would repeat the same three requests
      test.skip(testInfo.project.name !== "desktop", "raw HTML, no viewport: one project is enough");
      const feed = await request.get(gate.feed);
      expect(feed.ok(), `control: ${gate.feed} must answer, or there is nothing to compare`).toBe(true);
      const supply = gate.any(await feed.json());
      test.info().annotations.push({ type: "supply", description: `${gate.name}: ${supply ? "yes" : "no"}` });

      const res = await request.get("/about");
      expect(res.status()).toBe(200);
      const html = await res.text();
      // Cut at </footer>: the BottomNav is rendered after it, and its hub tab
      // links /events or /group-buys too.
      const start = html.indexOf("data-site-footer");
      const footer = html.slice(start, html.indexOf("</footer>", start));
      // Control: the slice really is the footer, with a link that is never gated.
      expect(footer, "control: the footer and its ungated /about link are in the HTML").toContain('href="/about"');

      expect(footer.includes(`href="${gate.href}"`), `footer link to ${gate.href} in the server HTML`).toBe(supply);
    });
  }
});
