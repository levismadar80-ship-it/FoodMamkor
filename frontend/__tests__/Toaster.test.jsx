/**
 * MEH-685 — Toaster default-icon-per-type mapping + bespoke override.
 *
 * The store is a module singleton; fake timers + a full drain in afterEach
 * keep toasts from leaking between cases (auto-dismiss flushes the queue).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import Toaster from "@/components/Toaster";
import { showToast } from "@/lib/toast";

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

describe("Toaster — a window opens while a message is up (MEH-4467)", () => {
  const openWindow = () => {
    const win = document.createElement("div");
    win.setAttribute("role", "dialog");
    win.setAttribute("aria-modal", "true");
    document.body.append(win);
    return win;
  };

  it("draws the stack anew at the top (moving it is a layout shift), and a held message still leaves", async () => {
    render(<Toaster />);
    act(() => showToast.error("השמירה נכשלה"));
    const below = screen.getByRole("status");
    fireEvent.pointerEnter(screen.getByText("השמירה נכשלה").closest("[class*=pointer-events-auto]"));
    let win;
    await act(async () => {
      win = openWindow();
      await Promise.resolve(); // the MutationObserver's turn
    });
    const above = screen.getByRole("status");
    expect(above).not.toBe(below);
    expect(above.className).toContain("z-toast-over-window");
    expect(above).toHaveTextContent("השמירה נכשלה");
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.queryByRole("status")).toBeNull();
    win.remove();
  });

  it("a window that closed moves nothing: a held message keeps its place and focus, then leaves; the next one is below", () => {
    const win = openWindow();
    render(<Toaster />);
    act(() => showToast.error("השמירה נכשלה", { action: { label: "נסו שוב", onClick: () => {} } }));
    const above = screen.getByRole("status");
    expect(above.className).toContain("z-toast-over-window");
    const retry = screen.getByTestId("toast-action");
    act(() => retry.focus());
    fireEvent.pointerEnter(retry.closest("[class*=pointer-events-auto]"));
    win.remove();
    act(() => showToast.success("הועתק"));
    expect(screen.getByRole("status")).toBe(above);
    expect(retry).toHaveFocus();
    // Held: it outlives its own time. Let go of: it gets that time, and leaves.
    act(() => vi.advanceTimersByTime(20000));
    expect(retry).toBeInTheDocument();
    act(() => retry.blur());
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => showToast.success("נשמר"));
    expect(screen.getByRole("status").className).not.toContain("z-toast-over-window");
  });

  it("a window that opens takes the focus, and the redrawn message does not take it back", async () => {
    render(<Toaster />);
    act(() => showToast.error("השמירה נכשלה", { action: { label: "נסו שוב", onClick: () => {} } }));
    act(() => screen.getByTestId("toast-action").focus());
    let win;
    await act(async () => {
      win = openWindow();
      win.tabIndex = -1;
      win.focus();
      await Promise.resolve();
    });
    expect(screen.getByRole("status").className).toContain("z-toast-over-window");
    expect(win).toHaveFocus();
    act(() => vi.advanceTimersByTime(8000));
    expect(screen.queryByRole("status")).toBeNull();
    win.remove();
  });
});
