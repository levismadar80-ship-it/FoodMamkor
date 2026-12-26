import { useRef } from "react";
import { NextIntlClientProvider } from "next-intl";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LocationModal from "@/components/LocationModal";
import FilterSheet from "@/components/FilterSheet";
import { flickDirection, releaseVelocity, shouldCloseSheet } from "@/lib/drag-release";
import useDragToClose from "@/lib/use-drag-to-close";

import he from "../messages/he.json";

// MEH-4467: a sheet's handle used to answer only a long drag, and the sheet
// stood still under the finger until it closed.
function Sheet({ onClose, open = true }) {
  const panelRef = useRef(null);
  const drag = useDragToClose({ panelRef, onClose });
  if (!open) return null;
  return (
    <div ref={panelRef} data-testid="panel">
      <div data-testid="handle" {...drag} />
    </div>
  );
}

/** Drag the handle through [y, ms] points; the last one is where it lets go. */
function drag(points, handleId = "handle") {
  const handle = screen.getByTestId(handleId);
  const at = (type, y, ms, list) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "timeStamp", { value: 1000 + ms });
    Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : list(y) });
    Object.defineProperty(event, "changedTouches", { value: list(y) });
    fireEvent(handle, event);
  };
  const list = (y) => [{ clientY: y }];
  const [first, ...rest] = points;
  at("touchstart", first[0], first[1], list);
  rest.forEach(([y, ms]) => at("touchmove", y, ms, list));
  return (ms) => at("touchend", points.at(-1)[0], ms, list);
}

const panel = () => screen.getByTestId("panel");

describe("useDragToClose", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("the sheet follows the finger down, and never above its place", () => {
    render(<Sheet onClose={vi.fn()} />);
    drag([[100, 0], [150, 200]]);
    expect(panel().style.transform).toBe("translateY(50px)");
    drag([[100, 0], [40, 200]]);
    expect(panel().style.transform).toBe("translateY(0px)");
  });

  it("a short quick flick closes", () => {
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    drag([[100, 0], [120, 20], [145, 40]])(45);
    act(() => vi.runAllTimers());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a close that only steps back brings the sheet up again (MEH-4467)", () => {
    const onClose = vi.fn(); // the panel stays, as the admin's confirm step does
    render(<Sheet onClose={onClose} />);
    drag([[100, 0], [300, 300]])(400);
    act(() => vi.runAllTimers());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(panel().style.transform).toBe("");
  });

  it("the same short distance, slowly, settles back with nothing left on the panel", () => {
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    drag([[100, 0], [120, 300], [145, 600]])(900);
    act(() => vi.runAllTimers());
    expect(onClose).not.toHaveBeenCalled();
    expect(panel().style.transform).toBe("");
  });

  it("a long slow drag closes, as before", () => {
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    drag([[100, 0], [150, 400], [190, 900]])(1200);
    act(() => vi.runAllTimers());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a sheet closed another way while it slides out is not closed twice", () => {
    const onClose = vi.fn();
    const { unmount } = render(<Sheet onClose={onClose} />);
    drag([[100, 0], [190, 900]])(1200);
    unmount();
    act(() => vi.runAllTimers());
    expect(onClose).not.toHaveBeenCalled();
  });

  // LocationModal stays mounted and renders nothing when it closes.
  it("the same when the window stays mounted and only its panel is gone", () => {
    const onClose = vi.fn();
    const { rerender } = render(<Sheet onClose={onClose} />);
    drag([[100, 0], [190, 900]])(1200);
    rerender(<Sheet onClose={onClose} open={false} />);
    act(() => vi.runAllTimers());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a second finger, or a cancelled touch, lets go and settles back", () => {
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    const handle = screen.getByTestId("handle");
    const release = drag([[100, 0], [190, 900]]);
    fireEvent.touchStart(handle, { touches: [{ clientY: 190 }, { clientY: 195 }] });
    expect(panel().style.transform).toBe("");
    release(1200);
    drag([[100, 0], [190, 900]]);
    fireEvent.touchCancel(handle);
    expect(panel().style.transform).toBe("");
    act(() => vi.runAllTimers());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("with reduced motion it closes at once, without sliding", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const onClose = vi.fn();
    render(<Sheet onClose={onClose} />);
    drag([[100, 0], [190, 900]])(1200);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the sheets that have a handle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

  it.each([
    ["location-modal-handle", (onClose) => <LocationModal open onClose={onClose} onSelectCity={() => {}} />],
    ["filter-sheet-handle", (onClose) => (
      <FilterSheet open onClose={onClose} chips={[]} chipState={{}} onToggleChip={() => {}} onClearAll={() => {}} />
    )],
  ])("%s: the window follows the finger and a flick closes it", (handleId, ui) => {
    const onClose = vi.fn();
    show(ui(onClose));
    const release = drag([[100, 0], [120, 20], [145, 40]], handleId);
    expect(screen.getByRole("dialog").style.transform).toBe("translateY(45px)");
    release(45);
    act(() => vi.advanceTimersByTime(500));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("what a release means", () => {
  it("a pause before letting go is not a flick", () => {
    const samples = [{ y: 0, t: 0 }, { y: 60, t: 40 }];
    expect(releaseVelocity(samples, 45)).toBeGreaterThan(1);
    expect(releaseVelocity(samples, 400)).toBe(0);
  });

  it("dragged far down and flicked back up stays open", () => {
    expect(shouldCloseSheet(120, -1)).toBe(false);
    expect(shouldCloseSheet(120, 0)).toBe(true);
  });

  it("a shaky tap is not a flick in either direction", () => {
    expect([flickDirection(10, 2), flickDirection(-10, -2)]).toEqual([0, 0]);
    expect([flickDirection(40, 1), flickDirection(-40, -1)]).toEqual([1, -1]);
  });
});
