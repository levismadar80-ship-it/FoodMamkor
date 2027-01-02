/**
 * Module:   _text-direction
 * Purpose:  Read the drawn page for text laid out against its own language
 *           (MEH-4467): a field's hint on the wrong side, a full stop or a
 *           bracket at the wrong end, a number range or a phone number whose
 *           parts traded places. It asks the browser where each character
 *           stands, because the source looks right in all four.
 * Why here: lint, axe and a DOM assertion do not see it. Google Research
 *           (research.google, «Runtime BiDi Structural Verification») found
 *           the same: only the drawn page tells.
 * Does NOT: open a page; the callers do: 12-axe-a11y (every page, in Hebrew,
 *           which it already has open) and 90-hebrew-on-the-english-site
 *           (/en). Read a value somebody typed, or say which side of the page
 *           a text belongs on.
 * Related:  app/globals.css (`::placeholder`, `[lang="he"]`) · .claude/rules/rtl.md
 * History:  MEH-4467 (Sapir 30/12/2026: the hint on /forgot-password).
 */
import type { Page } from "@playwright/test";

/** One line per fault: what is wrong, where, and the words. Runs in the page. */
function readDirections(): string[] {
  const HEBREW = /[\u05d0-\u05ea]/;
  const LATIN = /[A-Za-z]/;
  const found: string[] = [];
  const where = (el: Element) => {
    const id = el.closest("[data-testid]")?.getAttribute("data-testid");
    return el.tagName.toLowerCase() + (id ? `@${id}` : "");
  };
  const add = (what: string, el: Element, text: string) =>
    found.push(`${what}: ${where(el)} "${text.replace(/\s+/g, " ").trim().slice(0, 60)}"`);
  const shown = (el: Element) =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;

  for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) {
    if (!field.placeholder || field.value || !shown(field)) continue;
    // The browser reads the direction outside an isolate only.
    const strong = /[\u05d0-\u05ea\u200fA-Za-z\u200e]/.exec(field.placeholder.replace(/[\u2066-\u2068][^\u2069]*\u2069/g, ""))?.[0];
    const wants = HEBREW.test(field.placeholder) ? "right" : LATIN.test(field.placeholder) ? "left" : null;
    if (!wants) continue;
    const hint = getComputedStyle(field, "::placeholder");
    const plain = hint.unicodeBidi === "plaintext";
    const rtl = plain ? Boolean(strong && /[\u05d0-\u05ea\u200f]/.test(strong)) : getComputedStyle(field).direction === "rtl";
    const side = { start: rtl ? "right" : "left", end: rtl ? "left" : "right" }[hint.textAlign] ?? hint.textAlign;
    // A Latin hint in a Hebrew field stands where the Hebrew ones do.
    if (wants === "right" && side === "left") add("hint on the wrong side", field, field.placeholder);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const el = node.parentElement;
    const text = node.data;
    if (!el || !text.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(el.tagName) || !shown(el)) continue;
    const box = (at: number) => {
      const range = document.createRange();
      range.setStart(node as Text, at);
      range.setEnd(node as Text, at + 1);
      return range.getBoundingClientRect();
    };
    /** Is the character at `a` drawn to the left of the one at `b`? null: not on one line. */
    const leftOf = (a: number, b: number): boolean | null => {
      const [one, two] = [box(a), box(b)];
      return one.width && two.width && Math.abs(one.top - two.top) < 4 ? one.left < two.left : null;
    };
    const end = text.trimEnd().length - 1;
    const start = text.length - text.trimStart().length;
    // The last Hebrew letter, when only marks follow it: «…», «(…).». Not in an
    // English sentence that ends with a Hebrew name: its full stop is ours.
    const letter = HEBREW.test(/[\u05d0-\u05eaA-Za-z]/.exec(text)?.[0] ?? "") ? /[\u05d0-\u05ea](?=["'״׳).!?:]*[.!?:)]$)/.exec(text.slice(0, end + 1))?.index : undefined;
    if (letter !== undefined && leftOf(end, letter) === false)
      add("last mark at the wrong end", el, text);
    if (text[start] === "(" && HEBREW.test(text[start + 1] ?? "") && leftOf(start, start + 1) === true)
      add("first bracket at the wrong end", el, text);
    for (const m of text.matchAll(/(\d(?:[\d.:,/]*\d)?)\s?[–-]\s?(\d(?:[\d.:,/]*\d)?)/g))
      if (leftOf(m.index, m.index + m[0].length - 1) === false) add("number range reversed", el, m[0]);
    for (const m of text.matchAll(/\+\d{2,}/g))
      if (leftOf(m.index, m.index + 1) === false) add("plus after its number", el, m[0]);
  }
  return [...new Set(found)];
}

/** Every text of the open page that is laid out against its own language. */
export async function againstItsLanguage(page: Page): Promise<string[]> {
  return page.evaluate(readDirections);
}
