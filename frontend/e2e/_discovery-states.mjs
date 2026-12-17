// Module:   _discovery-states
// Purpose:  Measure a discovery page in the three states a first-screen check
//           never sees (Sapir 15/12, after two bugs passed the sweep):
//           (a) scrolled: two sticky or fixed bars overlap;
//           (b) «סינון» or the city dialog open: a control inside it that the
//               page already shows outside it (city, search, sort);
//           (c) Back from a page opened from the list: a different scroll
//               position or address.
// Touches:  only the page it is given: scrolls it, opens and closes dialogs,
//           and for (c) follows one link and goes Back. Run it after
//           screenChecks, which measures the page at the top.
// Does NOT: judge what an overlay ought to contain, or prove a state the page
//           does not have (no «סינון» button → nothing opened, said so in
//           `ran`). For the city field, flows/66-discovery-city-parity.spec.ts
//           holds (b) in CI; this is the sweep's pass over every route.
// Related:  frontend/e2e/_screen-checks.mjs (screenChecks),
//           scripts/qa/discovery-sweep.mjs (caller),
//           scripts/qa/discovery-states.test.mjs (self-test on fixtures).
// History:  MEH-4467 (15/12/2026).

/** Frames, not a wall clock: wait until scrollY and the height hold for 10 frames. */
async function settle(page) {
  await page.evaluate(async () => {
    let last = "", same = 0;
    for (let i = 0; same < 10 && i < 300; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = `${Math.round(scrollY)}:${document.documentElement.scrollHeight}`;
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });
}

/**
 * (a) Scroll down, then up a little (a header that hides on the way down
 * comes back on the way up), and in both places list every pair of visible
 * sticky/fixed bars whose boxes overlap by more than 2px.
 */
export async function stickyOverlap(page) {
  const out = [];
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (max < 200) return { ran: false, out };
  for (const y of [Math.min(900, max), Math.min(900, max) - 300]) {
    await page.evaluate((to) => scrollTo(0, to), y);
    await settle(page);
    const pairs = await page.evaluate(() => {
      const name = (el) =>
        el.getAttribute("data-testid") || el.getAttribute("aria-label") || `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}`;
      const bars = [...document.querySelectorAll("body *")].filter((el) => {
        const s = getComputedStyle(el);
        if (s.position !== "sticky" && s.position !== "fixed") return false;
        if (s.visibility === "hidden" || s.display === "none" || s.opacity === "0") return false;
        if (el.closest('[aria-hidden="true"],[inert],[role="dialog"]')) return false;
        const r = el.getBoundingClientRect();
        // A bar: on screen, not a full-screen layer, at least 24px tall.
        return r.height >= 24 && r.height < innerHeight * 0.6 && r.bottom > 0 && r.top < innerHeight && r.width > 40;
      });
      const found = [];
      for (let i = 0; i < bars.length; i++)
        for (let j = i + 1; j < bars.length; j++) {
          const [a, b] = [bars[i], bars[j]];
          if (a.contains(b) || b.contains(a)) continue;
          const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          const h = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const v = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (h > 2 && v > 2) found.push(`${name(a)} ${Math.round(ra.top)}–${Math.round(ra.bottom)} and ${name(b)} ${Math.round(rb.top)}–${Math.round(rb.bottom)} overlap by ${Math.round(v)}px`);
        }
      return found;
    });
    for (const p of pairs) out.push({ severity: "HIGH", checkName: "Sticky bars overlap after scroll", detail: `at scrollY ${y}: ${p}` });
  }
  await page.evaluate(() => scrollTo(0, 0));
  return { ran: true, out: [...new Map(out.map((f) => [f.detail.replace(/^at scrollY \d+: /, ""), f])).values()] };
}

/** Kinds of the visible controls inside `inside` (a dialog) or outside every dialog. */
async function controlKinds(page, insideDialog) {
  return page.evaluate(
    (inside) => {
      // The kind of a control, by what it asks for: city, search, sort, or null.
      const kindOf = (el) => {
        const t = [el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("data-testid"), el.getAttribute("name"),
          el.tagName === "SELECT" ? "" : el.innerText || ""].join(" ");
        if (/עיר|יישוב|ישוב|city|location|מיקום/i.test(t)) return "city";
        if (/מיון|sort/i.test(t)) return "sort";
        if (el.type === "search" || el.getAttribute("role") === "searchbox" || /חיפוש|חפשו|search/i.test(t)) return "search";
        return null;
      };
      const vis = (el) => {
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && !el.closest('[aria-hidden="true"],[inert]');
      };
      const dialogs = [...document.querySelectorAll('[role="dialog"],dialog[open]')].filter(vis);
      // The button that opened the dialog is not a second copy of what it opens.
      const els = [...document.querySelectorAll('input:not([type=hidden]),select,[role="combobox"],[role="searchbox"],button')]
        .filter((el) => vis(el) && !el.hasAttribute("data-ds-trigger"));
      const pick = els.filter((el) => (inside ? dialogs.some((d) => d.contains(el)) : !dialogs.some((d) => d.contains(el))));
      return [...new Set(pick.map(kindOf).filter(Boolean))];
    },
    insideDialog,
  );
}

/**
 * (b) Open each overlay a discovery page offers (a «סינון» button, a city
 * button) and report a control inside it that does the same job as one the
 * page already shows. Closes with Escape, then checks the dialog is gone.
 */
export async function overlayDuplicates(page) {
  const out = [];
  const opened = [];
  const triggers = [/^סינון/, /עיר|יישוב|מיקום/];
  for (const [i, name] of triggers.entries()) {
    const btn = page.getByRole("button", { name }).filter({ visible: true }).first();
    if (!(await btn.count())) continue;
    await btn.evaluate((el) => el.setAttribute("data-ds-trigger", ""));
    const outside = await controlKinds(page, false);
    await btn.click({ timeout: 5_000 }).catch(() => {});
    const dialog = page.locator('[role="dialog"],dialog[open]').filter({ visible: true }).first();
    const shown = await dialog.waitFor({ timeout: 3_000 }).then(() => true, () => false);
    if (!shown) {
      await btn.evaluate((el) => el.removeAttribute("data-ds-trigger")).catch(() => {});
      continue;
    }
    await settle(page);
    const label = i === 0 ? "סינון" : ((await btn.innerText().catch(() => "")).replace(/\s+/g, " ").trim() || "city");
    opened.push(label);
    for (const k of await controlKinds(page, true)) {
      if (outside.includes(k)) out.push({ severity: "HIGH", checkName: "Control shown twice with an overlay open", detail: `the «${label}» dialog has a ${k} control, and the page behind it already shows one` });
    }
    await page.keyboard.press("Escape");
    await settle(page);
    await btn.evaluate((el) => el.removeAttribute("data-ds-trigger")).catch(() => {});
    if (await dialog.isVisible().catch(() => false)) out.push({ severity: "MEDIUM", checkName: "Overlay does not close on Escape", detail: `the «${label}» dialog stayed open` });
  }
  return { ran: opened.length > 0, opened, out };
}

/**
 * (c) Scroll into the list, open the first same-site link below the first
 * screen, go Back, and compare the address and scroll position. A page with
 * no such link is not measured (`ran: false`).
 */
export async function backKeepsPlace(page) {
  const out = [];
  const max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (max < 400) return { ran: false, out };
  const want = Math.min(600, max);
  await page.evaluate((y) => scrollTo(0, y), want);
  await settle(page);
  const before = await page.evaluate(() => ({ url: location.pathname + location.search, y: Math.round(scrollY) }));
  // The page moved our scroll by itself: there is no place to keep, so no verdict.
  if (Math.abs(before.y - want) > 50) return { ran: false, out, reason: `scrolled to ${want}, page sits at ${before.y}` };
  const href = await page.evaluate(() => {
    const main = document.querySelector("main") || document.body;
    const a = [...main.querySelectorAll("a[href]")].find((x) => {
      const r = x.getBoundingClientRect(), u = new URL(x.href, location.href);
      return u.origin === location.origin && u.pathname !== location.pathname && !x.target && r.top > 0 && r.bottom < innerHeight && r.width > 1;
    });
    return a ? a.getAttribute("href") : null;
  });
  if (!href) return { ran: false, out };
  // A DOM click, so a sticky bar over the card cannot swallow it; the page's
  // own handler (Next <Link>) still runs, as for a tap.
  await page.evaluate((h) => document.querySelector(`main a[href="${CSS.escape(h)}"], a[href="${CSS.escape(h)}"]`).click(), href);
  await page.waitForURL((u) => u.pathname + u.search !== before.url, { timeout: 15_000 });
  await settle(page);
  await page.goBack({ waitUntil: "load" });
  await settle(page);
  const after = await page.evaluate(() => ({ url: location.pathname + location.search, y: Math.round(scrollY) }));
  if (after.url !== before.url) out.push({ severity: "HIGH", checkName: "Back lands on another address", detail: `${before.url} → ${href} → Back → ${after.url}` });
  else if (Math.abs(after.y - before.y) > 50) out.push({ severity: "HIGH", checkName: "Back loses the scroll position", detail: `scrollY ${before.y} before opening ${href}, ${after.y} after Back` });
  return { ran: true, out, before, after, via: href };
}

/** All three, in an order that leaves the page usable: overlays, scroll, Back last. */
export async function discoveryStates(page, { interactive = true } = {}) {
  const overlays = interactive ? await overlayDuplicates(page) : { opened: [], out: [] };
  const sticky = await stickyOverlap(page);
  const back = interactive ? await backKeepsPlace(page).catch((e) => ({ ran: false, out: [], error: String(e.message).split("\n")[0] })) : { ran: false, out: [] };
  const problems = [...overlays.out, ...sticky.out, ...back.out].map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`);
  if (back.error) problems.push(`[NOT CHECKED] Back: ${back.error}`);
  const ran = { overlays: overlays.opened, sticky: sticky.ran, back: back.ran, ...(!interactive ? { interactiveSkipped: "deployed read-only sweep" } : {}) };
  return { problems, ran };
}
