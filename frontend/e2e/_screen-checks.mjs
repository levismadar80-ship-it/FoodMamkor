// MEH-3816 — the checks a screenshot gets before it reaches Sapir.
//
// One owner for the in-page layout checks: they moved here verbatim from
// e2e/mobile-audit/mobile-audit.spec.ts (MEH-233), which now imports them.
// The screenshot-review skill (.agents/skills/screenshot-review/SKILL.md)
// runs screenChecks() on the same page it just captured.
//
// Not a spec: nothing here is matched by playwright.config.ts testMatch.
import AxeBuilder from "@axe-core/playwright";
import TOWNS from "../lib/towns-holding-a-town.json" with { type: "json" };

/** A loading message the page still shows («טעינת מפה…»). One owner: the check
 * below reports it, and waitForLoadedState() waits for it to go. */
/** @type {string[]} */
const TOWNS_HOLDING_A_TOWN = TOWNS.towns;
const LOADING_SOURCE = String.raw`(טוען|טעינת|בטעינה|Loading)[^\n]{0,24}(\.\.\.|…)\s*$`;

/**
 * Wait until no loading message is drawn, then return true; false when one is
 * still there after `timeout` (it is then really stuck, and check 0 says so).
 * MEH-4778: «network idle» fires before a lazy block has drawn. Measured on
 * /map with a 6× slower CPU: idle at 0.8 s, the map at 2.6 s, so the capture
 * photographed «טעינת מפה…» and the reviewer reported a stuck map.
 * @param {import("@playwright/test").Page} page
 * @param {number} [timeout]
 */
