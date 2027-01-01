// MEH-4467: with enlarged text the stuck send row covered most of the order
// sheet and cut its heading. A row over half the panel stops sticking.
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import DialogFooter from "@/components/ui/DialogFooter";

/** jsdom has no layout: the heights are given, then the observer is fired. */
function draw(rowHeight, panelHeight) {
  let fire = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback) {
        fire = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(rowHeight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(panelHeight);
  render(
    <div data-testid="panel" style={{ overflowY: "auto" }}>
      <style>{".sticky { position: sticky }"}</style>
      <DialogFooter testId="row">
        <span>ok</span>
      </DialogFooter>
    </div>,
  );
  act(() => fire());
  return screen.getByTestId("row").className.split(" ");
}

const panelRoom = () => screen.getByTestId("panel").style.scrollPaddingBottom;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("DialogFooter", () => {
  it("sticks when it takes a small part of the panel", () => {
    const classes = draw(150, 760);
    expect(classes).toContain("sticky");
    expect(classes).not.toContain("static");
    expect(panelRoom(), "a field that takes focus stops above the row").toBe("150px");
  });

  it("is an ordinary last row when it would cover the panel", () => {
    const classes = draw(550, 790);
    expect(classes).toContain("static");
    expect(classes).not.toContain("sticky");
    expect(panelRoom()).toBe("");
  });
});
