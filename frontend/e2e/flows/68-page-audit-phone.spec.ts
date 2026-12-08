import { test, expect, type Page } from "./_cloudinary-stub";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import { runLayoutChecks } from "../_screen-checks.mjs";

// MEH-4481 — one site-wide page audit on a phone (Pixel 5, 393 px).
//
// Every page in ROUTES is opened as the role that uses it and gets four checks:
//   h1:<n>      — the page has n h1 elements, not exactly one (PageTitle, MEH-4469)
//   overflow    — the document is wider than the screen
//   tap:<n>     — n interactive elements under 44×44 (DESIGN.md floor; the
//                 check and its exceptions are runLayoutChecks' check 3). Held
//                 as a count: a page may not gain one; KNOWN holds today's n.
//   axe:<rule>  — a critical / serious axe violation (same tags as
//                 12-axe-a11y.spec.ts; colour contrast stays out, as there)
// A finding not in KNOWN for that page fails the test. KNOWN is the debt of
// 08/12/2026 and only shrinks: a KNOWN entry the page no longer shows is
// written as an annotation «fixed — remove it from KNOWN» rather than a red,
// because a few findings depend on the seeded data.
//
// Why one spec: Shopify and Atlassian hold layout rules with one audit run
// over every page plus per-component lint (Polaris, @atlaskit/eslint-plugin
// -design-system); before this, each rule lived in a spec for one page.
// To re-measure every page: PAGE_AUDIT_RECORD=<file.json> writes all
// findings and passes (local only; nothing reads it in CI).

type Role = "anon" | "consumer" | "producer" | "admin";
const ROUTES: Record<Role, string[]> = {
  anon: [
    "/", "/map", "/producers", "/ruach-hasadeh", "/group-buys", "/events", "/experiences",
    "/about", "/about/process", "/about/for-businesses", "/about/for-businesses/guides",
    "/join", "/join/pricing", "/join/orders", "/join/group-buys", "/join/tools",
    "/login", "/register", "/register/producer", "/contact", "/privacy", "/terms", "/accessibility",
  ],
  consumer: ["/my-orders", "/favorites", "/settings"],
  producer: [
    "/producer/dashboard", "/producer/dashboard/orders", "/producer/dashboard/group-buys",
    "/producer/dashboard/tools", "/producer/dashboard/insights", "/producer/dashboard/edit",
    "/producer/dashboard/offer", "/producer/dashboard/events", "/producer/dashboard/events/new",
    "/producer/dashboard/experiences", "/producer/dashboard/experiences/new",
    "/producer/dashboard/reviews", "/producer/dashboard/share", "/producer/dashboard/recipes",
    "/producer/dashboard/whats-new", "/producer/dashboard/google-profile",
  ],
  admin: [
    "/admin", "/admin/producers", "/admin/reviews", "/admin/reports", "/admin/outreach",
    "/admin/analytics", "/admin/settings", "/admin/users", "/admin/group-buys", "/admin/content",
  ],
};

// Measured 08/12/2026 on the CI seed (local stack). Only shrinks.
const KNOWN: Record<string, string[]> = {
  "/": ["tap:19"],
  "/about": ["tap:7"],
  "/about/for-businesses": ["tap:2"],
  "/accessibility": ["tap:4"],
  "/admin": ["tap:9"],
  "/admin/analytics": ["tap:1"],
  "/admin/content": ["tap:6"],
  "/admin/group-buys": ["tap:15"],
  "/admin/outreach": ["tap:17"],
  "/admin/producers": ["tap:65"],
  "/admin/reports": ["tap:3"],
  "/admin/reviews": ["tap:155"],
  "/admin/settings": ["axe:target-size", "tap:27"],
  "/admin/users": ["tap:55"],
  "/contact": ["tap:1"],
  "/events": ["tap:1"],
  "/experiences": ["tap:1"],
  "/group-buys": ["tap:1"],
  "/join": ["tap:5"],
  "/join/pricing": ["tap:2"],
  "/join/tools": ["tap:1"],
  "/login": ["tap:1"],
  "/map": ["tap:37"],
  "/my-orders": ["tap:1"],
  "/privacy": ["tap:2"],
  "/producer/dashboard": ["tap:3"],
  "/producer/dashboard/edit": ["tap:1"],
  "/producer/dashboard/events": ["tap:1"],
  "/producer/dashboard/events/new": ["tap:20"],
  "/producer/dashboard/experiences": ["tap:1"],
  "/producer/dashboard/experiences/new": ["tap:12"],
  "/producer/dashboard/google-profile": ["tap:2"],
  "/producer/dashboard/group-buys": ["tap:9"],
  "/producer/dashboard/insights": ["tap:2"],
  "/producer/dashboard/offer": ["tap:6"],
  "/producer/dashboard/orders": ["tap:29"],
  "/producer/dashboard/recipes": ["tap:9"],
  "/producer/dashboard/reviews": ["tap:2"],
  "/producer/dashboard/share": ["tap:11"],
  "/producer/dashboard/tools": ["tap:2"],
  "/producer/dashboard/whats-new": ["tap:1"],
  "/producers": ["tap:41"],
  "/register": ["tap:2"],
  "/register/producer": ["tap:1"],
  "/ruach-hasadeh": ["tap:17"],
  "/settings": ["tap:2"],
  "/terms": ["tap:3"],
};