export async function waitForLoadedState(page, timeout = 10_000) {
  try {
    await page.waitForFunction(
      (source) => {
        const re = new RegExp(source);
        return !Array.from(document.querySelectorAll("body *")).some(
          (el) =>
            el.children.length === 0 &&
            re.test((el.textContent || "").trim()) &&
            el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
            el.getBoundingClientRect().width > 2,
        );
      },
      LOADING_SOURCE,
      { timeout },
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The 7 layout checks of MEH-233, evaluated in-page.
 * @param {import("@playwright/test").Page} page
 * @param {string} viewportName
 * @returns {Promise<{docW:number,W:number,H:number,viewport:string,out:{check:number,checkName:string,severity:string,detail:string}[]}>}
 */
export async function runLayoutChecks(page, viewportName) {
  return page.evaluate(({ vp, loadingSource }) => {
    const out = [];
    const W = window.innerWidth;
    const H = window.innerHeight;

    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        s.visibility !== "hidden" &&
        s.display !== "none" &&
        s.opacity !== "0"
      );
    };
    // Visually-hidden helpers (sr-only skip links, screen-reader text) collapse
    // to ~1px or use clip/clip-path; they are a11y affordances, not real tap
    // targets — exclude from the < 44px count to avoid noise.
    const isScreenReaderOnly = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const clipped = s.clip === "rect(0px, 0px, 0px, 0px)" || /inset\(50%\)|circle\(0/.test(s.clipPath);
      const tiny = r.width <= 2 && r.height <= 2;
      const cls = typeof el.className === "string" ? el.className : "";
      // A link inside a sr-only block keeps its own size (/map's business list).
      return clipped || tiny || /\bsr-only\b/.test(cls) || !!el.closest(".sr-only");
    };
    // Leaflet map panes are intentionally larger than their clipping container
    // (tiles extend past the viewport by design) — not a layout defect.
    const isLeaflet = (el) =>
      !!el.closest(".leaflet-container,.leaflet-pane,.leaflet-map-pane") ||
      (typeof el.className === "string" &&
        /\bleaflet-/.test(el.className));
    const desc = (el) => {
      const tag = el.tagName.toLowerCase();
      const id = el.id ? `#${el.id}` : "";
      const cls =
        typeof el.className === "string" && el.className
          ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      const txt = (el.textContent || "").trim().slice(0, 30);
      return `${tag}${id}${cls}${txt ? ` "${txt}"` : ""}`;
    };

    // CHECK 1 — horizontal overflow (body.scrollWidth > viewport). CRITICAL.
    const docW = Math.max(
      document.documentElement.scrollWidth,
      document.body ? document.body.scrollWidth : 0
    );
    if (docW > W + 1) {
      // Find the widest offending elements that push past the viewport.
      const offenders = [];
      document.querySelectorAll("*").forEach((el) => {
        if (offenders.length >= 3) return;
        const r = el.getBoundingClientRect();
        if (r.right > W + 2 && r.width > 8 && isVisible(el)) {
          offenders.push(`${desc(el)} (right=${Math.round(r.right)})`);
        }
      });
      out.push({
        check: 1,
        checkName: "Horizontal overflow",
        severity: "CRITICAL",
        detail: `scrollWidth ${docW}px > viewport ${W}px (overflow ${docW - W}px). Offenders: ${offenders.join(" | ") || "n/a"}`,
      });
    }

    // MEH-3816: a loading message ("טוען…") is a state, not truncation. It is
    // reported once, as a sign the screen was measured before it settled.
    const LOADING_RE = new RegExp(loadingSource);

    // CHECK 2 — text ending "..." that is NOT a CSS ellipsis. HIGH.
    // CSS text-overflow:ellipsis is intentional and acceptable; a literal
    // trailing "..."/"…" in content without ellipsis styling is suspect.
    const ellipsisHits = [];
    document.querySelectorAll("p,span,a,h1,h2,h3,h4,h5,h6,li,button,div,small").forEach((el) => {
      if (ellipsisHits.length >= 5) return;
      if (el.children.length > 0) return; // leaf text only
      const t = (el.textContent || "").trim();
      if (!/(\.\.\.|…)$/.test(t)) return;
      if (isScreenReaderOnly(el) || LOADING_RE.test(t)) return; // MEH-3816
      const s = getComputedStyle(el);
      const cssEllipsis = s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none";
      if (!cssEllipsis && isVisible(el)) {
        ellipsisHits.push(`${desc(el)}`);
      }
    });
    if (ellipsisHits.length) {
      out.push({
        check: 2,
        checkName: "Unintentional truncation",
        severity: "HIGH",
        detail: `${ellipsisHits.length} element(s) end with literal "..." without CSS ellipsis: ${ellipsisHits.join(" | ")}`,
      });
    }

    // CHECK 2b — text the CSS cut (Sapir 15/12: «תל אב…» in the city button).
    // A control's label or a heading that the browser ends with "…" because the
    // box is narrower than the words. The literal check above cannot see it: the
    // DOM text is whole. WARN, not HIGH: a long business name on a card is cut
    // on purpose; a button label or a city name is the finding. Read the list.
    const cssCut = [];
    document.querySelectorAll("button,a,h1,h2,h3,label,[role=button],span").forEach((el) => {
      if (cssCut.length >= 8 || !isVisible(el) || isScreenReaderOnly(el)) return;
      const s = getComputedStyle(el);
      if (s.textOverflow !== "ellipsis" && s.webkitLineClamp === "none") return;
      const cut = s.textOverflow === "ellipsis" ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;
      if (cut) cssCut.push(`${desc(el)} ("${(el.textContent || "").trim().slice(0, 30)}")`);
    });
    if (cssCut.length) {
      out.push({
        check: 2.5,
        checkName: "Text cut by CSS",
        severity: "WARN",
        detail: `${cssCut.length} element(s) shown with "…" because the box is too narrow: ${cssCut.join(" | ")}`,
      });
    }

    // CHECK 3 — tap target below the floor. HIGH.
    // MEH-3816: the floor is docs/DESIGN.md «Interactive sizing minimums»:
    // 44×44 below md (768px), 32×32 from md up. Its documented exceptions are
    // skipped: a link inside running text (WCAG 2.5.8 inline) and the Leaflet
    // attribution. A hit area widened by an absolutely placed ::before/::after
    // (the house pattern) counts at its widened size.
    const FLOOR = W < 768 ? 44 : 32;
    // DESIGN.md «Documented exceptions»: the badge pills and «+N» on a business
    // card stay at 24px (WCAG 2.5.8 AA), because a bigger reach took the taps
    // meant for the card's photo (MEH-4162, MEH-4300). Under 24 is still a fault.
    const floorFor = (el) => (el.matches("button") && el.closest('[data-testid="card-badge-strip"]') ? 24 : FLOOR);
    const px = (v) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);
    // Also skipped, both in DESIGN.md «Documented exceptions»: a business name on
    // its card (the photo and the card body open the same page) and map pins
    // (their size is the map's, and the same businesses are listed beside it).
    const isExempt = (el) =>
      (el.tagName === "A" && !!el.closest('[data-testid="card-identity"]')) || !!el.closest(".leaflet-marker-icon");
    const hitSize = (el, r) => {
      // One of them must be big enough both ways: a wide label over a tall box
      // is not a 44×44 target.
      let best = ownHitSize(el, r);
      // A checkbox or radio takes the tap of its whole label row, and a trigger
      // the tap of the `.tap-area` drawn on its child.
      const label = /^(checkbox|radio|file)$/.test(el.type || "") ? el.labels?.[0] : null;
      for (const other of [label, ...el.querySelectorAll(".tap-area")]) {
        if (!other) continue;
        const o = ownHitSize(other, other.getBoundingClientRect());
        if (Math.min(o.w, o.h) > Math.min(best.w, best.h)) best = o;
      }
      return best;
    };
    const ownHitSize = (el, r) => {
      let w = r.width, h = r.height;
      for (const pseudo of ["::before", "::after"]) {
        const ps = getComputedStyle(el, pseudo);
        if (ps.content === "none" || ps.position !== "absolute") continue;
        const t = px(ps.top), b = px(ps.bottom), l = px(ps.left), rt = px(ps.right);
        if (t !== null && b !== null) h = Math.max(h, r.height - t - b);
        if (l !== null && rt !== null) w = Math.max(w, r.width - l - rt);
        const pw = px(ps.width), ph = px(ps.height);
        if (pw !== null) w = Math.max(w, pw);
        if (ph !== null) h = Math.max(h, ph);
      }
      return { w, h };
    };
    const isInlineTextLink = (el) => {
      if (el.tagName !== "A") return false;
      const hasOwnWords = (n) => [...n.childNodes].some((c) => c.nodeType === 3 && (c.textContent || "").trim() !== "");
      let p = el.parentElement;
      let words = !!p && hasOwnWords(p);
      // The sentence is the block around it: a link wrapped in its own <span>
      // (a term with its explanation beside it) is still inside that sentence.
      while (p && ["SPAN", "STRONG", "EM"].includes(p.tagName) && p.parentElement) {
        if ((p.textContent || "").trim().length > (el.textContent || "").trim().length + 15) break;
        p = p.parentElement;
        words ||= hasOwnWords(p);
      }
      if (!p || !["P", "LI", "SPAN", "LABEL", "TD", "DD"].includes(p.tagName)) return false;
      // Climbed past boxes that hold only the link: a row's name beside a
      // second <span> of details, not a sentence.
      if (p !== el.parentElement && !words) return false;
      const own = (el.textContent || "").trim().length;
      return (p.textContent || "").trim().length > own + 15;
    };
    const small = [];
    let smallCount = 0;
    const interactive = document.querySelectorAll(
      'a,button,input,select,textarea,summary,[role="button"],[role="link"],[role="tab"],[onclick]'
    );
    interactive.forEach((el) => {
      if (!isVisible(el) || isExempt(el)) return;
      if (isScreenReaderOnly(el)) return;
      if (isInlineTextLink(el)) return;
      if (el.closest(".leaflet-control-attribution")) return;
      const r = el.getBoundingClientRect();
      const { w, h } = hitSize(el, r);
      const floor = floorFor(el);
      if (w < floor - 0.5 || h < floor - 0.5) {
        smallCount++;
        if (small.length < 6) small.push(`${desc(el)} (${Math.round(w)}×${Math.round(h)})`);
      }
    });
    if (smallCount > 0) {
      out.push({
        check: 3,
        checkName: `Tap target < ${FLOOR}px`,
        severity: "HIGH",
        detail: `${smallCount} interactive element(s) below ${FLOOR}×${FLOOR}px. Samples: ${small.join(" | ")}`,
      });
    }

    // CHECK 4 — element clipped by overflow:hidden (content cut off). CRITICAL.
    const clipped = [];
    document.querySelectorAll("*").forEach((el) => {
      if (clipped.length >= 4) return;
      const s = getComputedStyle(el);
      const clipsX = s.overflowX === "hidden" || s.overflow === "hidden";
      if (!clipsX) return;
      if (isLeaflet(el)) return; // intentional map-pane bleed, not a defect
      // MEH-3816: a single-line CSS ellipsis (`truncate`) is a deliberate cut,
      // and a box whose content has no text is decoration (a blurred shape).
      if (s.textOverflow === "ellipsis") return;
      if (!(el.innerText || "").trim()) return;
      // content meaningfully wider than the clipping box → horizontally cut.
      if (el.scrollWidth > el.clientWidth + 8 && el.clientWidth > 40 && isVisible(el)) {
        clipped.push(`${desc(el)} (content ${el.scrollWidth}px > box ${el.clientWidth}px)`);
      }
    });
    if (clipped.length) {
      out.push({
        check: 4,
        checkName: "Clipped by overflow:hidden",
        severity: "CRITICAL",
        detail: `${clipped.length} element(s) clip horizontal content: ${clipped.join(" | ")}`,
      });
    }

    // CHECK 5 — open modal/dialog doesn't fit viewport. CRITICAL.
    const dialogs = document.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open]');
    dialogs.forEach((el) => {
      if (!isVisible(el)) return;
      const r = el.getBoundingClientRect();
      const overflowsRight = r.right > W + 2 || r.left < -2;
      const overflowsBottom = r.height > H + 2 && r.top < 0 && r.bottom > H;
      if (overflowsRight || r.width > W + 2 || overflowsBottom) {
        out.push({
          check: 5,
          checkName: "Modal exceeds viewport",
          severity: "CRITICAL",
          detail: `${desc(el)} rect ${Math.round(r.width)}×${Math.round(r.height)} at (${Math.round(r.left)},${Math.round(r.top)}) vs viewport ${W}×${H}`,
        });
      }
    });

    // CHECK 6 — fixed/sticky header or footer overlaps body content. HIGH.
    const bars = Array.from(
      document.querySelectorAll('header,footer,[role="banner"],[role="contentinfo"]')
    ).filter((el) => {
      const s = getComputedStyle(el);
      return (s.position === "fixed" || s.position === "sticky") && isVisible(el);
    });
    const main = document.querySelector("main");
    if (main && bars.length) {
      const mr = main.getBoundingClientRect();
      bars.forEach((bar) => {
        const br = bar.getBoundingClientRect();
        // Does the bar's band vertically intersect main's content band, AND
        // is main content actually painted under it (top above bar bottom)?
        const overlap = Math.min(br.bottom, mr.bottom) - Math.max(br.top, mr.top);
        const coversTop = br.top <= mr.top + 1 && br.bottom > mr.top + 4;
        const coversBottom = br.bottom >= mr.bottom - 1 && br.top < mr.bottom - 4;
        if (overlap > 6 && (coversTop || coversBottom)) {
          out.push({
            check: 6,
            checkName: "Header/footer overlaps body",
            severity: "HIGH",
            detail: `${desc(bar)} (band ${Math.round(br.top)}–${Math.round(br.bottom)}) overlaps <main> band ${Math.round(mr.top)}–${Math.round(mr.bottom)} by ${Math.round(overlap)}px`,
          });
        }
      });
    }

    // CHECK 7 — bottom nav / tab bar cut off (extends beyond viewport). CRITICAL.
    const navs = document.querySelectorAll('nav[aria-label]');
    navs.forEach((el) => {
      if (!isVisible(el)) return;
      const s = getComputedStyle(el);
      if (s.position !== "fixed" && s.position !== "sticky") return;
      const r = el.getBoundingClientRect();
      const cutRight = r.right > W + 2;
      const cutLeft = r.left < -2;
      const cutBottom = r.bottom > H + 2;
      // Also check the nav's own horizontal content overflow (items clipped).
      const itemsOverflow = el.scrollWidth > el.clientWidth + 4;
      if (cutRight || cutLeft || cutBottom || itemsOverflow) {
        out.push({
          check: 7,
          checkName: "Nav/tab bar cut off",
          severity: "CRITICAL",
          detail: `${desc(el)} rect (${Math.round(r.left)},${Math.round(r.top)})–(${Math.round(r.right)},${Math.round(r.bottom)}) vs viewport ${W}×${H}${itemsOverflow ? " | items overflow horizontally" : ""}`,
        });
      }
    });

    // MEH-3816: measured while a loading message was still on screen.
    // 28/12: with a modal window open, only the window counts. The page under it
    // is covered and does not scroll, so its scroll-loaded parts (the home
    // page's small map) say «טעינה» until the window closes.
    const windows = Array.from(document.querySelectorAll('[aria-modal="true"]')).filter(isVisible);
    const loadingText = (windows.length ? windows : [document.body])
      .flatMap((root) => [root, ...Array.from(root.querySelectorAll("*"))])
      .filter((el) => el.children.length === 0 && isVisible(el) && !isScreenReaderOnly(el))
      .map((el) => (el.textContent || "").trim())
      .find((t) => LOADING_RE.test(t));
    if (loadingText) {
      out.push({
        check: 0,
        checkName: "Still loading",
        severity: "WARN",
        detail: `"${loadingText.slice(0, 40)}" is on screen: wait for the loaded state and measure again`,
      });
    }

    return { docW, W, H, viewport: vp, out };
  }, { vp: viewportName, loadingSource: LOADING_SOURCE });
}

/**
 * Images that were asked for and did not load, and images with no alt.
 * @param {import("@playwright/test").Page} page
 */
export async function imageChecks(page) {
  return page.evaluate(() => {
    const broken = [];
    const noAlt = [];
    document.querySelectorAll("img").forEach((img) => {
      const src = (img.currentSrc || img.getAttribute("src") || "").slice(0, 80);
      if (img.complete && img.naturalWidth === 0 && src) broken.push(src);
      if (!img.hasAttribute("alt")) noAlt.push(src || "(no src)");
    });
    return { broken, noAlt };
  });
}

/**
 * axe on the current state of the page, WCAG A + AA, critical and serious only.
 * Differs from the 12-axe-a11y gate on purpose:
 * - color-contrast is included (the gate ignores it for known deferred pairs):
 *   a screenshot review wants to see it;
 * - no `wcag22aa`: its one rule, `target-size` (24px), would repeat the
 *   stricter 44px tap check above.
 * Same as the gate: Leaflet marker icons are excluded (unnamed markers,
 * tracked there).
 * @param {import("@playwright/test").Page} page
 */
