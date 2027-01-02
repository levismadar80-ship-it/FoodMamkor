/**
 * Module:   _resize-loop
 * Purpose:  Name the element behind «ResizeObserver loop completed with
 *           undelivered notifications». The browser's message names nothing,
 *           so a test that passed on retry (94-every-page-big-text on Safari,
 *           1/1/2027) left no way to tell which part of the page looped.
 * How:      Wraps the page's ResizeObserver and remembers the size each element
 *           was last reported with. When the browser raises the error, the
 *           elements whose size is no longer that one, or that were never
 *           reported, are the ones it did not get to.
 * Does NOT: change what an observer receives or when, or excuse the error: the
 *           load guard still fails the test.
 * Related:  _load-guard.ts (installs it and prints what it found).
 * History:  MEH-4821 (creation).
 */
import type { Page } from "@playwright/test";

export type ResizeLoop = { url: string; undelivered: string[]; lastReported: string[] };

/** Only what was reported this close to the error belongs to its frame. */
const SAME_FRAME_MS = 50;

export async function recordResizeLoops(page: Page, onLoop: (loop: ResizeLoop) => void): Promise<void> {
  await page.exposeBinding("__loadGuardResizeLoop", (_src, loop: ResizeLoop) => onLoop(loop));
  await page.addInitScript((sameFrameMs) => {
    const w = window as unknown as { __loadGuardResizeLoop?: (loop: unknown) => void };
    if (window.top !== window || typeof ResizeObserver === "undefined") return;
    type Size = { w: number; h: number };
    /** One map per live observer: an element can have two, and each is told on its own. */
    const watched = new Map<ResizeObserver, Map<Element, Size | null>>();
    let reported: { at: number; what: string }[] = [];
    const name = (el: Element) => {
      const testid = el.getAttribute("data-testid");
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${testid ? `[data-testid=${testid}]` : ""}`;
    };
    const text = (s: Size | null) => (s ? `${Math.round(s.w)}x${Math.round(s.h)}` : "never reported");
    const sizeNow = (el: Element): Size => {
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      const px = (...names: string[]) => names.reduce((sum, n) => sum + (Number.parseFloat(css.getPropertyValue(n)) || 0), 0);
      return {
        w: box.width - px("padding-left", "padding-right", "border-left-width", "border-right-width"),
        h: box.height - px("padding-top", "padding-bottom", "border-top-width", "border-bottom-width"),
      };
    };
    const moved = (a: Size | null, b: Size) => !a || Math.abs(a.w - b.w) > 0.5 || Math.abs(a.h - b.h) > 0.5;
    window.ResizeObserver = class extends ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        super((entries, self) => {
          for (const { target, contentRect } of entries) {
            const size = { w: contentRect.width, h: contentRect.height };
            watched.get(self)?.set(target, size);
            reported.push({ at: performance.now(), what: `${name(target)} ${text(size)}` });
          }
          reported = reported.slice(-12);
          callback(entries, self);
        });
      }
      observe(target: Element, options?: ResizeObserverOptions) {
        const own = watched.get(this) ?? new Map<Element, Size | null>();
        watched.set(this, own.set(target, null));
        super.observe(target, options);
      }
      unobserve(target: Element) {
        watched.get(this)?.delete(target);
        super.unobserve(target);
      }
      disconnect() {
        watched.delete(this);
        super.disconnect();
      }
    };
    window.addEventListener("error", (e) => {
      if (!/ResizeObserver loop/.test(e.message)) return;
      const undelivered = [...watched.values()].flatMap((own) =>
        [...own].filter(([el, last]) => el.isConnected && moved(last, sizeNow(el))).map(([el, last]) => `${name(el)} ${text(last)} → ${text(sizeNow(el))}`),
      );
      const now = performance.now();
      w.__loadGuardResizeLoop?.({
        url: location.pathname + location.search,
        undelivered,
        lastReported: reported.filter((r) => now - r.at < sameFrameMs).map((r) => r.what),
      });
    });
  }, SAME_FRAME_MS);
}

/** What the load guard prints under its list of problems. */
export const resizeLoopLines = (loops: readonly ResizeLoop[] = []): string =>
  loops
    .map((l) => `\n  · ResizeObserver loop on ${l.url}: not delivered ${l.undelivered.join(", ") || "(none still differs)"}; reported just before: ${l.lastReported.join(", ") || "nothing"}`)
    .join("");
