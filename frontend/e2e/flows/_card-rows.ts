import type { Page } from "@playwright/test";

/**
 * A row of cards that a finger swipes on a phone stays one row, with every
 * card in it, on a computer (MEH-4467, Sapir 26/12/2026). Five rows broke it:
 * three became two lines, two dropped the cards past the third.
 *
 * `markSwipedRows` runs at phone width: it tags every element inside <main>
 * that scrolls sideways and holds two or more cards (a child at least 120px
 * wide with a link and a picture box or a heading), and returns their count.
 * `brokenRows` runs after the SAME page was made wide, so the data cannot
 * differ between the two reads.
 *
 * Not seen: chips and small tiles (under 120px); a row whose cards all fit on
 * the phone; a row React rebuilds from scratch on a resize (the count of tags
 * left is returned, so the caller can tell).
 */
export async function markSwipedRows(page: Page): Promise<number> {
  return page.evaluate(() => {
    const MIN_CARD = 120;
    let n = 0;
    for (const el of document.querySelectorAll<HTMLElement>("main *")) {
      if (el.scrollWidth <= el.clientWidth + 16 || !/auto|scroll/.test(getComputedStyle(el).overflowX)) continue;
      const cards = [...el.children].filter((c) =>
        c.getBoundingClientRect().width >= MIN_CARD && (c.matches("a[href]") || c.querySelector("a[href]")) && c.querySelector("h2, h3, h4, img"));
      if (cards.length < 2) continue;
      n += 1;
      el.dataset.swipedRow = String(n);
      for (const c of cards) (c as HTMLElement).dataset.swipedCard = "";
    }
    return n;
  });
}

export async function brokenRows(page: Page): Promise<{ left: number; broken: string[] }> {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>("[data-swiped-row]")];
    const broken: string[] = [];
    for (const row of rows) {
      const name = row.dataset.testid || row.closest<HTMLElement>("[data-testid]")?.dataset.testid || row.className.slice(0, 60);
      const cards = [...row.querySelectorAll<HTMLElement>("[data-swiped-card]")];
      const shown = cards.filter((c) => c.getClientRects().length > 0);
      if (shown.length < cards.length) broken.push(`${name}: ${cards.length - shown.length} of ${cards.length} cards are missing`);
      const lines = new Set(shown.map((c) => Math.round(c.getBoundingClientRect().top / 8)));
      if (lines.size > 1) broken.push(`${name}: ${shown.length} cards on ${lines.size} lines`);
    }
    return { left: rows.length, broken };
  });
}