export async function axeChecks(page) {
  const res = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude(".leaflet-marker-icon")
    .analyze();
  return res.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      count: v.nodes.length,
      sample: v.nodes.slice(0, 2).map((n) => n.target.join(" ")),
    }));
}

/**
 * Discovery-page checks (docs/qa/discovery-page-checklist.md): what the
 * layout checks above cannot see, because each element is fine on its own and
 * the problem is the page as a whole. Added 15/12/2026 after the home page
 * showed its search twice and no review caught it.
 *
 * - Two search fields on one screen (HIGH): the 15/12 case.
 * - The same label on two or three controls in <main>, less than one screen
 *   apart (WARN): «חיפוש» twice, «הצגה במפה» twice. A control inside a
 *   repeated item (li, article, a table row, role=listitem) is skipped, and
 *   so is a label on four or more controls: «הוסיפו למועדפים» on every card
 *   of a list is the list (staging /events, 15/12: ×6 on plain divs). A call
 *   to action repeated at the bottom of a long page is the landing-page
 *   pattern, not a duplicate (staging /join, 15/12: «מצטרפים» at y=398 and
 *   y=4683), so two copies a screen or more apart are not reported.
 * - The same heading text twice in <main> (WARN).
 * - Layout shift (HIGH above 0.1, web.dev's «good» line): CLS as web.dev
 *   scores it (largest session window) from the browser's buffered
 *   layout-shift entries, shifts right after input excluded. Chromium only;
 *   elsewhere `metrics.cls` is null (not measured), never a silent zero.
 * - Controls in the first screen: a count, for the reviewer (`metrics`).
 *   WARN only at 0: the first screen offers nothing to do. No upper line:
 *   the header and nav alone are 15–25 controls (staging, 15/12), so a
 *   count line would flag every page and mean nothing.
 * - Uneven heights in one row (WARN): boxed controls of up to 64px on one
 *   line of a flex row in <main> that differ by more than 2px.
 * @param {import("@playwright/test").Page} page
 */
export async function discoveryChecks(page) {
  return page.evaluate(async () => {
    const out = [];
    const H = window.innerHeight;
    const docW = document.documentElement.scrollWidth;
    // Also out: a copy the page hid from users (aria-hidden, inert) or moved
    // off the page (a closed drawer pushed sideways).
    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (el.closest('[aria-hidden="true"],[inert]')) return false;
      if (r.right <= 0 || r.left >= docW || r.bottom + scrollY <= 0) return false;
      return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
    };
    const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
    const label = (el) =>
      norm(el.getAttribute("aria-label")) ||
      norm(el.getAttribute("placeholder")) ||
      norm(el.innerText || el.textContent) ||
      norm(el.getAttribute("title")) ||
      norm(el.getAttribute("value"));
    const CONTROLS = 'a[href],button,input:not([type=hidden]),select,textarea,[role="button"],[role="link"],[role="tab"],[role="searchbox"],[role="combobox"]';
    const REPEATED = 'li,article,tr,[role="listitem"],[role="row"],[role="option"]';

    // 1 — more than one search field showing.
    // The site's own search fields come in three shapes: type=search, a text
    // combobox (HeroSearch.jsx: type=text role=combobox data-testid=hero-search)
    // and a text field inside role=search. A city or address combobox is not
    // a search field, so a combobox counts only with "search" in its test id
    // or a search word in its name or placeholder.
    const SEARCH_WORD = /search|חיפוש|חפש|מחפש/i;
    // «חפשו עיר…» in a form (/recommend) picks a place; it searches nothing.
    const PLACE_WORD = /עיר|יישוב|כתובת|\bcity\b|\btown\b|\baddress\b/i;
    const TEXTLIKE = ':is(input:not([type]),input[type="text"],input[type="search"])';
    const searches = Array.from(
      document.querySelectorAll(
        `input[type="search"],[role="searchbox"],input[data-testid*="search" i],[role="search"] ${TEXTLIKE},input[role="combobox"]`,
      ),
    )
      .filter((el) => el.getAttribute("role") !== "combobox" || el.closest('[role="search"]') ||
        (SEARCH_WORD.test(`${el.getAttribute("data-testid") || ""} ${label(el)}`) && !PLACE_WORD.test(label(el))))
      .filter(isVisible);
    // The header's search is a button that looks like a field and opens a
    // sheet, so a page with its own field next to it showed two searches and
    // this check saw one (the /help page, 23/12/2026). Not while a dialog is
    // open: the sheet covers the button that opened it.
    const dialogOpen = [...document.querySelectorAll('[aria-modal="true"]')].some(isVisible);
    const pills = dialogOpen ? [] : [...document.querySelectorAll('header button[data-testid^="header-search"]')].filter(isVisible);
    // A filter over a list already on the page (a long menu, the orders, the
    // category picker) does not compete with the site search: Wolt keeps both.
    // Two of the page's own fields still count.
    const LIST_FILTERS = '[data-testid="product-search"],[data-testid="orders-search"],[data-testid="order-products-search"],[data-testid="category-search"]';
    const besidePill = searches.filter((el) => !el.matches(LIST_FILTERS));
    const uniqueSearches = [...new Set(besidePill.length ? [...pills, ...searches] : searches)];
    if (uniqueSearches.length > 1) {
      out.push({
        severity: "HIGH",
        checkName: "Search shown twice",
        detail: `${uniqueSearches.length} visible search fields: ${uniqueSearches
          .slice(0, 3)
          .map((el) => `"${label(el).slice(0, 30)}" at y=${Math.round(el.getBoundingClientRect().top + scrollY)}`)
          .join(" | ")}`,
      });
    }

    // 2 — the same label on two controls in <main>.
    const main = document.querySelector("main") || document.body;
    const groups = new Map();
    main.querySelectorAll(CONTROLS).forEach((el) => {
      if (!isVisible(el) || el.closest(REPEATED)) return;
      const l = label(el);
      if (!l || l.length < 2) return;
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l).push(el);
    });
    const pageY = (el) => el.getBoundingClientRect().top + scrollY;
    const dupControls = [...groups.entries()].filter(([, els]) => {
      if (els.length < 2 || els.length > 3) return false;
      const ys = els.map(pageY).sort((p, q) => p - q);
      return ys.some((y, i) => i > 0 && y - ys[i - 1] < H);
    });
    if (dupControls.length) {
      out.push({
        severity: "WARN",
        checkName: "Same label on two controls",
        detail: dupControls
          .slice(0, 5)
          .map(([l, els]) => `"${l.slice(0, 30)}" ×${els.length} (y=${els.map((e) => Math.round(e.getBoundingClientRect().top + scrollY)).join(",")})`)
          .join(" | "),
      });
    }

    // 3 — the same heading text twice in <main>.
    const heads = new Map();
    main.querySelectorAll("h1,h2,h3").forEach((h) => {
      if (!isVisible(h) || h.closest(REPEATED)) return;
      const t = norm(h.innerText);
      if (!t) return;
      heads.set(t, (heads.get(t) || 0) + 1);
    });
    const dupHeads = [...heads.entries()].filter(([, n]) => n > 1);
    if (dupHeads.length) {
      out.push({
        severity: "WARN",
        checkName: "Same heading twice",
        detail: dupHeads.slice(0, 5).map(([t, n]) => `"${t.slice(0, 40)}" ×${n}`).join(" | "),
      });
    }

    // 3b — a tab and the heading right under its row say the same words
    // («מוצרים» twice on a business page, 28/12): neither of the two checks
    // above compares a control with a heading.
    const NEAR_TAB = 140;
    const tabRows = [...main.querySelectorAll('nav,[role="tablist"]')].filter(isVisible);
    const tabHeads = [...main.querySelectorAll("h1,h2,h3")].filter((h) => isVisible(h) && h.getBoundingClientRect().width > 1);
    const echoed = tabRows.flatMap((row) => {
      const names = new Set([...row.querySelectorAll('a,button,[role="tab"]')].map((el) => norm(el.innerText)).filter(Boolean));
      const bottom = row.getBoundingClientRect().bottom;
      return tabHeads.filter((h) => {
        const gap = h.getBoundingClientRect().top - bottom;
        return names.has(norm(h.innerText)) && gap >= 0 && gap < NEAR_TAB;
      });
    });
    if (echoed.length) {
      out.push({
        severity: "WARN",
        checkName: "Tab name repeated as heading",
        detail: echoed.slice(0, 5).map((h) => `"${norm(h.innerText).slice(0, 40)}" at y=${Math.round(pageY(h))}`).join(" | "),
      });
    }

    // 4 — layout shift, from the buffered entries, scored as web.dev's CLS:
    // the largest session window (shifts less than 1 s apart, 5 s at most).
    let cls = null;
    const sources = [];
    if ((PerformanceObserver.supportedEntryTypes || []).includes("layout-shift")) {
      const entries = await new Promise((resolve) => {
        let po = null;
        const finish = (list) => {
          if (po) po.disconnect();
          resolve(list);
        };
        po = new PerformanceObserver((l) => finish(l.getEntries()));
        po.observe({ type: "layout-shift", buffered: true });
        // No entries at all: the callback never fires. A busy page can also
        // deliver late, so the fallback waits a full second, not a frame.
        setTimeout(() => finish(po.takeRecords()), 1000);
      });
      let best = 0, win = 0, start = -1, prev = -1;
      for (const e of entries.filter((x) => !x.hadRecentInput).sort((x, y) => x.startTime - y.startTime)) {
        if (start < 0 || e.startTime - prev > 1000 || e.startTime - start > 5000) {
          win = 0;
          start = e.startTime;
        }
        win += e.value;
        prev = e.startTime;
        best = Math.max(best, win);
        for (const src of e.sources || []) {
          if (sources.length < 3 && src.node && src.node.nodeType === 1) {
            const n = src.node;
            const c = typeof n.className === "string" ? n.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
            sources.push(`${n.tagName.toLowerCase()}${c ? "." + c : ""} (${e.value.toFixed(3)})`);
          }
        }
      }
      cls = Math.round(best * 1000) / 1000;
      if (cls > 0.1) {
        out.push({
          severity: "HIGH",
          checkName: "Layout shift",
          detail: `CLS ${cls} > 0.1 since load. Moved: ${sources.join(" | ") || "n/a"}`,
        });
      }
    }

    // 5 — controls in the first screen.
    const firstScreen = Array.from(document.querySelectorAll(CONTROLS)).filter((el) => {
      if (!isVisible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.top + scrollY < H && r.bottom + scrollY > 0;
    }).length;
    if (firstScreen === 0) {
      out.push({ severity: "WARN", checkName: "Nothing to do in the first screen", detail: `0 controls above y=${H}` });
    }

    // 6 — controls drawn as boxes in one row, at different heights (Sapir
    // 23/12: a 46px switch beside 38px chips on /events). A switch (tablist,
    // radiogroup, group) with its own frame is one box. Flex rows only.
    const FRAME = '[role="tablist"],[role="radiogroup"],[role="group"]';
    const isBox = (el) => {
      const s = getComputedStyle(el);
      const clear = (c) => c === "transparent" || /^rgba\(.*, 0\)$/.test(c);
      return (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor)) || !clear(s.backgroundColor);
    };
    // Not standing in the row itself: laid over it, inside a column (a wrapper
    // taller than a control) or inside another frame (a search pill's button).
    const apart = (el, row) => {
      for (let n = el; n && n !== row; n = n.parentElement) {
        if (/absolute|fixed/.test(getComputedStyle(n).position)) return true;
        if (n !== el && (n.getBoundingClientRect().height > 64 || isBox(n))) return true;
      }
      return false;
    };
    const uneven = new Set();
    main.querySelectorAll("*").forEach((row) => {
      const s = getComputedStyle(row);
      if (!s.display.includes("flex") || s.flexDirection.startsWith("column")) return;
      const boxes = Array.from(row.querySelectorAll(`a[href],button,select,input:not([type=checkbox]):not([type=radio]):not([type=hidden]),${FRAME}`))
        .filter((el) => isVisible(el) && isBox(el) && !apart(el, row));
      const own = boxes.filter((el) => !boxes.some((b) => b !== el && b.contains(el)));
      // Over 64px it is a card or a tile, not a control.
      const sizes = own.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.height <= 64);
      for (const first of sizes) {
        const mid = first.r.top + first.r.height / 2;
        const line = sizes.filter(({ r }) => Math.abs(r.top + r.height / 2 - mid) < 12);
        const hs = line.map(({ r }) => r.height);
        if (line.length > 1 && Math.max(...hs) - Math.min(...hs) > 2) {
          uneven.add(line.slice(0, 6).map(({ el, r }) => `"${label(el).slice(0, 20)}" ${Math.round(r.height)}px`).join(", "));
        }
      }
    });
    if (uneven.size) {
      out.push({ severity: "WARN", checkName: "Uneven heights in one row", detail: [...uneven].slice(0, 4).join(" | ") });
    }

    return { out, metrics: { cls, firstScreenControls: firstScreen, searchFields: uniqueSearches.length } };
  });
}

