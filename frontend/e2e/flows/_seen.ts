import { errors, expect, type Locator } from "@playwright/test";

/**
 * Module:   _seen
 * Purpose:  `expectSeen(locator)`: assert what a visitor perceives, not that an
 *           element is in the DOM. Fails when the element is off-screen, faded
 *           out (it or any ancestor), or covered by something else.
 * Does NOT: wait for data or for a page to load (gate on that first), click,
 *           or check text. It never skips: an element that is missing fails.
 * Related:  e2e/flows/00-seen-selftest.spec.ts (red/green self-test),
 *           components/FadeInSection.jsx (the reveal it was written for),
 *           e2e/_screen-checks.mjs:23 (the same opacity idea, for screenshots).
 * History:  MEH-4131 (creation, 01/12/2026). v1.5.28 shipped every business
 *           page with «אודות» at opacity 0 (MEH-4129) while every spec stayed
 *           green: Playwright's toBeVisible() counts opacity 0 as visible
 *           (playwright.dev/docs/actionability).
 *
 * The three checks, each named in the failure message:
 *   (a) in-viewport — after scrollIntoViewIfNeeded, a non-empty box that
 *       overlaps the viewport.
 *   (b) opaque — the element and every ancestor have computed opacity ≥ 0.99
 *       and visibility "visible". Opacity multiplies down the tree, so a
 *       faded wrapper hides a child whose own opacity is 1.
 *   (c) on-top — document.elementFromPoint at the centre of the visible part
 *       of the box is the element or inside it.
 * Polled with expect.poll (no fixed wait, MEH-2972): a reveal that runs passes
 * as soon as it finishes; one that never runs fails at the poll timeout.
 * A missing element fails as (a) "not attached". When (c) finds a fixed or
 * sticky bar over an element that is already on screen (BottomNav, the cookie
 * banner, the sticky contact bar), it scrolls the element to the centre once
 * and samples again, as a visitor would scroll.
 *
 * Opacity < 0.99 on any ancestor fails, a deliberate 0.6 "disabled" look too:
 * don't use expectSeen on a dimmed state.
 *
 * Accepted blind spots (false greens it cannot catch):
 *   - text colour equal to the background, color: transparent;
 *   - clip-path, clip, overflow:hidden or height:0 on an ancestor (the
 *     element's own box is read, not its clipped box);
 *   - filter: opacity(0), mix-blend-mode, content-visibility;
 *   - a pointer-events:none overlay (elementFromPoint looks through it);
 *   - a cover over part of the element that leaves the centre clear;
 *   - the element's own children being invisible while it is fine.
 * False reds: a target with pointer-events:none, or display:contents (0×0
 * box), or one inside a shadow root or iframe. None of the call sites is one.
 */

export type SeenResult = "ok" | `(${"a" | "b" | "c"}) ${string}`;

export async function seenState(target: Locator): Promise<SeenResult> {
  if ((await target.count()) === 0) return "(a) in-viewport: element not attached";
  await target.scrollIntoViewIfNeeded({ timeout: 1_000 }).catch(() => {});
  return target.evaluate((el): SeenResult => {
    const name = (n: Element) => n.tagName.toLowerCase() + (n.id ? `#${n.id}` : "");
    const pinned = (n: Element | null) => {
      for (; n; n = n.parentElement) {
        const p = getComputedStyle(n).position;
        if (p === "fixed" || p === "sticky") return true;
      }
      return false;
    };
    const sample = (): SeenResult => {
      const r = el.getBoundingClientRect();
      const W = document.documentElement.clientWidth; // innerWidth grows with a page that is too wide
      const H = window.innerHeight;
      const left = Math.max(r.left, 0);
      const right = Math.min(r.right, W);
      const top = Math.max(r.top, 0);
      const bottom = Math.min(r.bottom, H);
      if (r.width <= 0 || r.height <= 0 || right <= left || bottom <= top) {
        return `(a) in-viewport: box ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)} in a ${W}×${H} viewport`;
      }
      for (let n: Element | null = el; n; n = n.parentElement) {
        const s = getComputedStyle(n);
        const tag = name(n);
        if (Number(s.opacity) < 0.99) return `(b) opaque: <${tag}> has opacity ${s.opacity}`;
        if (s.visibility !== "visible") return `(b) opaque: <${tag}> has visibility ${s.visibility}`;
      }
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(hit === el || el.contains(hit))) {
        return `(c) on-top: <${hit ? name(hit) : "nothing"}> is at the centre (${Math.round(x)},${Math.round(y)})`;
      }
      return "ok";
    };
    const first = sample();
    if (!first.startsWith("(c)") || pinned(el)) return first;
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(
      (Math.max(r.left, 0) + Math.min(r.right, document.documentElement.clientWidth)) / 2,
      (Math.max(r.top, 0) + Math.min(r.bottom, window.innerHeight)) / 2,
    );
    if (!pinned(hit)) return first;
    el.scrollIntoView({ block: "center" });
    return sample();
  }, undefined, { timeout: 1_000 }).catch((error: unknown): SeenResult => {
    // A resolved locator can briefly detach or stop matching during hydration.
    // Keep this failed sample inside expect.poll; other errors still escape.
    if (!(error instanceof errors.TimeoutError)) throw error;
    return "(a) in-viewport: element not sampled before locator evaluation timed out";
  });
}

export async function expectSeen(target: Locator, label = "element", timeout?: number): Promise<void> {
  await expect
    .poll(() => seenState(target), {
      message: `${label} must be seen by the visitor: in the viewport (a), not faded (b), not covered (c)`,
      ...(timeout ? { timeout } : {}),
    })
    .toBe("ok");
}
