import { render, act, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import FadeInSection, { REVEAL_FAILSAFE_MS } from "@/components/FadeInSection";

vi.mock("@/lib/route-memory", () => ({ useRevealSkip: () => false }));

// MEH-4467: N un-shown blocks share ONE window scroll listener.
let OriginalIO;
beforeEach(() => {
  vi.useFakeTimers();
  OriginalIO = globalThis.IntersectionObserver;
  // An observer that never reports: every block stays un-shown.
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
});
afterEach(() => {
  globalThis.IntersectionObserver = OriginalIO;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const scrollCalls = (spy) => spy.mock.calls.filter(([type]) => type === "scroll");

describe("FadeInSection shared scroll listener (MEH-4467)", () => {
  it("adds one passive scroll listener for several blocks and removes it after all unmount", () => {
    const add = vi.spyOn(globalThis, "addEventListener");
    const remove = vi.spyOn(globalThis, "removeEventListener");
    const { unmount: unmountA } = render(<FadeInSection><p>a</p></FadeInSection>);
    const { unmount: unmountB } = render(<FadeInSection delay={0.1}><p>b</p></FadeInSection>);
    const { unmount: unmountC } = render(<FadeInSection delay={0.2}><p>c</p></FadeInSection>);
    expect(scrollCalls(add)).toHaveLength(1);
    expect(scrollCalls(add)[0][2]).toEqual({ passive: true });
    unmountA();
    unmountB();
    expect(scrollCalls(remove)).toHaveLength(0);
    unmountC();
    expect(scrollCalls(remove)).toHaveLength(1);
  });

  it("a block still shows after a scroll stops, when it is on screen", async () => {
    render(<FadeInSection data-testid="block"><p>x</p></FadeInSection>);
    const el = screen.getByTestId("block");
    el.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, bottom: 10 });
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime((0.6) * 1000 + REVEAL_FAILSAFE_MS + 10);
    });
    expect(el.className).toContain("reveal-shown");
  });
});