/**
 * Where a page's main actions sit on a computer screen (WARN). Added 16/12/2026
 * after the business page's AI-assistant entry sat ~1.6 screens down in the
 * main column while the side column beside it was empty from y≈560: the
 * phone/desktop parity check (spec 69) compares WHICH controls appear, never
 * WHERE, so it could not see it.
 *
 * Runs at widths of 1024 and up only (below that the page is one column).
 * A key action is found two ways, so a copy change cannot hide it:
 * - by a stable test id (KEY_ACTION_IDS): the business contact card, the
 *   on-site order button, the AI-assistant entry, the event/workshop sign-up
 *   button, the /join button;
 * - by its words (KEY_ACTION_LABEL): «להזמנה», «להרשמה», «אני רוצה
 *   להצטרף», «לשריין…», «מצטרפים», «שליחת הודעה בוואטסאפ», «התקשרו»…
 *   A control inside a repeated item (a card in a list) is not a page's main
 *   action and is skipped; so is a fixed bar (it is always on screen). A
 *   sticky side column is measured where it sits on load.
 *
 * It flags a key action whose top is below the first screen while a column
 * beside it (a grid or flex sibling that does not overlap it sideways) has
 * its last text, image, control or drawn box at least MIN_GAP px higher, and
 * that end is inside the first screen or half a screen or more above the
 * action: there was room for the action where the visitor already looks. NN/g's eye-tracking: the first screen gets 57% of
 * viewing time, the second 17% (nngroup.com/articles/scrolling-and-attention).
 * A key action below the fold with no column beside it is only listed in
 * `metrics.keyActions`, for the reviewer: a long one-column page is a design
 * choice, not a measurable fault.
 * @param {import("@playwright/test").Page} page
 */
export async function placementChecks(page) {
  return page.evaluate(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const MIN_DESKTOP = 1024;
    const MIN_GAP = 120;
    const MIN_COLUMN_W = 160;
    const MIN_FIRST_SCREEN_OVERLAP = 24;
    const out = [];
    const keyActions = [];
    if (W < MIN_DESKTOP || H <= 0 || window.scrollX !== 0 || window.scrollY !== 0) {
      return { out, metrics: { keyActions, measured: false } };
    }

    const KEY_ACTION_IDS = [
      ["contact", '[data-testid="contact-card"]'],
      ["order", '[data-testid="site-order-cta"]'],
      ["assistant", '[data-testid="business-chat-prompt"]'],
      ["sign-up", '[data-testid="registration-open"]'],
      ["join", '[data-testid="join-cta"]'],
    ];
    const KEY_ACTION_LABEL =
      /^(להזמנה|הזמנה ב|להזמנת מקום|להרשמה|הרשמה ל|הרשמה בוואטסאפ|אני רוצה להצטרף|כניסה להצטרפות|להצטרף לרשימת|לשריין|פותחים חנות|הצטרפו|שליחת הודעה בוואטסאפ|התקשרו|לשאול את)/;
    const CONTROLS = 'a[href],button,[role="button"]';
    const REPEATED = 'li,tr,[role="listitem"],[role="row"],[role="option"]';
    const EXCLUDED = 'nav,[role="navigation"],[inert],[hidden],[aria-hidden="true"],[role="dialog"],dialog';
    const inRepeatedItem = (el) => {
      if (el.closest(REPEATED)) return true;
      // A standalone event/business article can contain the page's action.
      for (let item = el.closest("article"); item; item = item.parentElement?.closest("article")) {
        if ([...(item.parentElement?.children || [])].some((other) => other !== item && other.matches("article"))) {
          return true;
        }
      }
      return false;
    };
    const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width <= 1 || r.height <= 1 || s.visibility !== "visible" || s.display === "none") return false;
      for (let n = el; n; n = n.parentElement) {
        if (getComputedStyle(n).opacity === "0") return false;
      }
      return true;
    };
    const pinned = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        // Fixed only: a sticky column sits at its natural place on load, and
        // that place is what the first screen shows.
        if (getComputedStyle(n).position === "fixed") return true;
      }
      return false;
    };
    const pageTop = (el) => el.getBoundingClientRect().top;

    const main = document.querySelector("main") || document.body;
    const found = new Map();
    const eligible = (el) => !found.has(el) && !el.closest(EXCLUDED) &&
      isVisible(el) && !pinned(el) && !inRepeatedItem(el) &&
      ![...found.keys()].some((outer) => outer.contains(el));
    // querySelectorAll returns document order, so an eligible named container
    // wins over a named descendant regardless of selector priority.
    main.querySelectorAll(KEY_ACTION_IDS.map(([, sel]) => sel).join(",")).forEach((el) => {
      if (!eligible(el)) return;
      const [kind] = KEY_ACTION_IDS.find(([, sel]) => el.matches(sel));
      found.set(el, kind);
    });
    main.querySelectorAll(CONTROLS).forEach((el) => {
      if (!eligible(el)) return;
      const l = norm(el.getAttribute("aria-label")) || norm(el.innerText || el.textContent);
      if (KEY_ACTION_LABEL.test(l)) found.set(el, `"${l.slice(0, 30)}"`);
    });

    /** Bottom (page y) of the last text or image inside `col`. */
    const contentBottom = (col) => {
      let bottom = pageTop(col);
      const walker = document.createTreeWalker(col, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim() || !n.parentElement || !isVisible(n.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.height > 0) bottom = Math.max(bottom, r.bottom);
      }
      // Images and controls, and a drawn box (a card's background or border,
      // a map tile pane): all of it is something on the screen.
      const drawn = (el) => {
        const s = getComputedStyle(el);
        const bg = s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent";
        return bg || s.backgroundImage !== "none" || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0;
      };
      // The column itself too: an aside that carries the card's background.
      [col, ...col.querySelectorAll("*")].forEach((el) => {
        if (!isVisible(el)) return;
        if (el.matches("img,svg,video,canvas,iframe,input,select,textarea,button") || drawn(el)) {
          bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
        }
      });
      return bottom;
    };

    /** The columns beside `el`: siblings of one of its ancestors that sit next to it, not above or below. */
    const besideColumns = (el) => {
      for (let a = el; a && a !== document.body && a.parentElement; a = a.parentElement) {
        const display = getComputedStyle(a.parentElement).display;
        if (!/^(?:(?:inline-)?(?:grid|flex)|(?:inline|block) (?:grid|flex))$/.test(display)) continue;
        if (!isVisible(a) || pinned(a)) continue;
        const ra = a.getBoundingClientRect();
        const sibs = [...a.parentElement.children].filter((s) => {
          if (s === a || !isVisible(s) || pinned(s)) return false;
          const position = getComputedStyle(s).position;
          if (position === "absolute" || position === "fixed") return false;
          const rs = s.getBoundingClientRect();
          const apart = rs.right <= ra.left + 1 || rs.left >= ra.right - 1;
          const sameBand = Math.min(H, rs.bottom, ra.bottom) - Math.max(0, rs.top, ra.top) >= MIN_FIRST_SCREEN_OVERLAP;
          return apart && sameBand && rs.width >= MIN_COLUMN_W;
        });
        if (sibs.length) return sibs;
      }
      return [];
    };

    // One warning per kind: a row of cards with the same «להרשמה» button is
    // one finding, not one per card.
    const flagged = new Set();
    for (const [el, kind] of found) {
      const y = Math.round(pageTop(el));
      const row = { kind, y, screens: Math.round((y / H) * 10) / 10, sideEmptyFrom: null };
      if (y >= H) {
        const cols = besideColumns(el);
        if (cols.length) {
          const sideBottom = Math.round(Math.max(...cols.map(contentBottom)));
          row.sideEmptyFrom = sideBottom;
          // Room beside it inside the first screen, or room that would lift
          // it by half a screen or more (a side card that ends just past the
          // fold, 1024×768 on the business page: 792 vs an action at 1303).
          const gap = y - sideBottom;
          if (gap >= MIN_GAP && (sideBottom < H || gap >= H / 2) && !flagged.has(kind)) {
            flagged.add(kind);
            out.push({
              severity: "WARN",
              checkName: "Main action below the first screen beside an empty column",
              detail: `${kind} at y=${y} (${row.screens} screens down, first screen ${H}px); the column beside it is empty from y=${sideBottom} (${gap}px)`,
            });
          }
        }
      }
      keyActions.push(row);
    }
    return { out, metrics: { keyActions, measured: true } };
  });
}

