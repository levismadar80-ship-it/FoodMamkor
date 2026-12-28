import { test, expect, type Page } from "./_cloudinary-stub";

/**
 * Spec:     site-sanity (MEH-2493)
 * Purpose:  the computed-style sweep that found MEH-2487 and MEH-2488, kept as a
 *           permanent gate so those defect classes cannot come back on any
 *           static page. Big sites run their one-off audits as CI checks for the
 *           same reason; one route per class (about.spec, hebrew-typography.spec)
 *           does not stop the next page from regressing.
 *
 *           Per route, over everything inside <main>:
 *             1. no Hebrew in a computed italic — no Hebrew face we ship has an
 *                italic, so the browser fakes a slant (MEH-2487);
 *             2. no letter-spaced Hebrew (DESIGN.md; MEH-2488);
 *             3. no Hebrew glyph rendered in a system face — measured with CDP
 *                `CSS.getPlatformFontsForNode`, the faces actually used, once per
 *                distinct (family, weight, style) so the walk stays cheap — one
 *                key resolves Hebrew to one face, so a sample per key is enough; the
 *                probe goes on the element of that key with the fewest typed
 *                symbols, so a symbol allowance cannot hide a stray face
 *                (MEH-2488: Hebrew inside .font-english fell to Liberation Serif);
 *             4. no active line-clamp switched off by its display (MEH-2487:
 *                `sm:block` beat `line-clamp-2`);
 *             5. no horizontal page scroll;
 *           Checks 6–7 cover every control in the document (header, footer and
 *           nav pill included), not only <main>:
 *             6. no interactive control outside the viewport's width — a control
 *                inside a horizontal scroller (a chip row) is skipped, it is
 *                reachable by scrolling (MEH-2514: «סינון» at x −11.6 at 320);
 *             7. no covered control — each one is scrolled to the viewport's
 *                middle and the element at its centre must be the control, a
 *                descendant, or its <label> (the MEH-2506 ✕ over «סינון»).
 *                Fixed chrome (nav pill, chat launcher) is out of scope at the
 *                middle by design; those overlaps are per-surface specs
 *                (MEH-2510 map.spec, MEH-2512 chat).
 *           And a second pass at 320×568 on the mobile project (checks 5 + 6)
 *           — the width the 28/10 phone sweep found both map bugs at (MEH-2515).
 * Control:  each route must render > 10 Hebrew-bearing elements in <main>, so a
 *           page that failed to render cannot pass every check by being empty;
 *           checks 6–7 must have measured > 3 controls, for the same reason.
 *           Every check is soft, so one failing route reports all of them.
 * Browser:  Chromium only — the face probe is CDP, which WebKit does not expose.
 * Routes:   static editorial and auth pages only — no API data, so the gate is
 *           deterministic. Both projects (375 mobile, 1440 desktop) run it.
 */

const ROUTES = [
  "/about",
  "/help",
  "/help/cancel",
  "/about/process",
  "/about/why-local",
  "/about/for-businesses",
  "/about/for-businesses/guides",
  "/about/for-businesses/guides/business-story",
  "/about/for-businesses/guides/customer-messages",
  "/about/for-businesses/guides/product-photography",
  "/about/for-businesses/guides/asking-for-reviews",
  "/about/for-businesses/guides/product-pricing",
  "/about/for-businesses/guides/getting-found",
  "/about/for-businesses/guides/seasonal-calendar",
  "/about/for-businesses/guides/delivery-days",
  "/about/for-businesses/guides/whatsapp-replies",
  "/about/for-businesses/guides/events-workshops",
  "/about/for-businesses/guides/getting-paid",
  "/about/for-businesses/guides/self-check",
  "/accessibility",
  "/privacy",
  "/terms",
  "/join",
  "/join/tools",
  "/join/compare",
  "/register/producer",
];

// Faces allowed to render text in a Hebrew-bearing element: Rubik (the site's
// type since MEH-3080, 15/12), and the older faces that the English lockup,
// canvases and any element outside the shared text roles still use.
// Source of truth: app/fonts.js — a face added there turns every route red here,
// naming the face in the failure, until it is added to this list.
const BRAND_FACES = /^(Rubik|Frank Ruhl Libre|Heebo|DM Sans|Cormorant Garamond)/i;

