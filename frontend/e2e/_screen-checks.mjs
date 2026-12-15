// MEH-3816 — the checks a screenshot gets before it reaches Sapir.
//
// One owner for the in-page layout checks: they moved here verbatim from
// e2e/mobile-audit/mobile-audit.spec.ts (MEH-233), which now imports them.
// The screenshot-review skill (.agents/skills/screenshot-review/SKILL.md)
// runs screenChecks() on the same page it just captured.
//
// Not a spec: nothing here is matched by playwright.config.ts testMatch.
import AxeBuilder from "@axe-core/playwright";

/**
 * The 7 layout checks of MEH-233, evaluated in-page.
 * @param {import("@playwright/test").Page} page
 * @param {string} viewportName
 * @returns {Promise<{docW:number,W:number,H:number,viewport:string,out:{check:number,checkName:string,severity:string,detail:string}[]}>}
 */
export async function runLayoutChecks(page, viewportName) {
  return page.evaluate((vp) => {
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
      return clipped || tiny || /\bsr-only\b/.test(cls);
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
    const LOADING_RE = /(טוען|טעינת|בטעינה|Loading)[^\n]{0,24}(\.\.\.|…)\s*$/;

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

    // CHECK 3 — tap target below the floor. HIGH.
    // MEH-3816: the floor is docs/DESIGN.md «Interactive sizing minimums»:
    // 44×44 below md (768px), 32×32 from md up. Its documented exceptions are
    // skipped: a link inside running text (WCAG 2.5.8 inline) and the Leaflet
    // attribution. A hit area widened by an absolutely placed ::before/::after
    // (the house pattern) counts at its widened size.
    const FLOOR = W < 768 ? 44 : 32;
    const px = (v) => (/^-?[\d.]+px$/.test(v) ? parseFloat(v) : null);
    const hitSize = (el, r) => {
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
      const p = el.parentElement;
      if (!p || !["P", "LI", "SPAN", "LABEL", "TD", "DD"].includes(p.tagName)) return false;
      const own = (el.textContent || "").trim().length;
      return (p.textContent || "").trim().length > own + 15;
    };
    const small = [];
    let smallCount = 0;
    const interactive = document.querySelectorAll(
      'a,button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[onclick]'
    );
    interactive.forEach((el) => {
      if (!isVisible(el)) return;
      if (isScreenReaderOnly(el)) return;
      if (isInlineTextLink(el)) return;
      if (el.closest(".leaflet-control-attribution")) return;
      const r = el.getBoundingClientRect();
      const { w, h } = hitSize(el, r);
      if (w < FLOOR - 0.5 || h < FLOOR - 0.5) {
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
    const loadingText = Array.from(document.querySelectorAll("body *"))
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
  }, viewportName);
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
    const TEXTLIKE = ':is(input:not([type]),input[type="text"],input[type="search"])';
    const searches = Array.from(
      document.querySelectorAll(
        `input[type="search"],[role="searchbox"],input[data-testid*="search" i],[role="search"] ${TEXTLIKE},input[role="combobox"]`,
      ),
    )
      .filter((el) => el.getAttribute("role") !== "combobox" || el.closest('[role="search"]') ||
        SEARCH_WORD.test(`${el.getAttribute("data-testid") || ""} ${label(el)}`))
      .filter(isVisible);
    const uniqueSearches = [...new Set(searches)];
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

    return { out, metrics: { cls, firstScreenControls: firstScreen, searchFields: uniqueSearches.length } };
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
  const problems = [
    ...layout.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
    ...images.broken.map((s) => `[HIGH] Broken image: ${s}`),
    ...images.noAlt.map((s) => `[HIGH] Image without alt: ${s}`),
    ...axe.map((v) => `[${v.impact}] axe ${v.id} ×${v.count}: ${v.sample.join(" | ")}`),
    ...discovery.out.map((f) => `[${f.severity}] ${f.checkName}: ${f.detail}`),
  ];
  return { viewport: { width: layout.W, height: layout.H }, problems, layout, images, axe, discovery };
}
