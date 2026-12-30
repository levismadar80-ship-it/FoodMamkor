// MEH-4467: on a real Galaxy S25 the keyboard covered the order's send button,
// and the assistant's X stood above the screen. A window now stands in what the
// keyboard leaves in sight. jsdom has no keyboard, so its viewport is given.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Dialog from "@/components/ui/Dialog";
import { useKeyboardRoom } from "@/lib/use-visual-viewport-box";

/** @type {EventTarget & Record<string, number>} */
let viewport;
const set = (next) => act(() => { Object.assign(viewport, next); viewport.dispatchEvent(new Event("resize")); });
const Panel = () => <div data-testid="panel" style={useKeyboardRoom(true)?.panel} />;

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), { height: 645, width: 360, offsetTop: 0, offsetLeft: 0, scale: 1 });
  vi.stubGlobal("visualViewport", viewport);
  vi.stubGlobal("innerHeight", 645);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a window while the phone's keyboard is open", () => {
  it("fills what is left in sight, and goes back when the keyboard closes", () => {
    render(<Dialog open onClose={() => {}} label="x" mobileSheet><input /></Dialog>);
    const backdrop = screen.getByRole("dialog").parentElement;
    const { style } = backdrop;
    expect(style.paddingBottom).toBe("");
    set({ height: 352, offsetTop: 100 });
    expect([style.paddingTop, style.paddingBottom]).toEqual(["100px", "193px"]);
    set({ height: 645, offsetTop: 0 });
    expect([style.paddingTop, style.paddingBottom]).toEqual(["", ""]);
  });

  it("brings the field being typed in back into sight, and leaves the others", () => {
    render(<Dialog open onClose={() => {}} label="x"><input data-testid="a" /><input data-testid="b" /></Dialog>);
    const [a, b] = ["a", "b"].map((id) => Object.assign(screen.getByTestId(id), { scrollIntoView: vi.fn() }));
    b.focus();
    set({ height: 352 });
    expect(b.scrollIntoView).toHaveBeenCalledTimes(1);
    set({ offsetTop: 40 }); // the page only moved
    expect(b.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(a.scrollIntoView).not.toHaveBeenCalled();
  });

  it("puts a panel of the bottom edge on top of the keyboard", () => {
    render(<Panel />);
    set({ height: 352, offsetTop: 0 });
    const { bottom, maxHeight } = screen.getByTestId("panel").style;
    expect(maxHeight).toBe("352px");
    expect(bottom).toBe("calc(100% - 352px)");
  });

  it.each([
    ["a toolbar that folds", { height: 589 }],
    ["a page zoomed by two fingers", { height: 322, width: 180, scale: 2, offsetTop: 80 }],
  ])("does nothing for %s", (_name, next) => {
    render(<Panel />);
    set(next);
    expect(screen.getByTestId("panel").style.bottom).toBe("");
  });
});
