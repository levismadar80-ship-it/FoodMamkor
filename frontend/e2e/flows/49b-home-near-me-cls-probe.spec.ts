/**
 * Module:   49b-home-near-me-cls-probe (DIAGNOSTIC, not for merge)
 * Purpose:  Spec 49's home case («/» with a remembered «קרוב אליי») went over
 *           the CLS limit in some runs of release train #8046. The load guard
 *           names what MOVED (section#producers-grid up 6px); this probe names
 *           what CHANGED SIZE above it, by keeping each element's first height
 *           and printing every element whose height differs at each shift.
 *           Ten tries in one run, mobile only (MEH-4467).
 */
import { test } from "./_cloudinary-stub";

for (let i = 1; i <= 10; i++) {
  test(`probe ${i}: / with a remembered «קרוב אליי»`, async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the shift was seen on the phone project only
    test.skip(!info.project.use.isMobile, "phone only");
    await page.addInitScript(() => {
      window.localStorage.setItem("user_city", "חיפה");
      window.localStorage.setItem("mehamakor_home_near_me", String(Date.now()));
      window.localStorage.setItem("user_location", JSON.stringify({ lat: 32.8, lng: 35 }));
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
      const loop = () => { snap(); if (performance.now() - t0 < 4000) requestAnimationFrame(loop); };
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
            if (Math.abs(h1 - h0) >= 2 && el.getBoundingClientRect().top < 260) changed.push(`${name(el)} h${Math.round(h0)}→${Math.round(h1)}`);
          }
          const moved = (e.sources || []).map((s) => (s.node && s.node.nodeType === 1 ? name(s.node as Element) : "?")).join(" | ");
          out.push(`shift ${e.value.toFixed(3)} at ${Math.round(e.startTime)}ms; moved: ${moved}; changed above y260: ${changed.slice(0, 12).join(" ; ") || "none"}`);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/");
    await page.waitForTimeout(3500);
    const lines = await page.evaluate(() => (window as unknown as { __probe: string[] }).__probe);
    console.log(`[cls-probe ${i}] ${lines.length ? lines.join("\n[cls-probe " + i + "] ") : "no shift over 0.01"}`);
  });
}