type Sweep = {
  hebrewCount: number;
  italic: string[];
  tracking: string[];
  clampOff: string[];
  overflowX: number;
  fontProbes: { id: string; symbols: number }[];
};

async function sweep(page: Page): Promise<Sweep> {
  return page.evaluate(() => {
    const HEB = /[֐-׿]/;
    const out: Sweep = { hebrewCount: 0, italic: [], tracking: [], clampOff: [], overflowX: 0, fontProbes: [] };
    const byKey = new Map<string, { el: HTMLElement; symbols: number }>();
    for (const el of document.querySelectorAll<HTMLElement>("main *")) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden") continue;
      const own = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? "")
        .join("")
        .trim();
      const label = `${el.tagName.toLowerCase()} «${own.slice(0, 30)}»`;
      if (cs.webkitLineClamp && cs.webkitLineClamp !== "none" && !["-webkit-box", "-webkit-inline-box", "flow-root"].includes(cs.display)) {
        out.clampOff.push(`${label} display=${cs.display}`);
      }
      if (!HEB.test(own)) continue;
      out.hebrewCount += 1;
      if (cs.fontStyle !== "normal") out.italic.push(label);
      // MEH-3690: no skip for the Google sign-in button any more (MEH-3688
      // had one): it is our own markup now, in our font, and checked like the rest.
      if (parseFloat(cs.letterSpacing) > 0) out.tracking.push(`${label} ${cs.letterSpacing}`);
      const key = `${cs.fontFamily}|${cs.fontWeight}|${cs.fontStyle}`;
      // Typed symbols («←», «★») have no glyph in any brand face and fall to a
      // system face by design; only glyphs beyond their count are a finding.
      const symbols = [...own].filter((ch) => !/[\u0590-\u05FFA-Za-z0-9\s.,:;!?'"()\[\]\-–—·״׳/&%+@#*]/.test(ch)).length;
      const prev = byKey.get(key);
      if (!prev || symbols < prev.symbols) byKey.set(key, { el, symbols });
    }
    let probe = 0;
    for (const { el, symbols } of byKey.values()) {
      probe += 1;
      el.setAttribute("data-sanity-probe", String(probe));
      out.fontProbes.push({ id: String(probe), symbols });
    }
    out.overflowX = document.documentElement.scrollWidth - window.innerWidth;
    return out;
  });
}

type Layout = { controls: number; offscreen: string[]; covered: string[]; overflowX: number };

/**
 * Checks 6–7, plus the page-scroll measure the 320 pass asserts (MEH-2515). `withCovered` is off for the 320 pass: the hit-test
 * scrolls every control, and covered-ness is not width-specific the way
 * off-screen is.
 */
