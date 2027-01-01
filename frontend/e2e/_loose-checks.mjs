/**
 * Module:   _loose-checks
 * Purpose:  One measured check for screenChecks: words or a control that stand
 *           loose between two cards.
 * Runs in:  the browser page Playwright hands it.
 * Does NOT: run alone; _screen-checks.mjs calls it and prints its lines.
 */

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