const STATE: Record<Role, string | undefined> = {
  anon: undefined,
  consumer: "e2e/.auth/consumer.json",
  producer: "e2e/.auth/producer.json",
  admin: "e2e/.auth/admin.json",
};
const PASSWORD_ENV: Record<Role, string> = {
  anon: "",
  consumer: "DEMO_CONSUMER_PASSWORD",
  producer: "DEMO_OWNER_PASSWORD",
  admin: "DEMO_ADMIN_PASSWORD",
};

const RECORD = process.env.PAGE_AUDIT_RECORD;
const recorded: Record<string, string[]> = {};

/**
 * Wait until the page has drawn its content: an h1 is in the DOM (or 15 s
 * passed, and h1:0 is then the finding), no route loader is shown, and the
 * text length is the same on two reads 400 ms apart. Without the first two a
 * loaded runner measured a skeleton as «h1:0» (08/12, local, 4 workers).
 */
async function settle(page: Page) {
  await page.waitForLoadState("load", { timeout: 20_000 }).catch(() => {});
  await page.locator("h1").first().waitFor({ state: "attached", timeout: 15_000 }).catch(() => {});
  await page.locator("[data-route-loader]:visible").first().waitFor({ state: "detached", timeout: 15_000 }).catch(() => {});
  let last = -1;
  await expect
    .poll(
      async () => {
        const len = await page.evaluate(() => document.body.innerText.length);
        const same = len === last;
        last = len;
        return same;
      },
      { timeout: 15_000, intervals: [400] },
    )
    .toBe(true);
}

async function findings(page: Page): Promise<string[]> {
  const out = new Set<string>();
  const h1 = await page.locator("h1").count();
  if (h1 !== 1) out.add(`h1:${h1}`);
  const layout = await runLayoutChecks(page, "mobile");
  if (layout.docW > layout.W + 1) out.add("overflow");
  const tap = layout.out.find((f) => f.check === 3);
  if (tap) out.add(`tap:${Number(/^(\d+)/.exec(tap.detail)?.[1] ?? 0)}`);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .disableRules(["color-contrast"])
    .exclude(".leaflet-marker-icon")
    .analyze();
  for (const v of axe.violations) if (v.impact === "critical" || v.impact === "serious") out.add(`axe:${v.id}`);
  return [...out].sort();
}

test.afterAll(() => {
  if (RECORD && Object.keys(recorded).length) {
    const prev = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, "utf8")) : {};
    fs.writeFileSync(RECORD, JSON.stringify({ ...prev, ...recorded }, null, 1));
  }
});

for (const role of Object.keys(ROUTES) as Role[]) {
  test.describe(`page audit on a phone — ${role}`, () => {
    // Skip only when the fixture is missing AND its password is unset, as
    // 25-role-reachability's skipUnlessProvisioned: a set password with a
    // missing fixture still fails loud.
    const state = STATE[role];
    if (state) {
      test.skip(
        !fs.existsSync(state) && !process.env[PASSWORD_ENV[role]],
        `no ${state} and ${PASSWORD_ENV[role]} is unset (global-setup provisions it on a seeded target)`,
      );
      test.use({ storageState: state });
    }
    // Console errors, hydration and CLS are the load guard's job in every
    // other spec; this audit measures layout and accessibility only.
    test.use({ loadGuard: "off" });
    for (const route of ROUTES[role]) {
      test(`${route}`, async ({ page }, info) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move; this audit is the phone's
        test.skip(info.project.name !== "mobile", "phone audit");
        test.setTimeout(90_000);
        const res = await page.goto(route);
        expect(res?.status(), `${route} answered`).toBeLessThan(400);
        expect(new URL(page.url()).pathname, `${route} redirected (login lost?)`).toMatch(new RegExp(`^(/en)?${route === "/" ? "/?" : route}/?$`));
        await settle(page);
        const found = await findings(page);
        if (RECORD) {
          recorded[route] = found;
          return;
        }
        const known = KNOWN[route] ?? [];
        const tapOf = (list: string[]) => Number(list.find((f) => f.startsWith("tap:"))?.slice(4) ?? 0);
        const rest = (list: string[]) => list.filter((f) => !f.startsWith("tap:"));
        for (const k of rest(known).filter((k) => !found.includes(k))) {
          info.annotations.push({ type: "fixed", description: `${route}: «${k}» is gone — remove it from KNOWN` });
        }
        if (tapOf(found) < tapOf(known)) {
          info.annotations.push({ type: "fixed", description: `${route}: tap ${tapOf(known)} → ${tapOf(found)} — lower it in KNOWN` });
        }
        expect(rest(found).filter((f) => !known.includes(f)), `new findings on ${route} (KNOWN only shrinks)`).toEqual([]);
        expect(tapOf(found), `${route}: small tap targets (KNOWN only shrinks)`).toBeLessThanOrEqual(tapOf(known));
      });
    }
  });
}
