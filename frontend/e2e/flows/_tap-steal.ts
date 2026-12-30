import type { Page } from "@playwright/test";

/**
 * Module:   _tap-steal
 * Purpose:  Find the spots on a page where the INVISIBLE part of one control
 *           takes a tap that would otherwise reach a different control under
 *           it. The «4 taps until the business page opened» bug (MEH-4162).
 * Does NOT: judge size (axe `target-size` does, flows/12) or look at pixels.
 * History:  MEH-4300 (creation, from the 04/12 prod sweep of MEH-4162).
 *
 * WHY axe could not see it. `target-size` measures an element's own box. The
 * card badges carried `.tap-area`, a 44×44 `::before` around a ~20px pill:
 * their box passed, and the ring over the photo link took the taps.
 *
 * HOW. The page is scrolled one screen at a time. At every point of a 6px grid
 * the control under the finger (`elementFromPoint`, then the nearest
 * a/button/input…) is checked against its DRAWN parts: its own box when it
 * paints a background or border, otherwise its painted children and its text.
 * A point outside every drawn part is the control's invisible margin. The
 * control is then made `pointer-events: none` for one more `elementFromPoint`:
 * if a different control is under it, the margin steals that control's tap.
 *
 * Allowed on purpose (Sapir 04/12, MEH-4307: «רק מה שצריך»), each as narrow
 * as its reason:
 * - the card heart's 6px ring (MEH-3195), within 7px of the drawn circle only.
 *   A tap that close to the heart is aimed at it, and it answers in place;
 * - an explicit `type="submit"` button over a text or email field of its own
 *   form (the newsletter arrow at the end of the email box: inline submit).
 *
 * The whole page is swept (to `maxScroll`), so the site footer is covered.
 *
 * Blind spots: a control with no drawn part at all (an empty full-cover link)
 * is skipped; a transparent border counts as drawn; roles outside `CTL`
 * (tab, switch, menuitem) are not controls here; Chromium only.
 */
export type TapSteal = { steals: string; points: number; sample: [number, number] };

export async function findTapSteals(page: Page, maxScroll = 15000): Promise<TapSteal[]> {
  return page.evaluate(async (max) => {
    const CTL = 'a[href], button, [role="button"], [role="link"], input, select, textarea, summary, label';
    const STEP = 6;
    const CARD = '[data-testid="producer-card"]';
    const out = new Map<string, { n: number; sample: [number, number] }>();
    const drawnRects = (c: Element): DOMRect[] => {
      const rs: DOMRect[] = [];
      const walk = (el: Element) => {
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none") return;
        const bg = cs.backgroundColor;
        const painted =
          (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") ||
          parseFloat(cs.borderTopWidth) > 0 ||
          ["IMG", "svg", "INPUT", "SELECT", "TEXTAREA"].includes(el.tagName);
        if (painted) {
          rs.push(el.getBoundingClientRect());
          return;
        }
        for (const n of Array.from(el.childNodes)) {
          if (n.nodeType === 3 && n.textContent?.trim()) {
            const r = document.createRange();
            r.selectNodeContents(n);
            rs.push(...Array.from(r.getClientRects()));
          } else if (n.nodeType === 1) walk(n as Element);
        }
      };
      walk(c);
      return rs;
    };
    // A drawn part smaller than 24px counts as 24px around its centre: a ring
    // up to the WCAG 2.5.8 minimum (MEH-813: a 24px chip around a 20px pill)
    // is the control's own target, not a steal.
    const MIN = 24;
    const grow = (lo: number, hi: number): [number, number] => {
      const pad = Math.max(0, (MIN - (hi - lo)) / 2);
      return [lo - pad, hi + pad];
    };
    const inside = (x: number, y: number, r: DOMRect) => {
      const [l, rt] = grow(r.left, r.right);
      const [t, b] = grow(r.top, r.bottom);
      return x >= l - 1 && x <= rt + 1 && y >= t - 1 && y <= b + 1;
    };
    const label = (el: Element) => {
      const h = el as HTMLElement;
      const t = h.dataset?.testid || h.dataset?.badge || el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 25);
      return `${el.tagName.toLowerCase()}${t ? `[${t}]` : ""}`;
    };
    const allowed = (c: Element, d: Element, x: number, y: number) => {
      if (c.matches('[data-testid="card-heart"]')) {
        const r = c.getBoundingClientRect();
        return x >= r.left - 7 && x <= r.right + 7 && y >= r.top - 7 && y <= r.bottom + 7;
      }
      return (
        c.getAttribute("type") === "submit" &&
        d instanceof HTMLInputElement &&
        ["email", "text", "search"].includes(d.type) &&
        !!(c as HTMLButtonElement).form &&
        (c as HTMLButtonElement).form === d.form
      );
    };
    const vh = innerHeight;
    const vw = document.documentElement.clientWidth;
    const height = Math.min(document.documentElement.scrollHeight, max);
    // Step by exactly the band checked below (y 70 … vh − 90), so the bands
    // meet and no strip of the page goes unchecked.
    for (let sy = 0; sy < height; sy += vh - 160) {
      scrollTo(0, sy);
      await new Promise((r) => setTimeout(r, 250));
      // Skip the sticky header band and the BottomNav band: fixed chrome is
      // the same on every screen and is not a card.
      for (let y = 70; y < vh - 90; y += STEP) {
        for (let x = 3; x < vw; x += STEP) {
          const c = document.elementFromPoint(x, y)?.closest(CTL);
          if (!c) continue;
          // Hit-testing snaps to device pixels (2.75 on Pixel 5), so a point
          // up to a pixel outside a box can still return it: on a business
          // page whose product rows share an edge at y = 228.64, y = 228 hit
          // the row below, whose box starts at 228.64 (spec 71, 10/12). Two
          // controls that only touch are not a steal; a real steal is a point
          // inside the control's own box that it does not draw.
          const box = c.getBoundingClientRect();
          if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
          const rs = drawnRects(c);
          if (!rs.length || rs.some((r) => inside(x, y, r))) continue;
          const el = c as HTMLElement;
          const prev = el.style.pointerEvents;
          el.style.pointerEvents = "none";
          // The card is a click target too (<article onClick>, not in CTL): a
          // BUTTON's ring over the card body takes a tap that opens the page.
          // A link inside the card is not counted there — it navigates anyway.
          const under = document.elementFromPoint(x, y);
          const d = under?.closest(CTL) ?? (c.tagName === "BUTTON" ? under?.closest(CARD) : null);
          el.style.pointerEvents = prev;
          if (!d || d === c || c.contains(d) || allowed(c, d, x, y)) continue;
          const key = `${label(c)} over ${label(d)}`;
          const f = out.get(key) ?? { n: 0, sample: [x, Math.round(y + scrollY)] as [number, number] };
          f.n++;
          out.set(key, f);
        }
      }
    }
    scrollTo(0, 0);
    return [...out].map(([steals, v]) => ({ steals, points: v.n, sample: v.sample }));
  }, maxScroll);
}
