/**
 * Module:   _filled-page
 * Purpose:  Three readings of a page that is already open, for faults that show
 *           only with other data or another screen: a value the code lost
 *           («undefined», «NaN»), the longest names a business may have, and a
 *           very wide screen.
 * Why:      31/12/2026 (Sapir asked for a list of every fault others collected).
 *           Of Vercel's interface guidelines and the five kinds of display
 *           faults of «Owl Eyes» (arXiv 2009.01417), nothing here read these.
 * Used by:  94 (every page), 90 (`brokenWords`, in English).
 * Does NOT: change data: the names are swapped in the drawn page and put back.
 * Privacy:  the log is public, so a fault never quotes the words around it.
 */
import type { Page } from "@playwright/test";

/** What a page shows when a value was lost on the way: the kind only. */
export async function brokenWords(page: Page): Promise<string[]> {
  const text = await page.locator("body").innerText();
  return [...new Set(text.match(/(?<![\w./@-])(undefined|NaN|null|Invalid Date)(?![\w./@-])|\[object \w+\]/g) ?? [])];
}

export const WIDE = { width: 2560, height: 1300 };

/** On a very wide screen the page does not scroll sideways, and what is in it stands in the middle. */
export function wideFaults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > width) out.push(`${document.documentElement.scrollWidth - width}px too wide`);
    // A map fills the screen, and a page with a side menu is not centred on it.
    if (document.querySelector("main .leaflet-container, aside")) return out;
    // A row that scrolls sideways goes on past the edge.
    const inRow = (el: Element) => {
      for (let a = el.parentElement; a; a = a.parentElement) if (a.scrollWidth > a.clientWidth + 1 && getComputedStyle(a).overflowX !== "visible") return true;
      return false;
    };
    const boxes = [...document.querySelectorAll("main :is(h1, h2, h3, p, a, button, input)")]
      .filter((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !inRow(el))
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 1 && r.height > 1 && r.right > 0 && r.left < width);
    if (boxes.length === 0) return out;
    const left = Math.min(...boxes.map((r) => r.left));
    const right = width - Math.max(...boxes.map((r) => r.right));
    // Words that start at the side leave an uneven edge; a page stuck to one side leaves a third of the screen.
    if (Math.abs(left - right) > width / 3) out.push(`stands to one side: ${Math.round(left)}px free on the left, ${Math.round(right)}px on the right`);
    return out;
  });
}

/** What the longest names look like: 50 letters is the most a business name may have (BUSINESS_NAME_MAX), and one written as a single word. */
const LONG = ["מאפיית המחמצת והקונדיטוריה של משפחת רוזנצוויג-כהן", "קיבוץ גבעת חיים מאוחד", "SourdoughBakeryTelAviv"] as const;
/** Our own lists, whose words no business writes. */
const OURS = /categor|badge|tag|region|season/;
const NAME_KEYS = /^(name|title|business_name|producer_name|product_name|item_name|city)$/;

function collect(value: unknown, into: Set<string>): void {
  if (!value || typeof value !== "object") return;
  for (const [key, inner] of Object.entries(value)) {
    if (typeof inner === "string" && NAME_KEYS.test(key) && inner.trim().length > 1) into.add(inner.trim());
    else if (!OURS.test(key)) collect(inner, into);
  }
}

let catalog: string[] | null = null;

/** The names on the page that a business wrote: what its reads answered, and the public list the server draws from. Call before it opens. */
export function namesOf(page: Page): () => Promise<string[]> {
  const answers: Promise<unknown>[] = [];
  page.on("response", (res) => {
    if (new URL(res.url()).pathname.startsWith("/api/") && res.ok()) answers.push(res.json().catch(() => null));
  });
  return async () => {
    if (!catalog) {
      const res = await page.request.get("/api/producers?limit=100");
      const found = new Set<string>();
      if (res.ok()) collect(await res.json(), found);
      catalog = [...found];
    }
    const names = new Set(catalog);
    for (const answer of await Promise.all(answers)) collect(answer, names);
    return [...names];
  };
}

/** Runs `check` while each of `names` drawn on the page is a long one, for each long one. Returns how many places were swapped. */
export async function withLongNames(page: Page, names: string[], check: () => Promise<void>): Promise<number> {
  let places = 0;
  // React reads the server's words when it takes a part of the page over, so a name swapped before that is a fault of this test.
  await page.waitForFunction((known) => {
    if (!("next" in window)) return true;
    const wanted = new Set(known);
    const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null)
      if (wanted.has(node.data.trim()) && !node.parentElement?.closest("select, script, style, .leaflet-container") && !Object.keys(node.parentElement!).some((key) => key.startsWith("__reactFiber"))) return false;
    return true;
  }, names, { timeout: 10_000 });
  for (const long of LONG) {
    const swapped = await page.evaluateHandle(({ known, name }) => {
      const wanted = new Set(known);
      const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
      const out: { node: Text; was: string }[] = [];
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if (!wanted.has(node.data.trim()) || node.parentElement?.closest("select, script, style, .leaflet-container")) continue;
        out.push({ node, was: node.data });
      }
      for (const { node } of out) node.data = name;
      return out;
    }, { known: names, name: long });
    try {
      const count = await swapped.evaluate((list) => list.length);
      places = Math.max(places, count);
      if (count > 0) await check();
    } finally {
      await swapped.evaluate((list) => { for (const { node, was } of list) node.data = was; }).catch(() => {});
    }
  }
  return places;
}