/**
 * Numbers that sit side by side but not on one line (Sapir 23/12, MEH-4467).
 *
 * The dashboard's «7 הימים האחרונים» strip drew its rating 14 px above the
 * three counters beside it, because a label over one number took one more
 * line than its neighbours. It overflows nothing and overlaps nothing, so no
 * other check here sees it. This one reads every big number (STAT_MIN_FONT px
 * and up, digits only: a count, a price, a percent, «—») and compares it with
 * the next one beside it: same size, boxes side by side, their middles less than one and a
 * half number heights apart, and off by more than STAT_TOLERANCE px.
 *
 * Skipped: numbers inside a repeated item (cards in a list may differ in
 * height by design) and numbers more than STAT_NEAR px apart sideways.
 * It does not judge labels that start at different heights over aligned
 * numbers; that is for the eye (screenshot-review, item 2).
 * @param {import("@playwright/test").Page} page
 */
export async function numberRowChecks(page) {
  return page.evaluate(() => {
    const STAT_MIN_FONT = 18;
    const STAT_TOLERANCE = 3;
    const STAT_NEAR = 320;
    const NUMBER = /^[\s\u200e\u200f\u2066-\u2069]*(?:[₪$€+−-]?\s*\d[\d,.]*\s*[%₪$€+]?|—)[\s\u200e\u200f\u2066-\u2069]*$/;
    const REPEATED = 'li,tr,article,[role="listitem"],[role="row"]';
    const out = [];
    const main = document.querySelector("main") || document.body;
    const seen = [];
    main.querySelectorAll("*").forEach((el) => {
      // The outermost element that holds nothing but the number.
      if (!NUMBER.test(el.textContent || "") || el.closest(REPEATED) || el.closest('[aria-hidden="true"],svg')) return;
      if (el.parentElement && el.parentElement !== main && NUMBER.test(el.parentElement.textContent || "")) return;
      // Its size is that of the innermost wrapper: <div><p class="text-2xl">28</p></div>.
      let inner = el;
      while (inner.children.length === 1) inner = inner.children[0];
      const s = getComputedStyle(inner);
      if (s.visibility !== "visible" || parseFloat(s.fontSize) < STAT_MIN_FONT) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return;
      seen.push({ text: (el.textContent || "").trim(), size: s.fontSize, r });
    });
    const pairs = [];
    for (let i = 0; i < seen.length; i++) {
      for (let j = i + 1; j < seen.length; j++) {
        const a = seen[i];
        const b = seen[j];
        if (a.size !== b.size) continue;
        const gap = Math.max(a.r.left - b.r.right, b.r.left - a.r.right);
        const off = Math.abs((a.r.top + a.r.bottom) / 2 - (b.r.top + b.r.bottom) / 2);
        if (gap < 0 || gap > STAT_NEAR) continue;
        if (off > STAT_TOLERANCE && off < Math.max(a.r.height, b.r.height) * 1.5) {
          pairs.push(`"${a.text}" and "${b.text}" ${Math.round(off)}px apart at y=${Math.round(Math.min(a.r.top, b.r.top) + scrollY)}`);
        }
      }
    }
    if (pairs.length) {
      out.push({ severity: "WARN", checkName: "Numbers side by side not on one line", detail: pairs.slice(0, 3).join(" | ") });
    }
    return { out, metrics: { numbers: seen.length } };
  });
}

/**
 * A small button that takes a whole row of every card (Sapir 24/12, MEH-4467).
 *
 * The «הוספה» button of the search results sat alone on a row of its own, in
 * card after card, beside a price line with room for it. It overflows nothing
 * and is big enough to tap, so no other check here sees it. This one reads
 * every button and boxed or underlined link inside a repeated item (a sibling with the
 * same tag and classes), and reports one that is narrower than
 * LONE_MAX_SHARE of the item and has nothing beside it, when two items or
 * more of the same list have one.
 *
 * Phone widths only (under 768). A WARN: a row of its own can be the right
 * choice (a reply link under a review), so the eye decides.
 * Not seen: a card shown once or under LONE_MIN_ITEM px high, cards whose
 * classes differ by state, a wide button, a control inside a dialog or the
 * card's own header or footer, and a button beside a photo as tall as the card.
 * @param {import("@playwright/test").Page} page
 */
export async function loneButtonChecks(page) {
  return page.evaluate(() => {
    const PHONE_MAX = 768;
    const LONE_MAX_SHARE = 0.6;
    const LONE_MIN_ITEM = 60;
    const LONE_MAX_HEIGHT = 70;
    if (window.innerWidth >= PHONE_MAX) return { out: [], metrics: { measured: false, controls: 0 } };
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 4 && r.height > 4 && s.visibility === "visible" && s.opacity !== "0";
    };
    const looksLikeControl = (el) => {
      if (el.tagName === "BUTTON") return true;
      const s = getComputedStyle(el);
      return s.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(s.borderTopWidth) > 0 || s.textDecorationLine.includes("underline");
    };
    const main = document.querySelector("main") || document.body;
    // Sections and forms that share a class are parts of a page, not cards.
    const canBeCard = (el) => !/^(SECTION|FORM|FIELDSET)$/.test(el.tagName);
    // Counted once per parent, so a list of thousands stays linear.
    const twinsByParent = new Map();
    const twinsOf = (el) => {
      const parent = el.parentElement;
      if (!twinsByParent.has(parent)) {
        const counts = new Map();
        for (const x of parent.children) {
          if (!shown(x)) continue;
          const kind = `${x.tagName}|${x.className}`;
          counts.set(kind, (counts.get(kind) || 0) + 1);
        }
        twinsByParent.set(parent, counts);
      }
      return twinsByParent.get(parent).get(`${el.tagName}|${el.className}`) || 0;
    };
    const itemOf = (el) => {
      for (let p = el.parentElement; p && p !== main && p.parentElement; p = p.parentElement) {
        if (canBeCard(p) && p.getBoundingClientRect().height > LONE_MIN_ITEM && twinsOf(p) >= 2) return p;
      }
      return null;
    };
    // Every line of text, picture and control of the item that is not the button.
    const othersIn = (item, el) => {
      const rects = [];
      const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (el.contains(n) || !n.data.trim() || !shown(n.parentElement)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        rects.push(...range.getClientRects());
      }
      item.querySelectorAll("img,svg,input,select,textarea,button,a").forEach((m) => {
        if (!el.contains(m) && !m.contains(el) && shown(m)) rects.push(m.getBoundingClientRect());
      });
      return rects;
    };
    let controls = 0;
    const found = new Map();
    main.querySelectorAll('button,a[href],[role="button"]').forEach((el) => {
      if (!shown(el) || !looksLikeControl(el) || el.closest('nav,header,footer,[role="dialog"],[aria-hidden="true"]')) return;
      const item = itemOf(el);
      if (!item) return;
      controls++;
      const r = el.getBoundingClientRect();
      const box = item.getBoundingClientRect();
      if (r.height > LONE_MAX_HEIGHT || r.width > box.width * LONE_MAX_SHARE) return;
      const others = othersIn(item, el);
      const beside = others.some((o) => Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > Math.min(o.height, r.height) * 0.4);
      if (!others.length || beside) return;
      const text = (el.innerText || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 40);
      // One list is one finding, whatever its buttons say: «סגירת הקבוצה» in one card, «הגדרות» in the next.
      const key = item.parentElement;
      const hit = found.get(key) || { text, items: new Set(), w: Math.round(r.width), card: Math.round(box.width), h: Math.round(r.height), y: Math.round(r.top + scrollY) };
      hit.items.add(item);
      found.set(key, hit);
    });
    const hits = [...found.values()].filter((f) => f.items.size >= 2);
    const out = hits.length
      ? [{
          severity: "WARN",
          checkName: "Small button alone on a row, card after card",
          detail: hits.slice(0, 3).map((f) => `"${f.text}" ${f.w}px of ${f.card}px, ${f.h}px high, in ${f.items.size} cards from y=${f.y}`).join(" | "),
        }]
      : [];
    return { out, metrics: { measured: true, controls } };
  });
}

