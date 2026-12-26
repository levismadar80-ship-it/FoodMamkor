import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useStickyBar } from "@/app/[locale]/producer/[id]/hooks/useStickyBar";
import { useScrolledPast } from "@/lib/use-scrolled-past";

// MEH-4711: one IntersectionObserver call can carry several entries for the
// same element, oldest first. Only the last one is the current state.
let fire;
beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb) { fire = (...entries) => act(() => cb(entries)); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

const inView = { isIntersecting: true, boundingClientRect: { bottom: 300 }, rootBounds: { top: 0 } };
const above = { isIntersecting: false, boundingClientRect: { bottom: -50 }, rootBounds: { top: 0 } };

function StickyProbe() {
  const { inlineCTARef, isBarVisible } = useStickyBar({ producerId: "p1" });
  return <div ref={inlineCTARef} data-testid="probe">{String(isBarVisible)}</div>;
}

function PastProbe() {
  const [setEl, past] = useScrolledPast();
  return <div ref={setEl} data-testid="probe">{String(past)}</div>;
}

it.each([["the business page's sticky bar", StickyProbe], ["useScrolledPast", PastProbe]])(
  "%s: two entries in one call, the last one wins",
  (_name, Probe) => {
    render(<Probe />);
    fire(inView, above);
    expect(screen.getByTestId("probe")).toHaveTextContent("true");
    fire(above, inView);
    expect(screen.getByTestId("probe")).toHaveTextContent("false");
  },
);
