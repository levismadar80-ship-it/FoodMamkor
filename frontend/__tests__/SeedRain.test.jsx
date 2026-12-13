/**
 * MEH-4420 (small delight 15) — five quick taps on the footer logo make the
 * logo's seeds rain down the screen, then the layer goes away.
 */
import { render, fireEvent, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  useSeedRainTaps,
  TAPS_NEEDED,
  TAP_WINDOW_MS,
  SEED_COUNT,
  RAIN_TOTAL_MS,
} from "@/components/brand/SeedRain";

function Harness() {
  const { onClick, rain } = useSeedRainTaps();
  return (
    <>
      <a href="/" data-testid="logo" onClick={onClick}>
        logo
      </a>
      {rain}
    </>
  );
}

const layer = () => document.querySelector("[data-seed-rain]");
let reduce = false;

beforeEach(() => {
  vi.useFakeTimers();
  reduce = false;
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes("reduce") ? reduce : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

/** Taps the logo `n` times, `gapMs` apart; returns each click's defaultPrevented. */
function tap(el, n, gapMs = 150) {
  const prevented = [];
  for (let i = 0; i < n; i++) {
    if (i) act(() => vi.advanceTimersByTime(gapMs));
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      el.dispatchEvent(ev);
    });
    prevented.push(ev.defaultPrevented);
  }
  return prevented;
}

describe("SeedRain", () => {
  it("five quick taps: the rain appears with every seed, then leaves the DOM", () => {
    const { getByTestId } = render(<Harness />);
    tap(getByTestId("logo"), TAPS_NEEDED);
    expect(layer()).not.toBeNull();
    expect(layer().getAttribute("aria-hidden")).toBe("true");
    expect(layer().querySelectorAll(".seed-rain__seed")).toHaveLength(SEED_COUNT);
    act(() => vi.advanceTimersByTime(RAIN_TOTAL_MS + 10));
    expect(layer()).toBeNull();
  });

  it("four quick taps: no rain", () => {
    const { getByTestId } = render(<Harness />);
    tap(getByTestId("logo"), TAPS_NEEDED - 1);
    expect(layer()).toBeNull();
  });

  it("five slow taps (spread past the window): no rain", () => {
    const { getByTestId } = render(<Harness />);
    tap(getByTestId("logo"), TAPS_NEEDED, TAP_WINDOW_MS / (TAPS_NEEDED - 1) + 50);
    expect(layer()).toBeNull();
  });

  it("the first tap is an ordinary link click; the quick repeats do not navigate", () => {
    const { getByTestId } = render(<Harness />);
    expect(tap(getByTestId("logo"), 3)).toEqual([false, true, true]);
  });

  it("reduced motion: five quick taps make no rain", () => {
    reduce = true;
    const { getByTestId } = render(<Harness />);
    tap(getByTestId("logo"), TAPS_NEEDED);
    expect(layer()).toBeNull();
  });

  it("the count starts again after a rain", () => {
    const { getByTestId } = render(<Harness />);
    tap(getByTestId("logo"), TAPS_NEEDED);
    act(() => vi.advanceTimersByTime(RAIN_TOTAL_MS + 10));
    tap(getByTestId("logo"), 1);
    expect(layer()).toBeNull();
  });
});
