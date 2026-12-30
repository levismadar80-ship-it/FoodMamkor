/**
 * Module:   _text-scale
 * Purpose:  Enlarge a page's text the way a reader's text-size setting does
 *           (the root font grows, the screen does not) and say what no longer
 *           fits: a control past either side of the screen, a page that
 *           scrolls sideways and what stretches it, a column squeezed
 *           to a few letters, and the words (or the icon) of two
 *           controls in one row drawn over each other.
 * Does NOT: read a control inside a row that scrolls sideways (scrolling
 *           reaches it), a map's pins, a control hidden from everyone, or one
 *           clipped to 1px for screen readers.
 * Related:  94-every-page-big-text.spec.ts (every page) ·
 *           44-text-scale.spec.ts (the six pages of MEH-2522; its own reader
 *           stays until #7576, which corrects it, has landed) ·
 *           _state-checks.ts (every window any flow opens)
 * History:  MEH-4467 (creation).
 */
import type { Page } from "@playwright/test";

export type TextScaleReading = {
  rootPx: number;
  /** How many controls were measured: 0 means the page was not there. */
  controls: number;
  /** Pixels the page is wider than the screen. */
  overflowX: number;
  offscreen: string[];
  /** In a window or a fixed bar taller than the screen, with nothing to scroll: no finger reaches it. */
  unreachable: string[];
  /** What reaches past the edge, read only when the page is too wide. */
  wide: string[];
  /** Text in a column so narrow that a word breaks in the middle. */
  squeezed: string[];
  /** Words that the edge of a card or a row cuts off, with no «…» and nothing to scroll. */
  cut: string[];
  /** Two controls of one row whose words or icons cover each other. */
  overlapping: string[];
};

