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
 * Does NOT: judge a box that is centred on purpose (a hero, an empty state,
 *           centred by justify/align-content, align-items or auto margins),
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
      if (cs.minHeight.endsWith("%")) continue; // relative to a parent, not a reserve
      const minHeight = Number.parseFloat(cs.minHeight);
      if (!(minHeight >= limit)) continue;
      if (minHeight >= innerHeight / 2) continue; // a page shell, e.g. min-h-svh
      if (!(el as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // Centred or spread on purpose: the free space is the design.
      if (/center|space|end/.test(cs.justifyContent) || /center|space|end/.test(cs.alignContent)) continue;
      if (el.closest("[data-route-loader], [aria-busy='true'], .leaflet-container")) continue;
      const box = el.getBoundingClientRect();
      if (box.height < minHeight - 1) continue; // not actually held by min-height
      const innerTop = box.top + Number.parseFloat(cs.paddingTop) + Number.parseFloat(cs.borderTopWidth);
      const inner = box.bottom - Number.parseFloat(cs.paddingBottom) - Number.parseFloat(cs.borderBottomWidth);
      // What is drawn in it: in-flow children that are seen (a framer child
      // still at opacity 0 is not), looking through display:contents wrappers.
      let top = Number.POSITIVE_INFINITY;
      let bottom = Number.NEGATIVE_INFINITY;
      const walk = (parent: Element) => {
        for (const child of parent.children) {
          const s = getComputedStyle(child);
          if (s.display === "contents") {
            walk(child);
            continue;
          }
          if (s.position === "absolute" || s.position === "fixed" || s.display === "none") continue;
          if (!(child as HTMLElement).checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          const r = child.getBoundingClientRect();
          if (r.height === 0 && r.width === 0) continue;
          top = Math.min(top, r.top - Number.parseFloat(s.marginTop || "0"));
          bottom = Math.max(bottom, r.bottom + Number.parseFloat(s.marginBottom || "0"));
        }
      };
      walk(el);
      let gap: number;
      if (bottom === Number.NEGATIVE_INFINITY) {
        // Nothing drawn in it. Text, a background or a border is its own
        // content (a skeleton bar, a coloured block); a bare box is a list
        // that never came, and all of its height is the gap.
        const painted =
          (el.textContent ?? "").trim() !== "" ||
          cs.backgroundImage !== "none" ||
          !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) ||
          Number.parseFloat(cs.borderTopWidth) > 0;
        if (painted) continue;
        gap = Math.round(inner - innerTop);
      } else {
        gap = Math.round(inner - bottom);
        // Centred by align-items, place-items or auto margins: the free space
        // is split above and below the content, so it is the design too.
        if (top - innerTop >= gap / 2 - 1) continue;
      }
      // Only the space min-height added: a box stretched by its grid or flex
      // row (it would be as tall without min-height) is the row's business.
      if (gap >= limit && box.height <= minHeight + 1) out.push({ where: name(el), gap, minHeight: Math.round(minHeight) });
    }
    return out;
  }, EMPTY_HOLD_PX);
}

/** In the error of a page the browser stopped drawing; see installFrame. */
export const NO_FRAMES = "the browser stopped drawing this page";

/**
 * One frame, or an error when none comes for `deadMs`. Chromium sometimes
 * stops delivering frames to a headless page (22/12, trace of run 51042518472:
 * the walk's evaluate never ended), and a bare requestAnimationFrame then
 * waits out the whole test timeout. The page is not read in that state: lazy
 * parts mount from an IntersectionObserver, which needs frames too, so an
 * empty hold in them would be missed. The caller opens it again
 * (onDrawnPage). 3 s is a dead page, not a slow runner. Installed in the
 * page, since evaluate carries no imports.
 */
async function installFrame(page: Page, deadMs = 3000): Promise<void> {
  await page.evaluate(
    ([ms, message]) => {
      (window as unknown as { __holdFrame: () => Promise<void> }).__holdFrame = () =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(message)), ms);
          requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          });
        });
    },
    [deadMs, NO_FRAMES] as const,
  );
}

/** Runs `read`, which opens its own page, again when that page got no frames. */
export async function onDrawnPage<T>(read: () => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= tries || !String(error).includes(NO_FRAMES)) throw error;
    }
  }
}

/** Lazy parts mount when scrolled to: walk down the page once. */
export async function walkPage(page: Page): Promise<void> {
  await installFrame(page);
  await page.evaluate(async () => {
    const frame = (window as unknown as { __holdFrame: () => Promise<void> }).__holdFrame;
    // At most 40 screens: a list that loads more on scroll never ends.
    for (let y = 0, step = 0; y < document.documentElement.scrollHeight && step < 40; y += innerHeight, step++) {
      scrollTo({ top: y, behavior: "instant" });
      for (let f = 0; f < 8; f++) await frame();
    }
  });
}

/**
 * Waits until no streamed boundary is left and the page height has not
 * changed for 60 frames (counted, not timed: a loaded runner is slow, not
 * different), up to `maxFrames` frames. False: it never went quiet.
 */
export async function quietPage(page: Page, maxFrames = 900): Promise<boolean> {
  await installFrame(page);
  return page.evaluate(async (max) => {
    const frame = (window as unknown as { __holdFrame: () => Promise<void> }).__holdFrame;
    let last = -1;
    let still = 0;
    for (let f = 0; f < max; f++) {
      await frame();
      const h = document.documentElement.scrollHeight;
      const streaming = !!document.querySelector('template[id^="B:"], div[hidden][id^="S:"]');
      still = h === last && !streaming ? still + 1 : 0;
      last = h;
      if (still >= 60) return true;
    }
    return false;
  }, maxFrames);
}
