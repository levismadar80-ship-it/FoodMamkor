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
 * Allowed on purpose (both return before counting):
 * - the card heart's 6px ring (MEH-3195). A tap that close to the heart is
 *   aimed at the heart, and the heart answers by filling in, in place;
 * - a form's submit button over a field of its own form (the newsletter arrow
 *   inside the email box). That is the inline-submit pattern: the button IS
 *   the end of the field.
 */
export type TapSteal = { steals: string; points: number; sample: [number, number] };

export async function findTapSteals(page: Page, maxScroll = 6000): Promise<TapSteal[]> {
  return page.evaluate(async (max) => {
    const CTL = 'a[href], button, [role="button"], [role="link"], input, select, textarea, summary, label';
    const STEP = 6;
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
    const inside = (x: number, y: number, r: DOMRect) =>
      x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1;
    const label = (el: Element) => {
      const h = el as HTMLElement;
      const t = h.dataset?.testid || h.dataset?.badge || el.getAttribute("aria-label") || (el.textContent || "").trim().slice(0, 25);
      return `${el.tagName.toLowerCase()}${t ? `[${t}]` : ""}`;
    };
    const allowed = (c: Element, d: Element) =>
      c.matches('[data-testid="card-heart"]') ||
      (c instanceof HTMLButtonElement && c.type === "submit" && !!c.form && c.form.contains(d));
    const vh = innerHeight;
    const vw = innerWidth;
    const height = Math.min(document.documentElement.scrollHeight, max);
    for (let sy = 0; sy < height; sy += vh - 100) {
      scrollTo(0, sy);
      await new Promise((r) => setTimeout(r, 250));
      // Skip the sticky header band and the BottomNav band: fixed chrome is
      // the same on every screen and is not a card.
      for (let y = 70; y < vh - 90; y += STEP) {
        for (let x = 3; x < vw; x += STEP) {
          const c = document.elementFromPoint(x, y)?.closest(CTL);
          if (!c) continue;
          const rs = drawnRects(c);
          if (!rs.length || rs.some((r) => inside(x, y, r))) continue;
          const el = c as HTMLElement;
          const prev = el.style.pointerEvents;
          el.style.pointerEvents = "none";
          const d = document.elementFromPoint(x, y)?.closest(CTL);
          el.style.pointerEvents = prev;
          if (!d || d === c || c.contains(d) || allowed(c, d)) continue;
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