/**
 * Buttons of one card that do not look like a set (Sapir 25/12, MEH-4467).
 *
 * On the finished order page the green «שליחת הודעה בוואטסאפ» and the outlined
 * «קבלת עדכונים» stood one under the other in one card, each as wide as its own
 * words. The code guard (ButtonRowGuard.test.js) reads one component at a time
 * and the two came from two components, so only the drawn page shows it.
 *
 * Reads every button and button-like link with words, by the card that holds
 * it (the nearest ancestor with its own edge or fill, or a dialog), and reports:
 *  1. two that stand one right under the other and differ in width or height;
 *  2. two filled (dark, light words) ones with different words in one card.
 * Side by side at different heights is discoveryChecks' «Uneven heights in one
 * row». A WARN: the eye decides.
 * A «נסו שוב» with a shape of its own right above a form's send button is
 * case 1 too (Sapir 25/12); inside the message, as text, it has no shape.
 * Outside a card (a message page, a form drawn on the page) only case 1 is
 * measured, by the nearest section, form, article or list item.
 * Not seen: icon-only buttons, tabs, switches, a field
 * that opens a picker, chips (three or more on a wrapping line), and a row that holds two buttons above or below one.
 * @param {import("@playwright/test").Page} page
 */
export async function buttonGroupChecks(page) {
  return page.evaluate(() => {
    const NEAR = 24; // px between two buttons that read as one set
    const SAME_WIDTH = 4;
    const SAME_HEIGHT = 2;
    const CARD_MIN_WIDTH = 200;
    const MAX_HEIGHT = 80; // taller is a tile, not a button
    const MIN_HEIGHT = 28; // lower is a badge pill (24px, DESIGN.md «Documented exceptions»)
    const CHIPS = 3; // a wrapping line of three or more is a set of choices, each as wide as its words
    const DARK = 0.4;
    const ICON = 48;
    const parse = (/** @type {string} */ c) => {
      const v = (c.match(/[\d.]+/g) || []).map(Number);
      return { rgb: v.slice(0, 3), a: v.length > 3 ? v[3] : 1 };
    };
    // Chromium hands back oklab()/color() for some fills; a canvas turns any into rgb.
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const rgbOf = (/** @type {string} */ color) => {
      if (!pen || /^rgb/.test(color)) return parse(color);
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = color;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return { rgb: [r, g, b], a: a / 255 };
    };
    const light = (/** @type {string} */ color) => {
      const { rgb: [r, g, b] } = rgbOf(color);
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    };
    const shown = (/** @type {Element} */ el) => {
      const r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };
    const hasEdge = (/** @type {CSSStyleDeclaration} */ s) =>
      parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && rgbOf(s.borderTopColor).a > 0;
    const isBox = (/** @type {Element} */ el) => {
      const s = getComputedStyle(el);
      return hasEdge(s) || rgbOf(s.backgroundColor).a > 0;
    };
    const main = document.querySelector("main") || document.body;
    const cardOf = (/** @type {Element} */ el) => {
      for (let p = el.parentElement; p && p !== document.body && p !== main; p = p.parentElement) {
        if (p.matches('[role="dialog"],dialog')) return p;
        const r = p.getBoundingClientRect();
        if (r.width >= CARD_MIN_WIDTH && r.height > MAX_HEIGHT && isBox(p)) return p;
      }
      return null;
    };
    const PICK = '[role="tablist"],[role="radiogroup"],[role="listbox"],[role="menu"],[role="toolbar"],nav,header,footer,[aria-hidden="true"]';
    const words = (/** @type {HTMLElement} */ el) => (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40);
    /** @type {Map<Element, { text: string, r: DOMRect, filled: boolean }[]>} */
    const byCard = new Map();
    /** @type {Set<Element>} */
    const loose = new Set();
    let buttons = 0;
    document.querySelectorAll('main button,main a[href],main [role="button"],[role="dialog"] button,[role="dialog"] a[href]').forEach((node) => {
      const el = /** @type {HTMLElement} */ (node);
      if (!shown(el) || !isBox(el) || !words(el)) return;
      if (el.closest(PICK) || el.matches('[aria-pressed],[aria-selected],[role="switch"],[role="radio"],[role="checkbox"],[aria-haspopup="dialog"]')) return;
      const line = el.parentElement;
      const items = line && line.matches("ul,ol,li") ? line.closest("ul,ol") : line;
      if (items && items.childElementCount >= CHIPS && getComputedStyle(items).flexWrap === "wrap") return;
      const r = el.getBoundingClientRect();
      if (r.height > MAX_HEIGHT || r.height < MIN_HEIGHT) return;
      if (r.width <= ICON && r.height <= ICON && el.querySelector("svg")) return; // a round icon button; its words are for a screen reader
      const card = cardOf(el);
      // On the page itself there is no card: the nearest block of the page stands in, for sizes only.
      const set = card || el.closest("section,form,article,li") || main;
      if (!card) loose.add(set);
      buttons++;
      const s = getComputedStyle(el);
      const filled = rgbOf(s.backgroundColor).a > 0.9 && light(s.backgroundColor) < DARK && light(s.color) > light(s.backgroundColor);
      byCard.set(set, [...(byCard.get(set) || []), { text: words(el), r, filled }]);
    });
    const uneven = [];
    const twoFilled = [];
    for (const [holder, set] of byCard) {
      const inRow = (/** @type {DOMRect} */ r) => set.filter((b) => Math.min(b.r.bottom, r.bottom) - Math.max(b.r.top, r.top) > 4).length;
      const single = set.filter((b) => inRow(b.r) === 1).sort((a, b) => a.r.top - b.r.top);
      for (let i = 1; i < single.length; i++) {
        const a = single[i - 1];
        const b = single[i];
        const gap = b.r.top - a.r.bottom;
        if (gap < 0 || gap > NEAR || a.r.right <= b.r.left || b.r.right <= a.r.left) continue;
        const dw = Math.abs(a.r.width - b.r.width);
        const dh = Math.abs(a.r.height - b.r.height);
        if (dw > SAME_WIDTH || dh > SAME_HEIGHT) {
          const size = (/** @type {DOMRect} */ r) => `${Math.round(r.width)}×${Math.round(r.height)}`;
          uneven.push(`"${a.text}" ${size(a.r)} above "${b.text}" ${size(b.r)} at y=${Math.round(a.r.top + scrollY)}`);
        }
      }
      if (loose.has(holder)) continue;
      const filled = [...new Set(set.filter((b) => b.filled).map((b) => b.text))];
      if (filled.length > 1) twoFilled.push(filled.slice(0, 3).map((t) => `"${t}"`).join(" and "));
    }
    const out = [];
    if (uneven.length) {
      out.push({ severity: "WARN", checkName: "Buttons one under the other, not one size", detail: uneven.slice(0, 3).join(" | ") });
    }
    if (twoFilled.length) {
      out.push({ severity: "WARN", checkName: "Two filled buttons in one card", detail: twoFilled.slice(0, 3).join(" | ") });
    }
    return { out, metrics: { buttons } };
  });
}

/**
 * One name in a row of tabs or links that does not look like the others
 * (Sapir 26/12, MEH-4467).
 *
 * «צפייה בחנות» sat at the end of the dashboard tabs with its own padding and
 * the assistant button beside it in green, in a row where every other name was
 * grey. buttonGroupChecks skips a nav on purpose, and skips anything with no
 * edge or fill, so nothing looked at this row.
 *
 * Reads every line of names inside a nav or a tablist and compares size,
 * weight, colour, height and the space beside the words. What most of the line
 * shares (three names or more, over half) is the rule; a name off it is reported.
 * A WARN: the eye decides.
 * Not seen: the current name's colour and weight, a boxed button in the row
 * (a call to action), an icon alone, a name at the 44px floor (its space is the
 * floor's), the space in a row of equal slots, a row of fewer than four, and names outside a nav or a tablist.
 * @param {import("@playwright/test").Page} page
 */
