// @ts-check
/**
 * Module:   e2e/_entity-card-check
 * Purpose:  Every page about one thing (a workshop, an event, a surprise bag,
 *           a group buy, a recipe, an organizer) opens with the same card. This
 *           measures the drawn card against one fixed shape, so a page that
 *           builds its own head, or a style that reaches one page only, fails.
 * Touches:  nothing; measures the page it is given.
 * Does NOT: notice a page that has no such card at all: the `head` and `ticket`
 *           parts of lib/entity-registry.js do (EntityRegistryGuard.test.js).
 * Related:  components/business/EntityHead.jsx · EntityTicket.jsx · components/OwnerRow.jsx,
 *           flows/_page-looks.ts (every page fails on it), _screen-checks.mjs,
 *           flows/00-screen-checks-selftest.spec.ts · docs/DESIGN.md «The card of one thing».
 * History:  MEH-4821 (Sapir 31/12/2026: the same row looked different on each page).
 */

/** @param {import("@playwright/test").Page} page */
export async function entityCardChecks(page) {
  return page.evaluate(() => {
    const LG = 1024;
    const LOGO = 44;
    const OVERLAP = { min: 30, max: 60 };
    const near = (/** @type {number} */ a, /** @type {number} */ b) => Math.abs(a - b) <= 1.5;
    const phone = !matchMedia(`(min-width: ${LG}px)`).matches;
    /** @type {string[]} */
    const faults = [];
    const heads = /** @type {HTMLElement[]} */ ([...document.querySelectorAll("[data-entity-head]")]).filter((el) => el.checkVisibility());
    for (const head of heads) {
      const name = head.dataset.testid;
      const box = head.getBoundingClientRect();
      const title = head.querySelector("h1")?.getBoundingClientRect();
      if (!title) { faults.push(`${name}: no title in the card`); continue; }
      const business = head.querySelector("[data-business-link]");
      if (business) {
        const row = business.getBoundingClientRect();
        const logo = business.firstElementChild?.getBoundingClientRect();
        if (row.top < title.bottom) faults.push(`${name}: the business is above the title`);
        if (!logo || !near(logo.width, LOGO) || !near(logo.height, LOGO)) faults.push(`${name}: the business's picture is ${Math.round(logo?.width ?? 0)}px, not ${LOGO}px`);
      }
      if (phone) {
        const colour = getComputedStyle(head).backgroundColor;
        if (colour === "rgba(0, 0, 0, 0)") faults.push(`${name}: the card has no colour of its own`);
        const photo = document.querySelector("[data-entity-photo]")?.getBoundingClientRect();
        if (photo) {
          const over = photo.bottom - box.top;
          // With a message between the photo and the card, the card stays under both.
          const rises = head.dataset.entityHead === "over-photo";
          if (!rises && over > 0) faults.push(`${name}: the card covers ${Math.round(over)}px of what stands above it`);
          if (rises && (over < OVERLAP.min || over > OVERLAP.max)) faults.push(`${name}: the card covers ${Math.round(over)}px of the photo, not 44px`);
        }
      }
      const ticket = [...document.querySelectorAll("[data-entity-ticket]")].find((el) => el.checkVisibility());
      if (!ticket) continue;
      const rest = ticket.getBoundingClientRect();
      if (phone && !near(rest.top, box.bottom)) faults.push(`${name}: ${Math.round(rest.top - box.bottom)}px between the two halves of the card`);
      if (phone && (!near(rest.left, box.left) || !near(rest.right, box.right))) faults.push(`${name}: the two halves of the card are not one width`);
      const stub = ticket.querySelector("[data-testid=ticket-stub]");
      if (stub && getComputedStyle(stub).borderTopStyle !== "dashed") faults.push(`${name}: no dashed line before the price`);
    }
    const out = faults.length ? [{ severity: "WARN", checkName: "The card of one thing is not in its shape", detail: faults.slice(0, 4).join(" | ") }] : [];
    return { out, metrics: { heads: heads.length } };
  });
}
