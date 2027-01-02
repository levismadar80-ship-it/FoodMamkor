/**
 * Module:   _repeated-copy
 * Purpose:  Finds a sentence of ours (messages/he.json) that is painted three
 *           times or more on the page as it stands: a hint inside a .map().
 * Contract: `repeats(await blockCounts(page))` returns one line per repeat; []
 *           is clean. What counts as ours, and what is left out, is in the head
 *           of 68-repeated-copy.spec.ts, which also holds the controls.
 * Used by:  68-repeated-copy.spec.ts (the controls, the edit groups) ·
 *           _page-looks.ts (every page) · 103-every-page-said-twice.spec.ts
 *           (a page fails there at twice, a seventh of the pages a night)
 * History:  MEH-4467 (moved out of flows/68 when every page came to use it).
 */
import type { Page } from "@playwright/test";
import he from "../../messages/he.json";

const MIN_CHARS = 20;
export const MAX_TIMES = 3;
const STILL_FRAMES = 30;
const MAX_FRAMES = 900;

/** The name of a row's kind («ברוכים הבאים למהמקור, לעסק» in the kind column of a
 * message log): the value of that row, like a business name, not a sentence of ours. */
const ROW_VALUES = /^admin\.(emails|whatsapp_failures)\.kinds\./;

/** Known repeats, reviewed. Only shrinks. key → why it stays for now. */
const KNOWN: Record<string, string> = {};

function plainStrings(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (node: unknown, prefix: string) => {
    if (typeof node === "string") {
      const v = node.trim();
      if (v.length >= MIN_CHARS && !/[{}<>]/.test(v) && /[א-ת]/.test(v) && !ROW_VALUES.test(prefix)) out.set(v, prefix);
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : k);
    }
  };
  walk(he, "");
  return out;
}
export const OURS = plainStrings();

export async function textStill(page: Page): Promise<void> {
  await page.evaluate(
    ([still, max]) =>
      new Promise<void>((resolve) => {
        let last = -1;
        let same = 0;
        let n = 0;
        const tick = () => {
          const len = document.body.innerText.length;
          same = len === last ? same + 1 : 0;
          last = len;
          if (same >= still || ++n >= max) return resolve();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    [STILL_FRAMES, MAX_FRAMES],
  );
}

/** Every painted block's text → how many times it appears. `pageOnly`: what the page itself says, with no button, no link and no site footer. */
export async function blockCounts(page: Page, { pageOnly = false } = {}): Promise<Record<string, number>> {
  return page.evaluate((own) => {
    const seen = new Set<Element>();
    const counts: Record<string, number> = {};
    const rowActions = new Map<Element, Record<string, number>>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent?.trim()) continue;
      let el = node.parentElement;
      while (el && el !== document.body && getComputedStyle(el).display.startsWith("inline")) el = el.parentElement;
      if (!(el instanceof HTMLElement) || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("label, legend, dt, option, script, style, noscript, [aria-hidden='true']")) continue;
      if (own && el.closest("footer") && !el.closest("main")) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      const text = el.innerText.replace(/\s+/g, " ").trim();
      if (!text) continue;
      // An inline button's block is its parent, so look inside `el` too.
      const action = el.closest("button, a[href]") ?? el.querySelector<HTMLElement>("button, a[href]");
      const isAction = action instanceof HTMLElement && action.innerText.replace(/\s+/g, " ").trim() === text;
      if (own && isAction) continue;
      const row = isAction ? action.closest("main li") : null;
      if (!row) {
        counts[text] = (counts[text] ?? 0) + 1;
        continue;
      }
      const inRow = rowActions.get(row) ?? {};
      inRow[text] = (inRow[text] ?? 0) + 1;
      rowActions.set(row, inRow);
    }
    // All rows together say it once; every extra time inside a row adds one.
    const fromRows: Record<string, number> = {};
    for (const inRow of rowActions.values())
      for (const [text, n] of Object.entries(inRow)) fromRows[text] = (fromRows[text] ?? 1) + n - 1;
    for (const [text, n] of Object.entries(fromRows)) counts[text] = (counts[text] ?? 0) + n;
    return counts;
  }, pageOnly);
}

/** The sentences of ours drawn `times` or more. `known`: key → why it stays. */
export function repeats(counts: Record<string, number>, times = MAX_TIMES, known: Record<string, unknown> = KNOWN): string[] {
  return Object.entries(counts)
    .filter(([text, n]) => n >= times && OURS.has(text) && !(OURS.get(text)! in known))
    .map(([text, n]) => `${n}× ${OURS.get(text)} «${text}»`);
}