export async function navRowChecks(page) {
  return page.evaluate(() => {
    const MIN_NAMES = 4;
    const FLOOR = 48;
    const TOLERANCE = 2;
    const clear = (/** @type {string} */ c) => c === "transparent" || /[,/]\s*0\)$/.test(c);
    const found = [];
    let names = 0;
    document.querySelectorAll('nav,[role="tablist"]').forEach((row) => {
      /** @type {{ text: string, top: number, bottom: number, width: number, looks: Record<string, string | number | null> }[]} */
      const items = [];
      row.querySelectorAll('a[href],button,[role="tab"]').forEach((node) => {
        const el = /** @type {HTMLElement} */ (node);
        if (el.closest('nav,[role="tablist"]') !== row || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
        const text = (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40);
        const s = getComputedStyle(el);
        const boxed = !clear(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && !clear(s.borderTopColor));
        const r = el.getBoundingClientRect();
        if (!text || boxed || r.width < 4 || r.height < 4) return;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => {
          const box = n.parentElement?.getBoundingClientRect();
          return n.textContent?.trim() && box && box.width > 4 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        });
        // The longest text is the name; a count or a dot beside it is not.
        let word = null;
        while (walker.nextNode()) if (!word || (walker.currentNode.textContent || "").length > (word.textContent || "").length) word = walker.currentNode;
        if (!word?.parentElement) return;
        const t = getComputedStyle(word.parentElement);
        const range = document.createRange();
        range.selectNodeContents(el);
        const inner = range.getBoundingClientRect();
        const current = el.matches('[aria-current]:not([aria-current="false"]),[aria-selected="true"],[aria-pressed="true"]');
        items.push({
          text, top: r.top, bottom: r.bottom, width: r.width,
          looks: {
            "text size": parseFloat(t.fontSize),
            weight: current ? null : t.fontWeight,
            colour: current ? null : t.color,
            height: Math.round(r.height),
            "space beside the words": r.width <= FLOOR ? null : Math.round((r.width - inner.width) / 2),
          },
        });
      });
      names += items.length;
      /** @type {(typeof items)[]} */
      const lines = [];
      for (const item of items) {
        const line = lines.find(([first]) => Math.min(first.bottom, item.bottom) - Math.max(first.top, item.top) > (item.bottom - item.top) / 2);
        if (line) line.push(item);
        else lines.push([item]);
      }
      for (const line of lines.filter((l) => l.length >= MIN_NAMES)) {
        // Most names in slots of one width (the phone's bottom bar): the space is what the word leaves.
        const widths = line.map((i) => i.width);
        const fixed = widths.some((w) => widths.filter((o) => Math.abs(o - w) <= TOLERANCE).length * 2 > widths.length);
        for (const look of Object.keys(line[0].looks)) {
          if (fixed && look === "space beside the words") continue;
          const seen = line.filter((i) => i.looks[look] !== null);
          const same = (/** @type {any} */ a, /** @type {any} */ b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= TOLERANCE : a === b);
          const groups = seen.map((i) => seen.filter((o) => same(o.looks[look], i.looks[look])));
          const rule = groups.sort((a, b) => b.length - a.length)[0];
          if (!rule || rule.length < 3 || rule.length * 2 <= seen.length) continue;
          for (const odd of seen.filter((i) => !rule.includes(i))) {
            found.push(`"${odd.text}" ${look} ${odd.looks[look]}, the others ${rule[0].looks[look]}, at y=${Math.round(odd.top + scrollY)}`);
          }
        }
      }
    });
    const out = found.length
      ? [{ severity: "WARN", checkName: "One name in a row of tabs or links looks different", detail: found.slice(0, 4).join(" | ") }]
      : [];
    return { out, metrics: { names } };
  });
}

/**
 * The same number of the same thing, said twice in one place (Sapir 26/12,
 * MEH-4467: «ל־3 יישובים» and right under it «לכל אזורי המשלוח (3 יישובים)»).
 *
 * Each text was right alone; only the drawn page had both, and only on a
 * desktop, where the closed row's summary stands over its open details. So
 * this reads what is painted: a number (or «שני», «שתי») with a plural noun,
 * and a second painted text of the same section, card or row that says it too.
 *
 * Skipped: words between which a card or a row of a list stands (two cards may
 * both have 3 products), lengths of time, and a «הצגת כל 6 הביקורות» button:
 * its number is what the tap brings.
 * The day of a pickup or a delivery counts too («איסוף ביום חמישי» right above
 * «האיסוף הבא: יום חמישי 31.12», Sapir 27/12): the same day with the same word.
 * So does one line that says a place twice («נקודת איסוף באבן יהודה · אבן יהודה»).
 * Not covered: a repeat with no number or day in it («לכל הארץ» twice); for the
 * delivery rows __tests__/BusinessInfo.test.jsx holds it.
 * @param {import("@playwright/test").Page} page
 */
export async function repeatedFactChecks(page) {
  return page.evaluate((/** @type {string[]} */ towns) => {
    const PLACE = 'section,article,li,tr,dialog,[role="dialog"],[role="listitem"],[role="row"],[id^="section-"],[data-testid*="card"]';
    const FACT = /(?:^|[^\d.,:/–-])(?:[לבהמכש]{1,2}[־-]?)?(\d{1,3}|שני|שתי)\s+(ה?[א-ת]{2,}(?:ים|ות))(?![א-ת])/g;
    // The nearest «איסוף» or «משלוח» before the day; «הזמנות עד יום רביעי» is another day.
    const HANDOVER_DAY = /(איסוף|משלוח)(?:(?!איסוף|משלוח|הזמנ| עד ).)*?יום (ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?![א-ת])/g;
    // A name that ends in a day («דוכן השוק · יום חמישי») says when, without saying what.
    const DAY_PART = /^ב?יום (ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)$/;
    const partsOf = (text) => text.split(/ ?[·•] ?/).filter(Boolean);
    // «נקודת איסוף באבן יהודה · אבן יהודה»: one part of a line is the end of another.
    // «גן יבנה · יבנה» is two towns.
    const saidInLine = (text) => {
      const parts = partsOf(text);
      return parts.filter((part, i) => /[א-ת]{2}/.test(part) && parts.some((other, j) => i !== j
        && ((other === part && j < i) || other === `ב${part}` || ((other.endsWith(` ${part}`) || other.endsWith(` ב${part}`)) && !towns.some((town) => town.endsWith(` ${part}`) && other.endsWith(town))))));
    };
    // Lengths of time, and the size of a pack in a product's name («אלפחורס, 12 יחידות»).
    const TIME = new Set(["ימים", "שעות", "דקות", "שניות", "שבועות", "חודשים", "יחידות"]);
    const SHOW_ALL = /^הצגת\s/;
    const factsOf = (text) => {
      const found = new Set();
      for (const [, n, word] of text.matchAll(FACT)) {
        const noun = word.length > 4 ? word.replace(/^ה/, "") : word;
        // «יום שני בשעות 10:00» is a week day, not two hours.
        if (!TIME.has(noun) && !TIME.has(word.replace(/^[בלמו]/, ""))) found.add(`${/\d/.test(n) ? n : 2} ${noun}`);
      }
      for (const [, what, day] of text.matchAll(HANDOVER_DAY)) found.add(`${what} יום ${day}`);
      const parts = partsOf(text);
      for (const part of parts.length > 1 ? parts : []) {
        const day = part.match(DAY_PART)?.[1];
        if (day) for (const what of ["איסוף", "משלוח"]) found.add(`${what} יום ${day}`);
      }
      return found;
    };
    const lines = new Map();
    const said = new Map();
    const inLine = [];
    let blocks = 0;
    const main = document.querySelector("main") || document.body;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      let el = walker.currentNode.parentElement;
      // A button is its own line even when it is inline-block beside other text.
      while (el && el !== main) {
        const { display } = getComputedStyle(el);
        if (!display.startsWith("inline") || (display !== "inline" && el.matches('button,a,summary,[role="button"]'))) break;
        el = el.parentElement;
      }
      if (el) lines.set(el, `${lines.get(el) || ""}${walker.currentNode.textContent}`);
    }
    for (const [el, raw] of lines) {
      if (el.closest('option,script,style,noscript,svg,[aria-hidden="true"],.sr-only')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2 || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const text = raw.replace(/\s+/g, " ").trim();
      if (!text || SHOW_ALL.test(text)) continue;
      blocks += 1;
      for (const part of saidInLine(text)) inLine.push({ severity: "WARN", checkName: "Same words twice in one line", detail: `«${part}»: "${text.slice(0, 80)}"` });
      const place = el.closest(PLACE) || main;
      for (const fact of factsOf(text)) {
        if (!said.has(place)) said.set(place, new Map());
        const here = said.get(place);
        here.set(fact, [...(here.get(fact) || []), text.slice(0, 60)]);
      }
    }
    const out = inLine;
    for (const here of said.values()) {
      for (const [fact, texts] of here) {
        if (texts.length > 1) out.push({ severity: "WARN", checkName: "Same fact twice", detail: `«${fact}»: ${texts.slice(0, 3).map((t) => `"${t}"`).join(" and ")}` });
      }
    }
    return { out, metrics: { blocks } };
  }, TOWNS_HOLDING_A_TOWN);
}