async function layout(page: Page, withCovered: boolean): Promise<Layout> {
  return page.evaluate((withCovered) => {
    const CONTROL = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=checkbox], [role=switch]";
    const out = { controls: 0, offscreen: [] as string[], covered: [] as string[], overflowX: 0 };
    const label = (el: Element) =>
      `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30)}»`;
    // Reachable by scrolling something other than the page: a chip row.
    const inScroller = (el: Element) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if ((ox === "auto" || ox === "scroll") && a.scrollWidth > a.clientWidth) return true;
      }
      return false;
    };
    // The whole document, not just <main>: the header, footer and nav pill are
    // where a phone-width control most often falls off (and a static page has
    // as few as one control in <main>, too few for the control below).
    const controls = [...document.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      // MEH-3166: a control the browser is not rendering is not on the page to
      // be covered or off-screen — a link inside a CLOSED <details> answer keeps
      // a box (the closed slot is `content-visibility: hidden`) and was reported
      // as "covered" by the next question. checkVisibility() is false for that
      // and for display:none ancestors; the <summary> itself stays checked.
      if (typeof el.checkVisibility === "function" && !el.checkVisibility()) return false;
      // ≤ 1px boxes are sr-only (skip links, visually-hidden inputs).
      return r.width > 1 && r.height > 1 && cs.visibility !== "hidden" && !el.closest("[aria-hidden=true], [inert]");
    });
    out.controls = controls.length;
    const vw = document.documentElement.clientWidth;
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if ((r.left < -0.5 || r.right > vw + 0.5) && !inScroller(el)) {
        out.offscreen.push(`${label(el)} x ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
      }
    }
    if (withCovered) {
      const html = document.documentElement;
      const prior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      for (const el of controls) {
        if (inScroller(el)) continue;
        el.scrollIntoView({ block: "center", inline: "nearest" });
        // The FIRST line box, not the bounding rect: a link that wraps has a
        // bounding-rect centre between its two fragments, on the paragraph.
        const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) continue; // taller than the viewport
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || el.contains(hit)) continue;
        // Fixed/sticky chrome is out of scope (header above): a control near a
        // page edge cannot be centred and may legitimately sit under the nav
        // pill. Skip a hit inside fixed chrome the control is not part of.
        let chrome: Element | null = hit;
        while (chrome && !["fixed", "sticky"].includes(getComputedStyle(chrome).position)) chrome = chrome.parentElement;
        // Only CHROME-sized: a fixed layer at least half the viewport tall (a
        // modal backdrop, a stretched banner) is a real cover and still counts.
        if (chrome && !chrome.contains(el) && chrome.getBoundingClientRect().height < window.innerHeight / 2) continue;
        const labels = (el as HTMLInputElement).labels;
        if (labels && [...labels].some((l) => l.contains(hit))) continue;
        out.covered.push(`${label(el)} under ${label(hit)}`);
      }
      window.scrollTo(0, 0);
      html.style.scrollBehavior = prior;
    }
    out.overflowX = document.documentElement.scrollWidth - window.innerWidth;
    return out;
  }, withCovered);
}

// MEH-3880 (flaky 27/11, #5427 run 45991001696): the controls below plant
// nodes into <main>. Planted as soon as the h1 is visible, they can land on a
// server copy React has not yet taken over; when React commits, the planted
// button is gone and `layout` honestly reports nothing. Plant only once the
// h1 is React-owned (the `__reactFiber$` expando, as `_settled-field.ts` reads
// it, MEH-2323). Explicit bound: `waitForFunction` is not an action.
async function aboutHydrated(page: Page): Promise<void> {
  await expect(page.locator("main h1").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const h1 = document.querySelector("main h1");
      return !!h1 && Object.keys(h1).some((k) => k.startsWith("__reactFiber"));
    },
    undefined,
    { timeout: 15_000 },
  );
}

// If a planted node is gone when the probe runs, say so by name instead of
// letting the control fail as if the probe had stopped seeing.
async function stillPlanted(page: Page, texts: string[]): Promise<void> {
  const gone = await page.evaluate(
    (texts) => texts.filter((t) => ![...document.querySelectorAll("button")].some((b) => b.textContent === t)),
    texts,
  );
  expect(gone, "planted control removed from the page before the probe ran (MEH-3880)").toEqual([]);
}

async function strayFaces(page: Page, probes: Sweep["fontProbes"]): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const stray: string[] = [];
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
    for (const { id, symbols } of probes) {
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: `[data-sanity-probe="${id}"]` });
      if (!nodeId) continue;
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      const off = (fonts as { familyName: string; glyphCount: number }[]).filter((f) => !BRAND_FACES.test(f.familyName));
      const glyphs = off.reduce((a, f) => a + f.glyphCount, 0);
      if (glyphs > symbols) stray.push(`probe ${id}: ${off.map((f) => `${f.familyName} ×${f.glyphCount}`).join(", ")} (symbols ${symbols})`);
    }
  } finally {
    await cdp.detach();
  }
  await page.evaluate(() => document.querySelectorAll("[data-sanity-probe]").forEach((el) => el.removeAttribute("data-sanity-probe")));
  return stray;
}

test.describe("site sanity — Hebrew typesetting and layout on every static page (MEH-2493)", () => {
  // The probe's null is also its reassuring answer, so it ships with a control
  // (testing.md): plant one control of each defect class and require that
  // `layout` names both — if it ever stops seeing, this goes red first.
  test("control: the layout probe catches an off-screen and a covered control", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "same engine as the sweep");
    await page.goto("/about");
    await aboutHydrated(page);
    await page.evaluate(() => {
      const main = document.querySelector("main")!;
      const off = document.createElement("button");
      off.textContent = "planted-offscreen";
      // fixed: hanging off the left edge without widening the page, so the
      // rest of the layout (and every other control's position) is untouched.
      // rtl-ok: a physical left is the point — off the viewport's left edge.
      off.style.cssText = "position:fixed;top:200px;left:-60px;width:80px;height:30px";
      const wrap = document.createElement("div");
      wrap.style.cssText = "position:relative;margin:24px 0";
      const covered = document.createElement("button");
      covered.textContent = "planted-covered";
      const lid = document.createElement("div");
      lid.style.cssText = "position:absolute;inset:0;background:transparent";
      wrap.append(covered, lid);
      main.prepend(off, wrap);
    });
    await stillPlanted(page, ["planted-offscreen", "planted-covered"]);
    const l = await layout(page, true);
    expect(l.offscreen.join(" | ")).toContain("planted-offscreen");
    expect(l.covered.join(" | ")).toContain("planted-covered");
  });

  // The fixed-chrome skip above must not swallow a full-screen fixed layer.
  test("control: a full-screen fixed layer over a control is still reported", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "same engine as the sweep");
    await page.goto("/about");
    await aboutHydrated(page);
    await page.evaluate(() => {
      const btn = document.createElement("button");
      btn.textContent = "planted-under-fixed";
      document.querySelector("main")!.prepend(btn);
      const veil = document.createElement("div");
      veil.style.cssText = "position:fixed;inset:0;z-index:99999;background:transparent";
      document.body.append(veil);
    });
    await stillPlanted(page, ["planted-under-fixed"]);
    const l = await layout(page, true);
    expect(l.covered.join(" | ")).toContain("planted-under-fixed");
  });

  for (const path of ROUTES) {
    test(`${path}`, async ({ page, browserName }, info) => {
      test.skip(browserName !== "chromium", "the face probe is CDP, Chromium only");
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const s = await sweep(page);
      expect(s.hebrewCount, "control: the page renders Hebrew in <main>").toBeGreaterThan(10);
      expect.soft(s.italic, "Hebrew in a faked italic").toEqual([]);
      expect.soft(s.tracking, "letter-spaced Hebrew").toEqual([]);
      expect.soft(s.clampOff, "line-clamp switched off by display").toEqual([]);
      expect.soft(s.overflowX, "horizontal page scroll (px)").toBeLessThanOrEqual(0);
      expect(s.fontProbes.length, "control: at least one font probe ran").toBeGreaterThan(0);
      expect.soft(await strayFaces(page, s.fontProbes), "Hebrew-bearing text in a non-brand face").toEqual([]);

      // MEH-3987: an element that came in the server HTML is click-through
      // (`[data-prehydration] { pointer-events: none }`) until React mounts it,
      // so a hit test at the cookie banner's buttons lands on the footer below.
      // The heading is in the server HTML, so nothing above waits for React.
      // That fits what runs 46521674983 and 46545753536 reported («button
      // «קבלו הכל» under footer», first attempt only); it was not reproduced
      // locally, so this is the likely cause, not a proven one. Wait until no
      // such element is left; one that never mounts fails here, by name.
      await expect(page.locator("[data-prehydration]"), "an element is still waiting for React").toHaveCount(0, { timeout: 15_000 });
      const l = await layout(page, true);
      expect(l.controls, "control: the layout checks measured controls").toBeGreaterThan(3);
      expect.soft(l.offscreen, "control outside the viewport width").toEqual([]);
      expect.soft(l.covered, "control covered at its centre").toEqual([]);

      // MEH-2515: 320 is where the 28/10 sweep found the off-screen class.
      // Gated on the device, not the project's name, so a rename cannot
      // silently skip the pass (CI review, #3764).
      if (info.project.use.isMobile) {
        await page.setViewportSize({ width: 320, height: 568 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const n = await layout(page, false);
        expect(n.controls, "control (320): the layout checks measured controls").toBeGreaterThan(3);
        expect.soft(n.offscreen, "control outside the viewport width at 320").toEqual([]);
        expect.soft(n.overflowX, "horizontal page scroll at 320 (px)").toBeLessThanOrEqual(0);
      }
    });
  }
});
