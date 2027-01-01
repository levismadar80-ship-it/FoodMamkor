/**
 * Module:   _label-faults
 * Purpose:  Two faults of a button's words that no other check reads: a short
 *           label broken into two lines, and one item of a row drawn in
 *           another size or weight than its neighbours.
 * Why:      31/12/2026 (Sapir): «Sign in» stood in two lines on a tablet in
 *           English, and «כל הקטגוריות» was smaller than the categories beside
 *           it. She asked whether the rest of the site has such faults, and for
 *           a check that keeps them out.
 * Not a fault: a label the code allows two lines (`line-clamp-2`,
 *           `data-two-lines`), a link inside a sentence, a card's or a row's
 *           title (its words start at the side, a button's stand in the
 *           middle), a tile's words under its icon, a heading over its list,
 *           and a row where two or more items differ (a design).
 * Always a fault: two lines that broke badly, by design or not: a last line
 *           under a third of the first («do?»), or a line that ends in a
 *           hyphen («וב-» above «Claude»). Sapir 31/12: is it pretty?
 * Used by:  94 (every page, three widths), 90 (in English), 96 (what a press opens).
 * Contract: labelFaults is self-contained, it runs in the page.
 * Privacy:  the log is public and the nightly run opens admin pages, so words
 *           are printed only when they are the site's own (messages/*.json).
 */
import type { Page } from "@playwright/test";
import en from "../../messages/en.json";
import he from "../../messages/he.json";

/** In the page: `read` says how many labels were measured, so an empty page is not a pass. */
function labelFaults(scope: string | null): { read: number; faults: { words: string; what: string }[] } {
  const SHORT = 26;
  const faults: { words: string; what: string }[] = [];
  let read = 0;
  const roots = scope === null ? [document.body] : [...document.querySelectorAll<HTMLElement>(scope)];
  const seen = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const all = (selector: string) => [...new Set(roots.flatMap((root) => [...root.querySelectorAll<HTMLElement>(selector)]))].filter(seen);
  /** The pieces of text that are drawn, screen-reader words left out. */
  const texts = (el: Element) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out: Text[] = [];
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null)
      if (node.data.trim() && node.parentElement && seen(node.parentElement)) out.push(node);
    return out;
  };
  /** One text drawn in two lines or more, with a scrap for a last line or a hyphen left at a line's end. */
  const brokenBadly = (text: Text) => {
    const lines: { top: number; left: number; right: number; words: string }[] = [];
    const range = document.createRange();
    for (let i = 0; i < text.data.length; i += 1) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width === 0) continue;
      const last = lines.at(-1);
      if (!last || r.top > last.top + r.height / 2) lines.push({ top: r.top, left: r.left, right: r.right, words: text.data[i] });
      else Object.assign(last, { left: Math.min(last.left, r.left), right: Math.max(last.right, r.right), words: last.words + text.data[i] });
    }
    if (lines.length < 2) return false;
    const widths = lines.map((l) => l.right - l.left);
    return widths.at(-1)! < Math.max(...widths) / 3 || lines.slice(0, -1).some((l) => /[-־]\s*$/.test(l.words));
  };
  const where = (el: Element) => el.closest("[data-testid]")?.getAttribute("data-testid")?.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#") ?? el.tagName.toLowerCase();

  for (const el of all("a, button, [role=button], [role=tab], [role=menuitem]")) {
    const words = el.innerText.trim();
    if (!words || words.length > SHORT || words.includes("\n")) continue;
    const look = getComputedStyle(el);
    const boxed = parseFloat(look.borderTopWidth) > 0 || look.backgroundColor !== "rgba(0, 0, 0, 0)";
    if (!boxed && !el.closest("header, nav, [role=menu]")) continue;
    const middle = look.textAlign === "center" || (look.display.includes("flex") && look.justifyContent === "center");
    if (look.display === "inline") continue;
    const parts = texts(el);
    read += 1;
    if (parts.length === 1 && brokenBadly(parts[0])) {
      faults.push({ words, what: `breaks badly into two lines, in ${where(el)}` });
      continue;
    }
    if (look.flexDirection === "column" || (!middle && !el.closest("header"))) continue;
    if (parts.some((t) => t.parentElement!.closest("[data-two-lines]") || Number(getComputedStyle(t.parentElement!).webkitLineClamp) > 1)) continue;
    const lines = parts.flatMap((t) => {
      const range = document.createRange();
      range.selectNodeContents(t);
      return [...range.getClientRects()].filter((r) => r.width > 2).map((r) => ({ top: r.top, bottom: r.bottom }));
    });
    // Two lines: one starts below the middle of the other. A small word beside a big one does not.
    const first = Math.min(...lines.map((l) => (l.top + l.bottom) / 2));
    if (lines.some((l) => l.top >= first)) faults.push({ words, what: `in two lines, in ${where(el)}` });
  }

  for (const row of all("ul, ol, nav, div")) {
    const items = [...row.children].filter((c) => c instanceof HTMLElement && seen(c)) as HTMLElement[];
    if (items.length < 4) continue;
    const parts = items.map(texts);
    if (parts.some((p) => p.length !== 1 || p[0].data.trim().length > SHORT)) continue;
    const styles = parts.map(([t]) => {
      const s = getComputedStyle(t.parentElement!);
      return `${s.fontSize} ${s.fontWeight}`;
    });
    const usual = styles.find((s) => styles.filter((o) => o === s).length === items.length - 1);
    if (!usual) continue;
    const odd = styles.findIndex((s) => s !== usual);
    // The chosen one of a row is bolder on purpose.
    const chosen = items[odd].matches("[aria-current], [aria-selected=true], [aria-pressed=true], [aria-checked=true]") || items[odd].querySelector("[aria-current], [aria-selected=true], [aria-pressed=true], [aria-checked=true]");
    const title = "h1, h2, h3, h4, [class*=font-headline]";
    const heading = items[odd].matches(title) || items[odd].querySelector(title);
    // Bold by decision (Sapir 3/12, MapProducerCard.jsx): the tag that says one can order on the site.
    const decided = items[odd].matches("[data-testid=map-site-orders]");
    if (!chosen && !heading && !decided) faults.push({ words: parts[odd][0].data.trim(), what: `is ${styles[odd]}, its neighbours are ${usual}, in ${where(row)}` });
  }
  return { read, faults };
}

const wordsIn = (value: unknown): string[] => (typeof value === "string" ? [value] : Object.values(value as object).flatMap(wordsIn));
let ours: Set<string> | null = null;

/** The faults of a page, or of what is inside `scope`. */
export async function readLabels(page: Page, scope: string | null = null): Promise<{ read: number; faults: string[] }> {
  const { read, faults } = await page.evaluate(labelFaults, scope);
  ours ??= new Set([he, en].flatMap(wordsIn));
  return { read, faults: [...new Set(faults.map(({ words, what }) => `«${ours!.has(words) ? words : `${words.length} letters`}» ${what}`))] };
}
