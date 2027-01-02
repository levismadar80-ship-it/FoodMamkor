/**
 * Self-test for _open-steps.ts, with page.setContent pages (no app, no network).
 * Why it exists: on 1/1 a review's menu closed after its row was seen and
 * before it was pressed (run 53125476190), and the step waited for a row that
 * nobody would open again (MEH-4467).
 * Uses @playwright/test directly: this spec must not be watched by the
 * fixture it tests.
 */
import { test, expect } from "@playwright/test";
import { StepsOnPage } from "./_open-steps";

/** A menu whose row slides in, and that closes by itself `closes` times while its row still moves. */
const page_ = (closes: number) => `
  <style>@keyframes slide{from{transform:translateX(0)}to{transform:translateX(80px)}} .moving{animation:slide .2s linear infinite alternate}</style>
  <main><button id="m" aria-haspopup="menu" aria-expanded="false">אפשרויות</button><div id="at"></div><p id="out"></p></main>
  <script>
    let left = ${closes};
    const m = document.getElementById("m"), at = document.getElementById("at");
    const shut = () => { at.innerHTML = ""; m.setAttribute("aria-expanded", "false"); };
    m.onclick = () => {
      m.setAttribute("aria-expanded", "true");
      const closing = left-- > 0;
      at.innerHTML = '<div role="menu"><button role="menuitem"' + (closing ? ' class="moving"' : "") + ">דיווח</button></div>";
      at.querySelector("button").onclick = () => { document.getElementById("out").textContent += "pressed"; };
      if (closing) setTimeout(shut, 600);
    };
  </script>`;

for (const closes of [0, 1]) {
  test(`a row of a menu that closed ${closes} times by itself is pressed once`, async ({ page }) => {
    await page.setContent(page_(closes));
    const steps = new StepsOnPage(page, false);
    await steps.step("אפשרויות");
    await steps.step("דיווח");
    await expect(page.locator("#out")).toHaveText("pressed");
  });
}
