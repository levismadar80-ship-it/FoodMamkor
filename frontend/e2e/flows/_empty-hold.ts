import type { Page } from "@playwright/test";

/**
 * Module:   _empty-hold
 * Purpose:  find space a page holds for content that never came: a box whose
 *           min-height ends 24px or more below the last thing drawn in it.
 *           Sapir's photo of 13/12: «גלו» in the desktop footer held seven
 *           rows (md:min-h-[13.5rem], MEH-3847) and drew four, so a 96px
 *           empty band sat on every page. A layout-shift guard cannot see it
 *           (nothing moves) and a link-set guard cannot either (the links are
 *           right); only the empty space is wrong.
 * Does NOT: judge a box that is centred on purpose (a hero, an empty state),
 *           a page shell (min-height of half the screen or more), a form
 *           control, or anything hidden; and does NOT wait for the page: the
 *           caller does (quietPage below).
 * Related:  flows/72-no-empty-hold.spec.ts (the sweep), its self-test there,
 *           components/Footer.jsx discoverReserve (the case that started it).
 */

export type EmptyHold = { where: string; gap: number; minHeight: number };

/** The smallest band read as empty: one 24px row of a list. Smaller is padding. */
export const EMPTY_HOLD_PX = 24;

export async function findEmptyHolds(page: Page): Promise<EmptyHold[]> {
  return page.evaluate((limit) => {
    const out: { where: string; gap: number; minHeight: number }[] = [];
    const name = (el: Element) => {
      const id = (el as HTMLElement).dataset?.testid || el.id;
      if (id) return `#${id}`;
      const cls = typeof el.className === "string" ? el.className : "";
      return `${el.tagName.toLowerCase()}.${cls.trim().split(/\s+/).slice(0, 6).join(".")}`;
    };
    for (const el of document.querySelectorAll("body *")) {
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON|IMG|SVG|CANVAS|IFRAME|VIDEO)$/i.test(el.tagName)) continue;
      const cs = getComputedStyle(el);
      const minHeight = Number.parseFloat(cs.minHeight);
      if (!(minHeight >= limit)) continue;
      if (minHeight >= innerHeight / 2) continue; // a page shell, e.g. min-h-svh
      if (!(el as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // Centred or spread on purpose: the free space is the design.
      if (/center|space|end/.test(cs.justifyContent) || /center|space|end/.test(cs.alignContent)) continue;
      if (el.closest("[data-route-loader], [aria-busy='true'], .leaflet-container")) continue;
      const box = el.getBoundingClientRect();
      if (box.height < minHeight - 1) continue; // not actually held by min-height
      let bottom = Number.NEGATIVE_INFINITY;
      for (const child of el.children) {
        const s = getComputedStyle(child);
        if (s.position === "absolute" || s.position === "fixed" || s.display === "none") continue;
        const r = child.getBoundingClientRect();
        if (r.height === 0 && r.width === 0) continue;
        bottom = Math.max(bottom, r.bottom + Number.parseFloat(s.marginBottom || "0"));
      }
      // A box with nothing drawn in it but text or a background is a
      // placeholder (a skeleton bar): its own content decides, not children.
      if (bottom === Number.NEGATIVE_INFINITY) continue;
      const inner = box.bottom - Number.parseFloat(cs.paddingBottom) - Number.parseFloat(cs.borderBottomWidth);
      const gap = Math.round(inner - bottom);
      // Only the space min-height added: a box stretched by its grid or flex
      // row (it would be as tall without min-height) is the row's business.
      if (gap >= limit && box.height <= minHeight + 1) out.push({ where: name(el), gap, minHeight: Math.round(minHeight) });
    }
    return out;
  }, EMPTY_HOLD_PX);
}

/**
 * Waits until no streamed boundary is left and the page height has not
 * changed for 60 frames (counted, not timed: a loaded runner is slow, not
 * different), up to 900 frames.
 */
export async function quietPage(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    let last = -1;
    let still = 0;
    for (let f = 0; f < 900; f++) {
      await frame();
      const h = document.documentElement.scrollHeight;
      const streaming = !!document.querySelector('template[id^="B:"], div[hidden][id^="S:"]');
      still = h === last && !streaming ? still + 1 : 0;
      last = h;
      if (still >= 60) return true;
    }
    return false;
  });
}
