/**
 * MEH-685 — Toaster default-icon-per-type mapping + bespoke override.
 *
 * The store is a module singleton; fake timers + a full drain in afterEach
 * keep toasts from leaking between cases (auto-dismiss flushes the queue).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import Toaster from "@/components/Toaster";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import { dismissToast, showToast } from "@/lib/toast";

const DRAIN_MS = 9000; // past the longest toast (8 s, one with a button)

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // Flush every pending auto-dismiss so the singleton store returns to empty.
  act(() => {
    vi.advanceTimersByTime(DRAIN_MS);
  });
  vi.useRealTimers();
});

describe("Toaster — icons (MEH-685)", () => {
  it("renders a default icon (svg) for a plain success toast", () => {
    render(<Toaster />);
    act(() => {
      showToast.success("נשמר");
    });
    expect(screen.getByText("נשמר")).toBeInTheDocument();
    // Phosphor renders an <svg>; the default success icon should be present.
    expect(document.querySelector("svg")).toBeTruthy();
  });

  it("renders a default icon for error + info toasts too", () => {
    render(<Toaster />);
    act(() => {
      showToast.error("שגיאה");
      showToast.info("מידע");
    });
    expect(screen.getByText("שגיאה")).toBeInTheDocument();
    expect(screen.getByText("מידע")).toBeInTheDocument();
    expect(document.querySelectorAll("svg").length).toBeGreaterThanOrEqual(2);
  });

  it("renders a bespoke icon override instead of the default", () => {
    render(<Toaster />);
    act(() => {
      showToast.success("עוקבת", { icon: <svg data-testid="bell-override" /> });
    });
    expect(screen.getByTestId("bell-override")).toBeInTheDocument();
  });
});

// A phone sheet covers the toast stack, so a failed send looked like nothing
// happened. The error is written in the sheet too (MEH-4467).
describe("Toaster — an error while a sheet is open", () => {
  const Screen = ({ sheet = true }) => (
    <>
      <Dialog mobileSheet={sheet} label="שליחה" onClose={() => {}}>
        <Pressable>שליחה</Pressable>
      </Dialog>
      <Toaster />
    </>
  );

  it("is written inside the sheet, and leaves with its toast", () => {
    render(<Screen />);
    act(() => showToast.error("לא נשלח", { id: "send" }));
    expect(screen.getByRole("dialog")).toContainElement(screen.getByTestId("sheet-error"));
    expect(screen.getByTestId("sheet-error")).toHaveTextContent("לא נשלח");
    act(() => dismissToast("send"));
    expect(screen.queryByTestId("sheet-error")).toBeNull();
  });

  // 844×390 is wider than `md`, and the toast is under the dialog there as well.
  it("keeps its place on a phone held sideways: only wide and tall does without it", () => {
    render(<Screen />);
    const place = screen.getByTestId("sheet-error-place");
    expect(place).not.toHaveClass("md:hidden");
    expect(place).toHaveAttribute("class", expect.stringMatching(/min-width:768px.*min-height:500px.*:hidden/));
  });

  it("shows the last of several errors, once", () => {
    render(<Screen />);
    act(() => {
      showToast.error("ראשונה", { id: "a" });
      showToast.error("שנייה", { id: "b" });
    });
    expect(screen.getAllByTestId("sheet-error")).toHaveLength(1);
    expect(screen.getByTestId("sheet-error")).toHaveTextContent("שנייה");
    act(() => {
      dismissToast("a");
      dismissToast("b");
    });
  });

  it("stays a toast only: a success, a centred dialog, no dialog", () => {
    const { rerender } = render(<Screen />);
    act(() => showToast.success("נשמר"));
    expect(screen.queryByTestId("sheet-error")).toBeNull();
    rerender(<Screen sheet={false} />);
    act(() => showToast.error("לא נשלח", { id: "send" }));
    expect(screen.queryByTestId("sheet-error")).toBeNull();
    act(() => dismissToast("send"));
  });
});
