/**
 * Module:   49c-group-buy-detail-cls-probe (DIAGNOSTIC, not for merge)
 * Purpose:  The visual review of release #8046 measured CLS 0.113 on a group
 *           buy's detail page at 1280 (three sections moved), reached by a
 *           click on the first card of /group-buys. Ten tries on this build,
 *           and three on the live site (1.5.51) for comparison: each prints
 *           every shift over 0.01, what moved and what changed size (MEH-4467).
 */
import { test } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";

const LIVE = "https://mehamakor.co.il";

async function watch(page: Page) {
  await page.addInitScript(() => {
    const first = new WeakMap<Element, number>();
    const name = (el: Element) => {
      const id = el.getAttribute("data-testid");
      const cls = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 4).join(".");
      return `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${id ? `[${id}]` : ""}${cls ? "." + cls : ""}`;
    };
    const snap = () => {
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        if (!first.has(el)) first.set(el, el.getBoundingClientRect().height);
      }
    };
    const t0 = performance.now();
    const loop = () => { snap(); if (performance.now() - t0 < 12000) requestAnimationFrame(loop); };
    document.addEventListener("DOMContentLoaded", () => { snap(); loop(); });
    const out: string[] = ((window as unknown as { __probe: string[] }).__probe = []);
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as Array<{ value: number; startTime: number; hadRecentInput: boolean; sources?: Array<{ node?: Node | null }> }>) {
        if (e.hadRecentInput || e.value < 0.01) continue;
        const changed: string[] = [];
        for (const el of Array.from(document.querySelectorAll("body *"))) {
          const h0 = first.get(el);
          if (h0 === undefined) continue;
          const h1 = el.getBoundingClientRect().height;
          if (Math.abs(h1 - h0) >= 8) changed.push(`${name(el)} h${Math.round(h0)}→${Math.round(h1)}`);
        }
        const moved = (e.sources || []).map((s) => (s.node && s.node.nodeType === 1 ? name(s.node as Element) : "?")).join(" | ");
        out.push(`shift ${e.value.toFixed(3)} at ${Math.round(e.startTime)}ms on ${location.pathname}; moved: ${moved}; changed: ${changed.slice(-10).join(" ; ") || "none"}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

async function run(page: Page, base: string, tag: string) {
  await watch(page);
  await page.goto(`${base}/he/group-buys`);
  const card = page.getByTestId("group-buy-card").first();
  if (!(await card.isVisible().catch(() => false))) {
    console.log(`[gb-probe ${tag}] no group-buy card on ${base}`);
    return;
  }
  await card.click();
  await page.getByTestId("group-buy-details").waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const lines = await page.evaluate(() => (window as unknown as { __probe: string[] }).__probe);
  console.log(`[gb-probe ${tag}] ${page.url()} :: ${lines.length ? lines.join("\n[gb-probe " + tag + "] ") : "no shift over 0.01"}`);
}

for (let i = 1; i <= 10; i++) {
  test(`probe ${i}: group-buy detail after a card click, this build`, async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the shift was measured at 1280
    test.skip(info.project.use.isMobile === true, "desktop only");
    await run(page, "", `build ${i}`);
  });
}

for (let i = 1; i <= 3; i++) {
  test(`probe live ${i}: group-buy detail after a card click, live site`, async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the shift was measured at 1280
    test.skip(info.project.use.isMobile === true, "desktop only");
    await run(page, LIVE, `live ${i}`);
  });
}
