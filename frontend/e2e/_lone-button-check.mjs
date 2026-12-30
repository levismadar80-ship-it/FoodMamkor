// @ts-check
/**
 * Module:   e2e/_lone-button-check
 * Purpose:  Find a button that stands alone under a text and breaks one of the
 *           two rules of docs/DESIGN.md «A button alone»: on a phone the filled
 *           main button is as wide as its text column, and any lone button
 *           stands where the text above it stands.
 * Touches:  nothing; measures the page it is given.
 * Does NOT: open windows, or judge a small button repeated card after card
 *           (_screen-checks loneButtonChecks) or two buttons in a row
 *           (buttonGroupChecks).
 * Related:  e2e/_screen-checks.mjs (screenChecks calls it),
 *           flows/80-small-targets-phone.spec.ts (fails on it),
 *           flows/00-screen-checks-selftest.spec.ts.
 * History:  MEH-4467 (Sapir 30/12/2026: is there a rule for the side of a button).
 */

/**
 * Skipped: «show more» and «show all» under a list (`data-show-more`, `data-list-end`), which is centred on
 * purpose; a chip, a tab, a switch and an icon; a button with words or another
 * button beside it; one of several alike in a list; a coloured band that holds
 * the button and no text; dialogs, header and footer. A copy button is held to
 * its side, not to the full width: it is a small tool, not the page's action.
 * @param {import("@playwright/test").Page} page
 */
export async function loneButtonPlaceChecks(page) {
  return page.evaluate(() => {
    const PHONE_MAX = 640;
    const EDGE = 8;
    const MIN_HEIGHT = 40;
    const MAX_HEIGHT = 72;
    const MAX_GAP = 400;
    const MAIN_CONTRAST = 0.35;
    const PADDING = 24;
    const phone = innerWidth < PHONE_MAX;
    const visible = (/** @type {Element} */ el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const root = [...document.querySelectorAll("main")].filter(visible).pop() || document.body;
    const OUT = "header,footer,nav,[role=dialog],[role=tablist],[role=radiogroup],[role=group],[aria-hidden=true],[data-show-more],[data-list-end],[aria-pressed],[aria-expanded]";
    const painted = (/** @type {Element} */ el) => !/, 0\)$|^transparent$/.test(getComputedStyle(el).backgroundColor);
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    // 0 (black) to 1 (white), whatever way the colour is written.
    const light = (/** @type {Element} */ el) => {
      if (!canvas) return 1;
      canvas.fillStyle = "#fff";
      canvas.fillRect(0, 0, 1, 1);
      canvas.fillStyle = getComputedStyle(el).backgroundColor;
      canvas.fillRect(0, 0, 1, 1);
      const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data;
      return (0.3 * red + 0.59 * green + 0.11 * blue) / 255;
    };
    // The main button stands out from what is behind it; a tinted one does not.
    const isMain = (/** @type {Element} */ el) => {
      if (!painted(el) || el.querySelector("[data-copy-icon]")) return false;
      let behind = el.parentElement;
      while (behind && !painted(behind)) behind = behind.parentElement;
      return Math.abs(light(el) - (behind ? light(behind) : 1)) > MAIN_CONTRAST;
    };
    const buttons = /** @type {HTMLElement[]} */ ([...root.querySelectorAll("a[href],button")]).filter((el) => {
      const r = el.getBoundingClientRect();
      return visible(el) && el.innerText.trim() && r.width >= 60 && r.height >= MIN_HEIGHT && r.height <= MAX_HEIGHT && !el.closest(OUT);
    });
    /** @type {{ el: Element, rects: DOMRect[], centred: boolean }[]} */
    const texts = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement;
      if (!node.textContent?.trim() || !el || el.closest("a,button,script,style,.sr-only") || !visible(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 2);
      if (rects.length) texts.push({ el, rects, centred: getComputedStyle(el).textAlign === "center" });
    }
    const inner = (/** @type {Element} */ el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { l: r.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth), r: r.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth) };
    };
    const twins = (/** @type {Element} */ el) => [...(el.parentElement?.children ?? [])].filter((x) => x.tagName === el.tagName && x.className === el.className).length > 1;
    const wide = [];
    const side = [];
    let measured = 0;
    for (const b of buttons) {
      const r = b.getBoundingClientRect();
      // The nearest box that also holds a text of its own: the column the button closes.
      let box = b.parentElement;
      while (box && box !== root && !texts.some((t) => box?.contains(t.el))) box = painted(box) ? null : box.parentElement;
      if (!box) continue;
      let up = /** @type {Element | null} */ (b);
      while (up && up !== box && !twins(up)) up = up.parentElement;
      if (up !== box) continue;
      const within = texts.filter((t) => box?.contains(t.el));
      const level = (/** @type {DOMRect} */ q) => Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 6;
      if (within.some((t) => t.rects.some(level))) continue;
      if ([...box.querySelectorAll("a,button,input,select,textarea,img")].some((o) => !b.contains(o) && !o.contains(b) && visible(o) && level(o.getBoundingClientRect()))) continue;
      const above = within.filter((t) => t.rects[t.rects.length - 1].bottom <= r.top + 2).pop();
      if (!above) continue;
      const last = above.rects[above.rects.length - 1];
      if (r.top - last.bottom > MAX_GAP) continue;
      measured++;
      const col = inner(box);
      const name = `"${b.innerText.trim().replace(/\s+/g, " ").slice(0, 40)}"`;
      const y = Math.round(r.top + scrollY);
      const rtl = getComputedStyle(b).direction === "rtl";
      const start = rtl ? col.r - r.right : r.left - col.l;
      const end = rtl ? r.left - col.l : col.r - r.right;
      // Words centred in a narrower column (a number over its name) say nothing about this one.
      const first = above.rects[0];
      if (above.centred && Math.abs(first.left + first.right - col.l - col.r) > 2 * EDGE) continue;
      const centred = Math.abs(start - end) < EDGE && start > EDGE;
      // Its own frame may pad it a little on both sides: still the whole width.
      const full = r.width >= col.r - col.l - EDGE || (centred && start <= PADDING);
      if (phone && !full && isMain(b)) wide.push(`${name} ${Math.round(r.width)}px of ${Math.round(col.r - col.l)}px at y=${y}`);
      if (!full && centred !== above.centred) side.push(`${name} is ${centred ? "centred under text at the side" : "at the side under centred text"} at y=${y}`);
    }
    const out = [];
    if (wide.length) out.push({ severity: "WARN", checkName: "Main button alone, not full width on a phone", detail: wide.slice(0, 4).join(" | ") });
    if (side.length) out.push({ severity: "WARN", checkName: "Button alone, not on the side of its text", detail: side.slice(0, 4).join(" | ") });
    return { out, metrics: { measured } };
  });
}