/**
 * A section heading (h2, h3) pressed under the block before it (Sapir 27/12:
 * «עכשיו בעונה» 5px under the green band, 29px above its own cards). A heading
 * stands closer to what it opens than to what it closes.
 *
 * Found when the painted block above (a fill of another colour, or a border)
 * is under 24px away AND nearer than the content below by a step (8px). One short line right
 * over the heading (an eyebrow) counts as part of it.
 *
 * Skipped: a photo above (it belongs to its heading), the name on a business
 * or product card (article, li), blocks outside the heading's own card, sticky and fixed bars, a closed <details>.
 * Not covered: a heading too close to plain text above it.
 * @param {import("@playwright/test").Page} page
 */
export async function headingSpaceChecks(page) {
  return page.evaluate(() => {
    const TIGHT = 24;
    const STEP = 8;
    const EYEBROW_GAP = 12;
    const EYEBROW_HEIGHT = 28;
    const MIN_BLOCK = 8;
    const main = document.querySelector("main") || document.body;
    const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true });
    const floats = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (/fixed|sticky/.test(getComputedStyle(e).position)) return true;
      }
      return false;
    };
    const clear = (c) => c === "transparent" || /, 0\)$/.test(c);
    const behind = (el) => {
      for (let e = el.parentElement; e; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        if (!clear(c)) return c;
      }
      return "rgb(255, 255, 255)";
    };
    const inkOf = (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    const blocks = [];
    const photos = [];
    const texts = [];
    main.querySelectorAll("*").forEach((el) => {
      if (el.closest("svg") || !visible(el)) return;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height >= MIN_BLOCK) {
        const fill = !clear(s.backgroundColor) && s.backgroundColor !== behind(el);
        const line = parseFloat(s.borderBottomWidth) > 0 && !clear(s.borderBottomColor);
        // The plate a photo lies on is the photo.
        const photo = el.matches("img,video,canvas") ? el : el.querySelector("img,video,canvas");
        const p = photo?.getBoundingClientRect();
        if (p && p.width * p.height >= 0.8 * r.width * r.height) photos.push({ el, r });
        else if (fill || line) blocks.push({ el, r });
      }
      if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
        const ink = inkOf(el);
        if (ink.width > 1 && ink.height > 1) texts.push({ el, r: ink });
      }
    });
    const found = [];
    let headings = 0;
    main.querySelectorAll("h2,h3").forEach((h) => {
      if (!visible(h) || floats(h) || h.closest('article,li,[role="listitem"]')) return;
      const ink = inkOf(h);
      if (ink.width < 2 || ink.height < 2) return;
      headings += 1;
      // querySelectorAll walks top-down, so the last block holding it is the nearest.
      const card = blocks.filter((b) => b.el !== h && b.el.contains(h)).pop()?.el;
      const near = ({ el, r }) =>
        !el.contains(h) && !h.contains(el) && (!card || card.contains(el))
        && Math.min(r.right, ink.right) - Math.max(r.left, ink.left) > 8 && !floats(el);
      const above = [...blocks, ...photos].filter((b) => b.r.bottom <= ink.top + 1 && near(b)).sort((a, b) => b.r.bottom - a.r.bottom)[0];
      const below = [...blocks, ...photos, ...texts].filter((b) => b.r.top >= ink.bottom - 1 && near(b)).sort((a, b) => a.r.top - b.r.top)[0];
      if (!above || !below || photos.includes(above)) return;
      const between = texts.filter((t) => t.r.top >= above.r.bottom - 1 && t.r.bottom <= ink.top + 2 && near(t));
      if (between.some((t) => ink.top - t.r.bottom > EYEBROW_GAP || t.r.height > EYEBROW_HEIGHT)) return;
      const top = Math.min(ink.top, ...between.map((t) => t.r.top));
      const over = Math.round(top - above.r.bottom);
      const under = Math.round(below.r.top - ink.bottom);
      if (over < TIGHT && under - over >= STEP) {
        found.push(`"${(h.textContent || "").trim().slice(0, 40)}" ${over}px under the block above, ${under}px over its own content, at y=${Math.round(ink.top + scrollY)}`);
      }
    });
    const out = found.map((detail) => ({ severity: "WARN", checkName: "Heading pressed under the block above it", detail }));
    return { out, metrics: { headings } };
  });
}

/**
 * Words or a control that hang loose between two cards (Sapir 30/12, the order
 * page: «פרטי המוכר» stood on the page ground between the business's card and
 * the help card, and belonged to neither). A part added later lands in the next
 * free spot; on a page made of cards it goes in the card of its subject, or
 * gets a heading of its own.
 *
 * Found when, among the children of one container, a child with words and no
 * heading, that is no card and holds none, has a card before it and one after.
 *
 * Skipped: cards in a row or a grid, a sticky or fixed bar, a dialog, a lone
 * separator word, a closed fold or a band with a ground of its own, and a line
 * at least twice as near to one card as to the other (a photo's caption): the
 * eye already gives it an owner. Not covered: a part inside the wrong card, and a loose part
 * before the first card or after the last.
 * @param {import("@playwright/test").Page} page
 */
export async function looseBetweenCardsChecks(page) {
  return page.evaluate(() => {
    const MIN_RADIUS = 8;
    const MIN_CARD = 60;
    const WIDE = 0.8;
    const MIN_WORD = 4;
    const main = document.querySelector("main") || document.body;
    const visible = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })
      && el.getBoundingClientRect().height > 1 && el.getBoundingClientRect().width > 1;
    const clear = (c) => c === "transparent" || /, 0\)$/.test(c);
    const NEARER = 2;
    const drawn = (el) => {
      const s = getComputedStyle(el);
      return !clear(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0);
    };
    const isCard = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return drawn(el) && parseFloat(s.borderTopLeftRadius) >= MIN_RADIUS && r.height >= MIN_CARD
        && r.width >= WIDE * (el.parentElement?.getBoundingClientRect().width ?? 0);
    };
    const holdsCard = (el) => isCard(el) || [...el.querySelectorAll("*")].some((x) => visible(x) && isCard(x));
    const found = [];
    let containers = 0;
    [main, ...main.querySelectorAll("*")].forEach((box) => {
      if (box.closest('svg,nav,[role="dialog"],[role="listbox"]')) return;
      const kids = [...box.children].filter((k) => visible(k) && !/fixed|sticky|absolute/.test(getComputedStyle(k).position));
      if (kids.length < 3) return;
      const cards = kids.map(holdsCard);
      if (cards.filter(Boolean).length < 2) return;
      containers += 1;
      kids.forEach((kid, i) => {
        const words = (kid.innerText || "").trim().replace(/\s+/g, " ");
        const before = cards.lastIndexOf(true, i - 1);
        const after = cards.indexOf(true, i + 1);
        if (cards[i] || i === 0 || words.length < MIN_WORD || before < 0 || after < 0) return;
        if (kid.matches("h1,h2,h3,h4") || kid.querySelector("h1,h2,h3,h4")) return;
        if (!kid.matches("button,a") && drawn(kid)) return; // a fold, a band
        const r = kid.getBoundingClientRect();
        // One under the other, not beside it.
        if (kids[before].getBoundingClientRect().bottom > r.top + 1 || kids[after].getBoundingClientRect().top < r.bottom - 1) return;
        const above = r.top - kids[before].getBoundingClientRect().bottom;
        const below = kids[after].getBoundingClientRect().top - r.bottom;
        if (before === i - 1 && after === i + 1 && Math.max(above, below) >= NEARER * Math.max(Math.min(above, below), 1)) return;
        found.push(`"${words.slice(0, 60)}" at y=${Math.round(r.top + scrollY)}`);
      });
    });
    const out = found.map((detail) => ({ severity: "WARN", checkName: "Loose between two cards", detail }));
    return { out, metrics: { containers } };
  });
}

/**
 * Everything a screenshot review measures, in one call.
 * `problems` is the list to read; an empty list means the measurable half
 * passed, not that the screen is right (the checklist is the other half).
 * @param {import("@playwright/test").Page} page
 * @param {string} [label]
 */
export async function screenChecks(page, label = "") {
  const layout = await runLayoutChecks(page, label);
  const images = await imageChecks(page);
  const axe = await axeChecks(page);
  const discovery = await discoveryChecks(page);
  const placement = await placementChecks(page);
  const numberRows = await numberRowChecks(page);
  const loneButtons = await loneButtonChecks(page);
  const buttonGroups = await buttonGroupChecks(page);
  const navRows = await navRowChecks(page);
  const repeatedFacts = await repeatedFactChecks(page);
  const headingSpace = await headingSpaceChecks(page);
  const looseParts = await looseBetweenCardsChecks(page);
  const problems = [
    ...layout.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...images.broken.map((s) => `[HIGH] Broken image: ${s}`),
    ...images.noAlt.map((s) => `[HIGH] Image without alt: ${s}`),
    ...axe.map((v) => `[${v.impact}] axe ${v.id} ×${v.count}: ${v.sample.join(" | ")}`),
    ...discovery.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...placement.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...numberRows.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...loneButtons.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...buttonGroups.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...navRows.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...repeatedFacts.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...headingSpace.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...looseParts.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
  ];
  return { viewport: { width: layout.W, height: layout.H }, problems, layout, images, axe, discovery, placement, numberRows, loneButtons, buttonGroups, navRows, repeatedFacts, headingSpace, looseParts };
}
