import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { applyThemeChoice } from "@/lib/theme-choice";

/**
 * Switching the theme fades the page across, logo included, instead of
 * jumping (Sapir 07/12/2026, thread «Add small delightful touches to the
 * site»). The View Transitions API does the fade; where it is missing, or
 * under reduced motion, the switch is immediate as before. The choice is
 * stored either way.
 */

let reduced = false;

beforeEach(() => {
  reduced = false;
  document.documentElement.removeAttribute("data-theme");
  window.localStorage.clear();
  window.matchMedia = vi.fn().mockImplementation((q) => ({
    matches: q.includes("prefers-reduced-motion") ? reduced : false,
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  delete document.startViewTransition;
});

describe("applyThemeChoice fades where the browser can", () => {
  it("runs the switch inside a view transition, called on the document", () => {
    const calls = [];
    document.startViewTransition = vi.fn(function start(update) {
      calls.push(this);
      update();
      return { finished: Promise.resolve() };
    });
    applyThemeChoice("dark");
    expect(document.startViewTransition).toHaveBeenCalledTimes(1);
    expect(calls[0]).toBe(document);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });

  it("under reduced motion: no transition, the switch is immediate", () => {
    reduced = true;
    document.startViewTransition = vi.fn();
    applyThemeChoice("dark");
    expect(document.startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("without the API: the switch is immediate, light removes the attribute and the key", () => {
    applyThemeChoice("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    applyThemeChoice("light");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(window.localStorage.getItem("theme")).toBeNull();
  });

  it("a transition that throws still switches the theme", () => {
    document.startViewTransition = vi.fn(() => {
      throw new Error("InvalidStateError");
    });
    applyThemeChoice("system");
    expect(document.documentElement.getAttribute("data-theme")).toBe("system");
  });
});
