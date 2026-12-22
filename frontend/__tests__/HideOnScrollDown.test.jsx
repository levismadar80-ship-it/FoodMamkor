import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { useRef } from "react";
import Pressable from "@/components/ui/Pressable";
import { useHideOnScrollDown } from "@/lib/use-hide-on-scroll-down";

// framer-motion's useScroll reads layout jsdom does not have, so the test drives
// its scrollY motion value directly; the real scroll is covered by spec 74.
const scroll = vi.hoisted(() => {
  const listeners = new Set();
  let current = 0;
  let previous;
  return {
    value: { get: () => current, getPrevious: () => previous },
    set(y) { previous = current; current = y; listeners.forEach((fn) => fn(y)); },
    listeners,
  };
});
vi.mock("framer-motion", async () => {
  const { useEffect } = await import("react");
  return {
    useScroll: () => ({ scrollY: scroll.value }),
    useMotionValueEvent: (_value, _event, fn) => {
      useEffect(() => {
        scroll.listeners.add(fn);
        return () => scroll.listeners.delete(fn);
      });
    },
  };
});

// MEH-3080 (Sapir 15/12, «נעלמת למטה, חוזרת למעלה»): the phone category rail
// leaves on a scroll down and comes back on a scroll up.
function Rail() {
  const ref = useRef(null);
  const hidden = useHideOnScrollDown({ containerRef: ref });
  return (
    <div ref={ref} data-testid="rail" data-hidden={String(hidden)}>
      <Pressable>קטגוריה</Pressable>
    </div>
  );
}

function scrollTo(y) {
  act(() => scroll.set(y));
}

describe("useHideOnScrollDown", () => {
  beforeEach(() => scroll.set(0));

  it("hides on a scroll down, shows again on a scroll up, and always shows near the top", () => {
    render(<Rail />);
    const rail = screen.getByTestId("rail");
    expect(rail.dataset.hidden).toBe("false");
    scrollTo(400);
    expect(rail.dataset.hidden).toBe("true");
    scrollTo(300);
    expect(rail.dataset.hidden).toBe("false");
    scrollTo(600);
    expect(rail.dataset.hidden).toBe("true");
    scrollTo(50);
    expect(rail.dataset.hidden).toBe("false");
  });

  it("stays put while focus is inside the rail (a keyboard user never tabs into a hidden rail)", () => {
    render(<Rail />);
    screen.getByRole("button").focus();
    scrollTo(400);
    expect(screen.getByTestId("rail").dataset.hidden).toBe("false");
  });
});
