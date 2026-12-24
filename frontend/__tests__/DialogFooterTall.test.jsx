// MEH-4467: with enlarged text the stuck send row covered most of the order
// sheet and cut its heading. A row over 40% of the panel stops sticking.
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
    <DialogFooter testId="row">
      <button type="button">ok</button>
    </DialogFooter>,
  );
  act(() => fire());
  return screen.getByTestId("row").className.split(" ");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("DialogFooter", () => {
  it("sticks when it takes a small part of the panel", () => {
    const classes = draw(150, 760);
    expect(classes).toContain("sticky");
    expect(classes).not.toContain("static");
  });

  it("is an ordinary last row when it would cover the panel", () => {
    const classes = draw(550, 790);
    expect(classes).toContain("static");
    expect(classes).not.toContain("sticky");
  });
});
