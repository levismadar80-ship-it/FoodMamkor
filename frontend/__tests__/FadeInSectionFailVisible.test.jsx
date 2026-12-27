// MEH-4135: the reveal fails visible. Two nets, both run here as behaviour:
//  1. the <head> gate (lib/reveal-gate-inline.js) sets html[data-reveal] only
//     when IntersectionObserver exists, and takes it away again if the app
//     never says it hydrated;
//  2. FadeInSection shows a block that is on screen but whose observer never
//     answered (v1.5.28: a ref that watched nothing, MEH-4129).
// The CSS half (hidden only under [data-reveal]) is held in a real browser by
// e2e/flows/61-reveal-fails-visible.spec.ts.
import { render, act } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import FadeInSection, { REVEAL_FAILSAFE_MS } from "@/components/FadeInSection";
import RevealReady from "@/components/RevealReady";
import {
  REVEAL_GATE_SCRIPT,
  REVEAL_GATE_TIMEOUT_MS,
} from "@/lib/reveal-gate-inline";

vi.mock("@/lib/route-memory", () => ({ useRevealSkip: () => false }));

const html = () => document.documentElement;
const runGate = () => new Function(REVEAL_GATE_SCRIPT)();

let OriginalIO;
beforeEach(() => {
  vi.useFakeTimers();
  OriginalIO = globalThis.IntersectionObserver;
  delete window.__revealReady;
  html().removeAttribute("data-reveal");
  html().removeAttribute("data-app-coming");
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.IntersectionObserver = OriginalIO;
  delete window.__revealReady;
  html().removeAttribute("data-reveal");
  html().removeAttribute("data-app-coming");
});

/** An IntersectionObserver that is created and observes, and never reports. */
class SilentIO {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

describe("reveal gate script (MEH-4135)", () => {
  it("no IntersectionObserver: data-reveal is never set", () => {
    delete globalThis.IntersectionObserver;
    delete window.IntersectionObserver;
    runGate();
    expect(html().hasAttribute("data-reveal")).toBe(false);
  });

  it("app never hydrates: data-reveal is set, then removed after the timeout", () => {
    globalThis.IntersectionObserver = SilentIO;
    runGate();
    expect(html().hasAttribute("data-reveal")).toBe(true);
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(html().hasAttribute("data-reveal")).toBe(false);
  });

  it("app hydrated (RevealReady in the layout, no FadeInSection on the page): data-reveal stays", () => {
    globalThis.IntersectionObserver = SilentIO;
    runGate();
    render(<RevealReady />);
    expect(window.__revealReady).toBe(true);
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(html().hasAttribute("data-reveal")).toBe(true);
  });
});

// 26/12: on /producers the plain search form came in after 4 s and left again
// when the app started, so «סינון» moved 56px twice under the finger.
describe("what stands in for the app waits for the load to end", () => {
  const coming = () => html().hasAttribute("data-app-coming");

  it("scripts still on their way: the flag stays, however long they take", () => {
    runGate();
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS * 5);
    expect(coming()).toBe(true);
  });

  it("the page loaded and the app never ran: the flag goes, so the form shows", () => {
    runGate();
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS - 1);
    expect(coming()).toBe(true);
    vi.advanceTimersByTime(2);
    expect(coming()).toBe(false);
  });

  it("the app runs: the flag stays, and the form never shows", () => {
    runGate();
    render(<RevealReady />);
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(coming()).toBe(true);
  });

  it("no IntersectionObserver: the flag is set all the same", () => {
    delete globalThis.IntersectionObserver;
    delete window.IntersectionObserver;
    runGate();
    expect(coming()).toBe(true);
  });
});

describe("FadeInSection failsafe when the observer never answers (MEH-4135)", () => {
  const WAIT = 0.6 * 1000 + REVEAL_FAILSAFE_MS + 1; // default duration 0.6s, delay 0

  it("a block on screen is shown after its wait", async () => {
    globalThis.IntersectionObserver = SilentIO;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(
        /** @type {DOMRect} */ ({
          top: 10,
          bottom: 210,
          left: 0,
          right: 300,
          width: 300,
          height: 200,
        }),
      );
    const { container } = render(
      <FadeInSection>
        <p>about</p>
      </FadeInSection>,
    );
    const el = container.firstElementChild;
    expect(el.classList.contains("reveal-shown")).toBe(false);
    await act(async () => {
      vi.advanceTimersByTime(WAIT);
    });
    expect(el.classList.contains("reveal-shown")).toBe(true);
    spy.mockRestore();
  });

  it("a block below the fold keeps waiting for the scroll (the reveal still works)", async () => {
    globalThis.IntersectionObserver = SilentIO;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(
        /** @type {DOMRect} */ ({
          top: 5000,
          bottom: 5200,
          left: 0,
          right: 300,
          width: 300,
          height: 200,
        }),
      );
    const { container } = render(
      <FadeInSection>
        <p>later</p>
      </FadeInSection>,
    );
    await act(async () => {
      vi.advanceTimersByTime(WAIT);
    });
    expect(container.firstElementChild.classList.contains("reveal-shown")).toBe(
      false,
    );
    spy.mockRestore();
  });

  it("a block below the fold with a dead observer is shown once it is scrolled to", async () => {
    globalThis.IntersectionObserver = SilentIO;
    let top = 5000;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(
        () =>
          /** @type {DOMRect} */ ({
            top,
            bottom: top + 200,
            left: 0,
            right: 300,
            width: 300,
            height: 200,
          }),
      );
    const { container } = render(
      <FadeInSection>
        <p>later</p>
      </FadeInSection>,
    );
    const el = container.firstElementChild;
    await act(async () => {
      vi.advanceTimersByTime(WAIT);
    });
    expect(el.classList.contains("reveal-shown")).toBe(false);
    top = 100; // the visitor scrolled down to it
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(WAIT);
    });
    expect(el.classList.contains("reveal-shown")).toBe(true);
    spy.mockRestore();
  });

  it("a parent's `shown` that never comes does not keep an on-screen block hidden", async () => {
    globalThis.IntersectionObserver = SilentIO;
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(
        /** @type {DOMRect} */ ({
          top: 10,
          bottom: 210,
          left: 0,
          right: 300,
          width: 300,
          height: 200,
        }),
      );
    const { container } = render(
      <FadeInSection shown={false}>
        <p>row item</p>
      </FadeInSection>,
    );
    await act(async () => {
      vi.advanceTimersByTime(WAIT);
    });
    expect(container.firstElementChild.classList.contains("reveal-shown")).toBe(
      true,
    );
    spy.mockRestore();
  });
});
