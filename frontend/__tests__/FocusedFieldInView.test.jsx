import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, screen } from "@testing-library/react";
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import FocusedFieldInView from "@/components/FocusedFieldInView";

/**
 * Which focused element is moved out from under the header (MEH-4467). That
 * Safari leaves it there, and that the scroll shows it: e2e/flows/88.
 */
const HEADER = 60;
const BOX = <textarea key="e" data-testid="target" aria-label="a" />;
let scrolled;
let pageResized;
let watching;

beforeEach(() => {
  document.documentElement.style.setProperty("--chrome-top", `${HEADER}px`);
  vi.stubGlobal("requestAnimationFrame", (run) => { run(); return 0; });
  vi.stubGlobal("ResizeObserver", class { constructor(run) { pageResized = run; } observe() { watching = true; } disconnect() { watching = false; } });
  document.elementFromPoint = vi.fn(() => null); // jsdom has no layout
  scrolled = vi.fn();
  watching = false;
  Element.prototype.scrollIntoView = scrolled;
});
afterEach(() => {
  document.documentElement.style.removeProperty("--chrome-top");
  delete Element.prototype.scrollIntoView;
  delete document.elementFromPoint;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function focusAt(top, markup) {
  render(
    <>
      <FocusedFieldInView />
      {markup}
    </>,
  );
  const el = screen.getByTestId("target");
  el.getBoundingClientRect = () => ({ top, bottom: top + 44, height: 44 });
  act(() => el.focus());
}

describe("FocusedFieldInView", () => {
  it("moves a text field that stopped under the header", () => {
    focusAt(-12, <input data-testid="target" aria-label="a" />);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  it("moves a tall text box whose first lines are under a second bar", () => {
    render(<nav data-testid="tabs" data-top-bar="always">x</nav>);
    document.elementFromPoint.mockReturnValue(screen.getByTestId("tabs"));
    focusAt(HEADER + 10, BOX);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  it("moves a tall text box cut at the foot of the screen, above the bar there", () => {
    document.documentElement.style.scrollPaddingBottom = "80px";
    focusAt(window.innerHeight - 80 - 40, BOX);
    document.documentElement.style.scrollPaddingBottom = "";
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  // jsdom's window is 768 px high.
  it("moves a text box whose foot is below the screen", () => {
    focusAt(window.innerHeight - 30, <Textarea data-testid="target" aria-label="a" />);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  it("moves a text box whose foot is under the bottom bar", () => {
    document.documentElement.style.scrollPaddingBottom = "80px";
    focusAt(window.innerHeight - 100, <Textarea data-testid="target" aria-label="a" />);
    document.documentElement.style.scrollPaddingBottom = "";
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
  });

  it.each([["while it is held down", [], 0], ["once the finger is up", ["pointerup"], 1], ["once the page took the finger to scroll", ["pointercancel"], 1]])("a press on that box: %s", (_name, then, times) => {
    render(<><FocusedFieldInView /><Textarea data-testid="target" aria-label="a" /></>);
    const box = screen.getByTestId("target");
    box.getBoundingClientRect = () => ({ top: window.innerHeight - 30, bottom: window.innerHeight + 14, height: 44 });
    for (const type of ["pointerdown", ...then]) box.dispatchEvent(new Event(type, { bubbles: true }));
    act(() => box.focus());
    expect(scrolled).toHaveBeenCalledTimes(times);
    box.dispatchEvent(new Event("pointerup", { bubbles: true }));
  });

  it.each([
    ["a text box that ends at the foot of the screen", window.innerHeight - 44, BOX],
    ["a field already clear of the header", HEADER, <input key="a" data-testid="target" aria-label="a" />],
    ["a button, which Safari places by itself", -12, <Button key="b" data-testid="target">a</Button>],
    ["a field in a dialog", -12, <div key="c" role="dialog"><input data-testid="target" aria-label="a" /></div>],
    ["a field in a bar that sticks to the top", -12, <div key="d" data-top-bar="always"><input data-testid="target" aria-label="a" /></div>],
  ])("leaves %s", (_name, top, markup) => {
    focusAt(top, markup);
    expect(scrolled).not.toHaveBeenCalled();
  });

  // Sentry JAVASCRIPT-NEXTJS-31. A listener's exception does not come out of
  // dispatchEvent, so it is read from the window's error event.
  it("ignores a focusin whose target is not an element", () => {
    const failed = vi.fn((event) => event.preventDefault());
    window.addEventListener("error", failed);
    render(<FocusedFieldInView />);
    document.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    window.removeEventListener("error", failed);
    expect(failed).not.toHaveBeenCalled();
  });

  // Safari has no scroll anchoring: a part that grows above pushes the focus away.
  describe("when the page grows above the control in focus", () => {
    function growAround({ keyboard = true, scrolledAway = false, now = window.innerHeight + 100, markup = <Button data-testid="target">a</Button>, onGrowth = () => {} }) {
      render(<><FocusedFieldInView />{markup}</>);
      const el = screen.getByTestId("target");
      let top = 300;
      el.getBoundingClientRect = () => ({ top, bottom: top + 44, height: 44 });
      const matches = el.matches.bind(el);
      el.matches = (selector) => (selector === ":focus-visible" ? keyboard : matches(selector));
      act(() => el.focus());
      if (scrolledAway) {
        // By wheel at once, or by a screen reader (no wheel, no finger) later on.
        if (scrolledAway === "later") vi.spyOn(performance, "now").mockReturnValue(performance.now() + 501);
        else document.body.dispatchEvent(new Event(scrolledAway, { bubbles: true }));
        top = -500;
        document.dispatchEvent(new Event("scroll"));
      }
      top = now;
      onGrowth();
      pageResized();
    }

    // Watching it all the time made Safari report "ResizeObserver loop" on the home page.
    it("watches the page's height only while it keeps a control", () => {
      render(<FocusedFieldInView />);
      expect(watching).toBe(false);
    });

    it.each([[true, {}], [false, { keyboard: false }], [false, { scrolledAway: "wheel" }]])("watching is %s for %o", (expected, how) => {
      growAround(how);
      expect(watching).toBe(expected);
    });

    // Safari, spec 88: the scroll event of the focus itself came after the growth.
    it("brings the control back when a scroll event comes with the growth", () => {
      growAround({ onGrowth: () => document.dispatchEvent(new Event("scroll")) });
      // Once for the event and once for the growth: here nothing really scrolls, so it is still away.
      expect(scrolled.mock.calls).toEqual(Array(2).fill([{ block: "nearest", behavior: "instant" }]));
    });

    // Safari, 1/1/2027: the page's own scroll took the link away after the growth was answered.
    it("brings the control back when a scroll just after the growth takes it away", () => {
      growAround({});
      document.dispatchEvent(new Event("scroll"));
      expect(scrolled).toHaveBeenCalledTimes(2);
    });

    // Safari, 2/1/2027: long after the focus, the scroll event came before the word of the growth.
    it("brings the control back when the scroll comes before the page's new height was told", () => {
      growAround({ onGrowth: () => {
        vi.spyOn(performance, "now").mockReturnValue(performance.now() + 501);
        vi.spyOn(document.body, "offsetHeight", "get").mockReturnValue(5000);
        document.dispatchEvent(new Event("scroll"));
        expect(watching).toBe(true);
      } });
      expect(scrolled).toHaveBeenCalledTimes(2);
    });

    // Safari, 2/1/2027: a busy phone drew nothing for over half a second, and then came the scroll.
    it("still brings the control back when the phone was too busy to draw, and lets go ten frames later", () => {
      const waiting = [];
      vi.stubGlobal("requestAnimationFrame", (run) => waiting.push(run));
      growAround({});
      vi.spyOn(performance, "now").mockReturnValue(performance.now() + 501);
      document.dispatchEvent(new Event("scroll"));
      expect(scrolled).toHaveBeenCalledTimes(2);
      while (waiting.length) waiting.shift()();
      document.dispatchEvent(new Event("scroll"));
      expect(scrolled).toHaveBeenCalledTimes(2);
      expect(watching).toBe(false);
    });

    it.each([["Enter", false], ["PageDown", false], ["Shift", true], ["Tab", true]])("after the key %s the control is still followed: %s", (key, followed) => {
      growAround({ now: 400 });
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      expect(watching).toBe(followed);
    });

    it("keeps a control the keyboard reached before the script ran", () => {
      render(<Button data-testid="target">a</Button>);
      const el = screen.getByTestId("target");
      const matches = el.matches.bind(el);
      el.matches = (selector) => selector === ":focus-visible" || matches(selector);
      act(() => el.focus());
      render(<FocusedFieldInView />);
      expect(watching).toBe(true);
    });

    it("stops watching when the focus leaves for nowhere", () => {
      growAround({ now: 400 });
      act(() => screen.getByTestId("target").blur());
      expect(watching).toBe(false);
    });

    it("stops watching when the control is taken off the page", () => {
      growAround({ now: 400 });
      const el = screen.getByTestId("target");
      vi.spyOn(document, "activeElement", "get").mockReturnValue(document.body);
      pageResized();
      expect(el).not.toHaveFocus();
      expect(watching).toBe(false);
      expect(scrolled).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it("brings the control back", () => {
      growAround({});
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest", behavior: "instant" });
    });

    it.each([
      ["a control still on screen", { now: 400 }],
      ["a control reached by mouse or finger", { keyboard: false }],
      ["a control the visitor scrolled away from by wheel", { scrolledAway: "wheel" }],
      ["a control the visitor scrolled away from by finger", { scrolledAway: "touchmove" }],
      ["a control a screen reader scrolled away from", { scrolledAway: "later" }],
      ["a control in a window", { markup: <div role="dialog"><Button data-testid="target">a</Button></div> }],
    ])("does not move the page for %s", (_name, how) => {
      growAround(how);
      expect(scrolled).not.toHaveBeenCalled();
    });
  });

  describe("in a row that scrolls sideways", () => {
    function focusInRow({ left, right, keyboard = true, overflowX = "auto", scrollWidth = 900 }) {
      render(
        <>
          <FocusedFieldInView />
          <div data-testid="row" style={{ overflowX }}><Button data-testid="target">a</Button></div>
        </>,
      );
      const row = screen.getByTestId("row");
      Object.defineProperties(row, { scrollWidth: { value: scrollWidth }, clientWidth: { value: 300 } });
      row.getBoundingClientRect = () => ({ left: 0, right: 300 });
      const el = screen.getByTestId("target");
      el.getBoundingClientRect = () => ({ left, right, top: 200, bottom: 244, height: 44 });
      const matches = el.matches.bind(el);
      el.matches = (selector) => (selector === ":focus-visible" ? keyboard : matches(selector));
      act(() => el.focus());
    }

    it.each([["the left", -111, 6], ["the right", 250, 350]])("shows the whole tab when %s edge cuts it", (_side, left, right) => {
      focusInRow({ left, right });
      expect(scrolled).toHaveBeenCalledExactlyOnceWith({ inline: "start", block: "nearest", behavior: "instant" });
    });

    it.each([
      ["a tab that is whole", { left: 100, right: 200 }],
      ["a press by mouse or finger", { left: -111, right: 6, keyboard: false }],
      ["a box that does not scroll", { left: -111, right: 6, overflowX: "hidden" }],
      ["a row with room for everything", { left: -111, right: 6, scrollWidth: 300 }],
    ])("does not move for %s", (_name, place) => {
      focusInRow(place);
      expect(scrolled).not.toHaveBeenCalled();
    });
  });
});
