// @ts-check
/**
 * One page, one business, once; and nothing said on every small card (Sapir
 * 29/12, the empty cart: the same three businesses in both rows, «הזמנה
 * במהמקור» on each card under a heading that said it).
 *
 * A row is a section, a rail or a list of business cards. Two findings:
 * - a business in two rows. The page's own list ([data-card-grid]) is not
 *   counted: a shelf beside the list of everybody repeats it by nature.
 * - a third line that is the same on all of a row's three or more small cards
 *   (ProducerStrip), however short. The town may repeat: it is where each one is.
 *
 * Not covered: a category on every full card (ProducerCard) under a heading
 * that names it, and cards that are not of businesses.
 * @param {import("@playwright/test").Page} page
 */
export async function repeatedCardChecks(page) {
  return page.evaluate(() => {
    const main = document.querySelector("main") || document.body;
    const clean = (/** @type {string | null | undefined} */ text) => (text || "").replace(/\s+/g, " ").trim();
    const rows = new Map();
    for (const card of main.querySelectorAll("[data-card-action-surface]")) {
      const link = card.querySelector("a[href]");
      if (!link || !card.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) continue;
      const row = card.closest("[data-card-grid],[data-card-rail],section") || main;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push({ card, path: decodeURI(new URL(link.href).pathname) });
    }
    const out = [];
    const seenIn = new Map();
    let cards = 0;
    for (const [row, own] of rows) {
      cards += own.length;
      const name = clean((row.matches("section") ? row : row.closest("section") || row).querySelector("h1,h2,h3")?.textContent).slice(0, 40);
      if (!row.matches("[data-card-grid]")) {
        for (const path of new Set(own.map((c) => c.path))) seenIn.set(path, [...(seenIn.get(path) || []), name]);
      }
      const small = own.filter((c) => !c.card.querySelector("h2,h3"));
      if (small.length < 3 || small.length !== own.length) continue;
      const said = small.map(({ card }) => new Set([...card.querySelectorAll("p")].slice(1).filter((p) => !p.matches("[data-card-place]")).map((p) => clean(p.textContent)).filter(Boolean)));
      for (const line of said[0]) {
        if (said.every((lines) => lines.has(line))) out.push({ severity: "WARN", checkName: "Same line on every card", detail: `«${line}» on all ${small.length} cards of «${name}»` });
      }
    }
    for (const [path, names] of seenIn) {
      if (names.length > 1) out.push({ severity: "WARN", checkName: "Same business in two rows", detail: `${path}: ${names.map((n) => `«${n}»`).join(" and ")}` });
    }
    return { out, metrics: { cards, rows: rows.size } };
  });
}