/** Set the text size and wait two frames for the layout. */
export async function scaleText(page: Page, size: string): Promise<void> {
  await page.evaluate(async (s) => {
    document.documentElement.style.fontSize = s;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, size);
}

/**
 * In the page. Self-contained (no imports, no outer names): _state-checks.ts
 * also puts it in every page as text. `scope`: only what is inside it.
 */
export function textScaleReader(scope: Element | null): TextScaleReading {
  const CONTROLS = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab]";
  const SQUEEZED_EM = 2;
  const ICON_MAX = 64;
  const root = document.documentElement;
  // Against clientWidth, never innerWidth: a phone browser grows innerWidth
  // to fit a page that is too wide, so «scrollWidth - innerWidth» said 0 on
  // pages 14 to 260 px too wide (measured 24/12/2026). And against the
  // root's own box, whose right edge is the start of a Hebrew page.
  const width = root.clientWidth;
  const right = root.getBoundingClientRect().right;
  const left = right - width;
  const ancestors = (el: Element) => {
    const list: Element[] = [];
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) list.push(a);
    return list;
  };
  // A window that scrolls down can scroll sideways too, without anyone asking
  // for it (`overflow-y: auto` sets both): that is a window that does not fit.
  const WINDOW = "dialog, [role=dialog]";
  // Judged for the control inside: a table that scrolls sideways is still one
  // for its own buttons while a window drawn inside it is open.
  // The press area of a chip hangs a few pixels under its row (8), which is no scroll down.
  const isWindow = (el: Element, control: Element) => {
    const w = control.closest(WINDOW);
    return el.matches(WINDOW) || Boolean(w && (el.contains(w) || el.scrollHeight > el.clientHeight + 8));
  };
  const scrollsSideways = (control: Element) => (el: Element) =>
    !isWindow(el, control) && ["auto", "scroll"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth;
  // A list or a table head kept for screen readers only: clipped to a 1px box.
  const clippedAway = (el: Element) =>
    ancestors(el).some((a) => {
      const r = a.getBoundingClientRect();
      return (r.width <= 1 || r.height <= 1) && getComputedStyle(a).overflowX === "hidden";
    });
  const past = (r: DOMRect) => r.left < left - 0.5 || r.right > right + 0.5;
  // Never the words themselves: the nightly run reads staging, admin pages
  // too, and its log is public. The words are in the failure's screenshot.
  const name = (el: Element, r: DOMRect) => {
    const letters = (el.getAttribute("aria-label") || el.textContent || "").trim().length;
    const cls = String(el.getAttribute("class") ?? "").slice(0, 70);
    const where = el.closest("[data-testid]")?.getAttribute("data-testid") ?? "";
    return `${el.tagName.toLowerCase()} (${letters} letters) @${where} [${Math.round(r.left - left)}, ${Math.round(r.right - left)}] of ${width} class="${cls}"`;
  };

  const out = { rootPx: parseFloat(getComputedStyle(root).fontSize), controls: 0, overflowX: scope ? 0 : root.scrollWidth - width, offscreen: [] as string[], unreachable: [] as string[], wide: [] as string[], squeezed: [] as string[], cut: [] as string[], overlapping: [] as string[] };
  for (const el of (scope ?? document).querySelectorAll(CONTROLS)) {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1 || getComputedStyle(el).visibility === "hidden") continue;
    if (el.closest("[aria-hidden=true], [inert], .leaflet-container") || clippedAway(el)) continue;
    out.controls += 1;
    if (past(r) && !ancestors(el).some(scrollsSideways(el))) out.offscreen.push(name(el, r));
    const inBox = ancestors(el);
    const fixed = inBox.findIndex((a) => getComputedStyle(a).position === "fixed");
    const above = fixed < 0 ? [] : inBox.slice(0, fixed + 1);
    const scrollsDown = (a: Element) => ["auto", "scroll"].includes(getComputedStyle(a).overflowY) && a.scrollHeight > a.clientHeight;
    // A pixel or two of a border may be out; half a control may not.
    const middle = r.top + r.height / 2;
    if (fixed >= 0 && (middle < 0 || middle > root.clientHeight) && !above.some(scrollsDown)) out.unreachable.push(name(el, r));
  }

  const seen = (el: Element) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !el.closest("[inert], .sr-only, .leaflet-container") && !clippedAway(el);
  // «…», a clamp and a row that scrolls say that there is more; a plain edge does not.
  const saysMore = (a: Element, css: CSSStyleDeclaration) =>
    css.textOverflow === "ellipsis" || css.webkitLineClamp !== "none" ||
    (["auto", "scroll"].includes(css.overflowX) && a.scrollWidth > a.clientWidth);
  const cutBy = (node: Text, box: Element) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const drawnLines = [...range.getClientRects()].filter((r) => r.width > 2);
    for (const a of [box, ...ancestors(box)]) {
      const css = getComputedStyle(a);
      if (saysMore(a, css)) return false;
      if (css.overflowX !== "visible") {
        const edge = a.getBoundingClientRect();
        if (edge.width <= 1) return false; // for screen readers only
        if (drawnLines.some((r) => r.left < edge.left - 2 || r.right > edge.right + 2)) return true;
      }
      if (css.position === "fixed") return false; // nothing above a window clips it
    }
    return false;
  };
  const words = document.createTreeWalker(scope ?? document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const node = words.currentNode as Text;
    const box = node.parentElement;
    if (!box || !seen(box)) continue;
    if (/[\p{L}\p{N}]/u.test(node.data) && !box.closest("[aria-hidden=true]") && cutBy(node, box)) out.cut.push(name(box, box.getBoundingClientRect()));
    // A name in a two-column card may break one long word; a column under two letters
    // wide is text nobody can read.
    const wide = box.getBoundingClientRect().width / parseFloat(getComputedStyle(box).fontSize);
    if (wide >= SQUEEZED_EM) continue;
    const broken = [...node.data.matchAll(/\p{L}{2,}/gu)].some((word) => {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1;
    });
    if (broken) out.squeezed.push(name(box, box.getBoundingClientRect()));
  }

  // The drawn part of a control's own words, line by line: a link that wraps
  // in a paragraph shares its bounding box with the next link, not its lines.
  // What a clamp, a scroller or a screen-reader-only box cuts is not drawn.
  const lines = (el: Element) => {
    const out: DOMRect[] = [];
    const addDrawn = (r: DOMRect, inside: Element) => {
      const clips = [inside, ...ancestors(inside)]
        .filter((a) => a !== document.body && a !== root && getComputedStyle(a).overflowX !== "visible")
        .map((a) => a.getBoundingClientRect());
      const l = Math.max(r.left, ...clips.map((c) => c.left)), t = Math.max(r.top, ...clips.map((c) => c.top));
      const w = Math.min(r.right, ...clips.map((c) => c.right)) - l, h = Math.min(r.bottom, ...clips.map((c) => c.bottom)) - t;
      if (w > 2 && h > 2) out.push(new DOMRect(l, t, w, h));
    };
    const own = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (own.nextNode()) {
      const parent = own.currentNode.parentElement;
      if (!parent || !own.currentNode.nodeValue?.trim() || !seen(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(own.currentNode);
      for (const r of range.getClientRects()) addDrawn(r, parent);
    }
    // A control with no words is its icon; a photo is not one, it carries buttons by design.
    // The same for the drawing a card shows where there is no photo: an icon is smaller than a button.
    if (!el.textContent?.trim()) for (const svg of el.querySelectorAll("svg")) if (seen(svg)) {
      const icon = svg.getBoundingClientRect();
      if (icon.width <= ICON_MAX) addDrawn(icon, svg.parentElement ?? el);
    }
    return out;
  };
  const cover = (a: DOMRect, b: DOMRect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 6;
  // A sticky bar passes over the page by design, so it is compared only
  // with what sits in the same bar.
  // A bubble of explanation, and a panel that drops from its button on a
  // computer, open over what is under them, also by design.
  // Something fixed on its own (the chat button) is a bar of one.
  const bar = (el: Element) => getComputedStyle(el).position === "fixed" ? "fixed" : ancestors(el).find((a) => a.matches("[role=status], [role=tooltip], [role=dialog]") || ["fixed", "sticky"].includes(getComputedStyle(a).position)) ?? null;
  const drawn = [...(scope ?? document).querySelectorAll(CONTROLS)]
    .filter(seen)
    .map((el) => ({ el, bar: bar(el), row: ancestors(el).find(scrollsSideways(el)), lines: lines(el) }));
  for (const [i, a] of drawn.entries()) {
    for (const b of drawn.slice(i + 1)) {
      if (a.bar !== b.bar || a.el.contains(b.el)) continue;
      // The arrow of a row that scrolls sideways lies over the chip that fades out under it.
      if (a.row !== b.row) continue;
      if (!a.lines.some((x) => b.lines.some((y) => cover(x, y)))) continue;
      out.overlapping.push(`${name(a.el, a.el.getBoundingClientRect())} over ${name(b.el, b.el.getBoundingClientRect())}`);
    }
  }
  if (out.overflowX > 0) {
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || !past(r) || el.closest(".sr-only, .leaflet-container")) continue;
      if (ancestors(el).some((a) => getComputedStyle(a).overflowX !== "visible")) continue;
      out.wide.push(name(el, r));
      if (out.wide.length === 8) break;
    }
  }
  return out;
}

export function readTextScale(page: Page): Promise<TextScaleReading> {
  return page.evaluate(textScaleReader, null);
}
