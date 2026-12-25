/**
 * MEH-4467 — a phone sheet closes on a long pull of its handle; a dialog that
 * cannot be dismissed has no handle.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Dialog from "@/components/ui/Dialog";

const ui = (props) => (
  <Dialog open label="sheet" mobileSheet {...props}>
    <p>body</p>
  </Dialog>
);

const pull = (handle, dy) => {
  fireEvent.touchStart(handle, { touches: [{ clientY: 100 }] });
  fireEvent.touchMove(handle, { touches: [{ clientY: 100 + dy }] });
  fireEvent.touchEnd(handle, { changedTouches: [{ clientY: 100 + dy }] });
};

describe("<Dialog mobileSheet> handle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("closes on a long pull down", () => {
    const onClose = vi.fn();
    render(ui({ onClose }));
    pull(screen.getByTestId("dialog-sheet-handle"), 400);
    vi.runAllTimers();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is not there when the dialog cannot be dismissed", () => {
    render(ui({ onClose: vi.fn(), dismissible: false }));
    expect(screen.queryByTestId("dialog-sheet-handle")).toBeNull();
  });
});
