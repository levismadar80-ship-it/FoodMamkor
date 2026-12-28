// MEH-4167: the «Back to first frame» field metric. A Back (popstate) is
// timed from the event to the first animation frame after it, which is the
// time the page was frozen on Sapir's iPhone (366–504 ms on /producers,
// measured in the iOS simulator 10/12).
import { describe, it, expect, vi } from "vitest";
import { installBackFirstFrame, MAX_REPORTS } from "@/lib/back-first-frame";

function fakeWindow() {
  const listeners = {};
  const frames = [];
  return {
    win: {
      addEventListener: (t, fn) => { listeners[t] = fn; },
      removeEventListener: (t) => { delete listeners[t]; },
      requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
      document: { visibilityState: "visible" },
    },
    pop: (timeStamp) => listeners.popstate?.({ timeStamp }),
    frame: (ts) => frames.shift()?.(ts),
    has: (t) => Boolean(listeners[t]),
  };
}

describe("back first frame", () => {
  it("reports the time from a Back to the first frame after it", () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    w.pop(1000);
    w.frame(1420.4);
    expect(report).toHaveBeenCalledWith({ ms: 420 });
  });

  it("sends nothing for a Back while the tab is hidden (the frame waits for the tab)", () => {
    const w = fakeWindow();
    w.win.document.visibilityState = "hidden";
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    w.pop(1000);
    w.frame(9000);
    expect(report).not.toHaveBeenCalled();
  });

  it("sends nothing when the tab hides between the Back and the frame", () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    w.pop(1000);
    w.win.document.visibilityState = "hidden";
    w.frame(4000);
    expect(report).not.toHaveBeenCalled();
  });

  it("drops a reading on another clock (negative or over 10 s)", () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    w.pop(5000);
    w.frame(10);
    w.pop(1000);
    w.frame(20000);
    expect(report).not.toHaveBeenCalled();
  });

  it(`stops after ${MAX_REPORTS} reports in one page load`, () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    for (let i = 0; i < MAX_REPORTS + 5; i++) {
      w.pop(i * 1000);
      w.frame(i * 1000 + 16);
    }
    expect(report).toHaveBeenCalledTimes(MAX_REPORTS);
  });

  it("keeps a reading of exactly 10 s and drops 10.001 s", () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    w.pop(0);
    w.frame(10000);
    w.pop(20000);
    w.frame(30001);
    expect(report.mock.calls).toEqual([[{ ms: 10000 }]]);
  });

  it("caps at the frame too when many Backs queue before one frame", () => {
    const w = fakeWindow();
    const report = vi.fn();
    installBackFirstFrame(w.win, report);
    for (let i = 0; i < MAX_REPORTS + 5; i++) w.pop(i);
    for (let i = 0; i < MAX_REPORTS + 5; i++) w.frame(100);
    expect(report).toHaveBeenCalledTimes(MAX_REPORTS);
  });

  it("removes its listener on uninstall", () => {
    const w = fakeWindow();
    const off = installBackFirstFrame(w.win, vi.fn());
    expect(w.has("popstate")).toBe(true);
    off();
    expect(w.has("popstate")).toBe(false);
  });
});
