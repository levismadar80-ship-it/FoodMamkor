import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { NO_CLICK_MS, afterPress, pressInProgress } from "@/lib/press-in-progress";

describe("press-in-progress (MEH-4467)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    fireEvent.click(document.body);
    vi.useRealTimers();
  });

  it("with no press it runs at once", () => {
    const run = vi.fn();
    afterPress(run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("waits for the click however long the button is held, and runs after the button's own handler", () => {
    const order = [];
    const button = document.body.appendChild(document.createElement("button"));
    button.onclick = () => order.push("button");
    fireEvent.pointerDown(button);
    afterPress(() => order.push("run"));
    vi.advanceTimersByTime(NO_CLICK_MS * 3);
    expect(order).toEqual([]);
    fireEvent.pointerUp(button); // on touch the blur and the click come after it
    expect(pressInProgress()).toBe(true);
    fireEvent.click(button);
    vi.advanceTimersByTime(NO_CLICK_MS * 2);
    expect(order).toEqual(["button", "run"]);
    button.remove();
  });

  it("a press that never clicks still ends, once; a cancelled wait never runs", () => {
    const run = vi.fn();
    const cancelled = vi.fn();
    fireEvent.pointerDown(document.body);
    afterPress(run);
    afterPress(cancelled)();
    fireEvent.pointerUp(document.body);
    vi.advanceTimersByTime(NO_CLICK_MS);
    fireEvent.click(document.body);
    vi.runAllTimers();
    expect(run).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
