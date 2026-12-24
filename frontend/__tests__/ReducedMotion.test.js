/**
 * MEH-4467 (skills sweep 24/12) — a scroll called from code asks the visitor's
 * reduced-motion setting. The lint rule structural/reduced-motion-scroll keeps
 * callers on this helper; here is what the helper answers.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion, scrollBehavior } from "@/lib/reduced-motion";

const setting = (matches) =>
  vi.stubGlobal("matchMedia", vi.fn((query) => ({ matches: matches && query.includes("reduce") })));

describe("scrollBehavior", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("jumps when the visitor asked for less motion", () => {
    setting(true);
    expect([prefersReducedMotion(), scrollBehavior()]).toEqual([true, "auto"]);
  });

  it("glides otherwise", () => {
    setting(false);
    expect([prefersReducedMotion(), scrollBehavior()]).toEqual([false, "smooth"]);
  });

  it("reads the setting at each call, not once", () => {
    setting(false);
    expect(scrollBehavior()).toBe("smooth");
    setting(true);
    expect(scrollBehavior()).toBe("auto");
  });
});
