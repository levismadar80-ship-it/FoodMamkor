// MEH-4467: the small helpers that replaced copies. What each copy did, once.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";

import Button from "@/components/ui/Button";
import { dayRangeRules } from "@/lib/day-ranges";
import { fieldSetter } from "@/lib/field-setter";
import { readGateCache, writeGateCache } from "@/lib/nav-gate-cache";
import { keepTabInside } from "@/lib/tab-stops";
import { toggleInSet } from "@/lib/toggle-in-set";
import { useDismiss } from "@/lib/use-dismiss";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

function Menu({ active = true, onDismiss, options }) {
  const button = useRef(null);
  const panel = useRef(null);
  useDismiss(active, [button, panel], onDismiss, options);
  return (
    <>
      <span ref={button}><Button>opener</Button></span>
      <div ref={panel}><i data-testid="in">x</i></div>
      <Button>elsewhere</Button>
    </>
  );
}

describe("useDismiss", () => {
  it("closes on a press outside and on Escape, and says which", () => {
    const onDismiss = vi.fn();
    render(<Menu onDismiss={onDismiss} />);
    fireEvent.mouseDown(screen.getByTestId("in"));
    fireEvent.mouseDown(screen.getByText("opener"));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByText("elsewhere"));
    expect(onDismiss).toHaveBeenLastCalledWith("outside");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onDismiss).toHaveBeenLastCalledWith("escape");
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("hears nothing while closed, or after it unmounts", () => {
    const onDismiss = vi.fn();
    const { rerender, unmount } = render(<Menu active={false} onDismiss={onDismiss} />);
    fireEvent.mouseDown(document.body);
    rerender(<Menu onDismiss={onDismiss} />);
    unmount();
    fireEvent.mouseDown(document.body);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("escape: false leaves Escape to the field; focusLeaves closes on keyboard focus elsewhere", () => {
    const onDismiss = vi.fn();
    render(<Menu onDismiss={onDismiss} options={{ escape: false, focusLeaves: true }} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    screen.getByText("opener").focus();
    expect(onDismiss).not.toHaveBeenCalled();
    screen.getByText("elsewhere").focus();
    expect(onDismiss).toHaveBeenCalledWith("outside");
  });
});

describe("keepTabInside", () => {
  const press = (shiftKey = false) => {
    const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
    keepTabInside(e, screen.queryByRole("dialog"));
    return e.defaultPrevented;
  };
  const draw = (inside) =>
    render(<><Button>behind</Button><div role="dialog" aria-label="d" tabIndex={-1}>{inside}</div></>);

  it("wraps at both ends, and leaves the middle to the browser", () => {
    draw(<><Button>one</Button><Button>two</Button><Button>three</Button></>);
    screen.getByText("three").focus();
    expect(press()).toBe(true);
    expect(screen.getByText("one")).toHaveFocus();
    expect(press(true)).toBe(true);
    expect(screen.getByText("three")).toHaveFocus();
    screen.getByText("two").focus();
    expect(press()).toBe(false);
  });

  it("pulls back focus that left, and Shift+Tab on the window itself stays inside", () => {
    draw(<><Button>one</Button><Button>two</Button></>);
    screen.getByText("behind").focus();
    press();
    expect(screen.getByText("one")).toHaveFocus();
    screen.getByRole("dialog").focus();
    expect(press(true)).toBe(true);
    expect(screen.getByText("two")).toHaveFocus();
  });

  it("with nothing to stop on it stays; with no window on screen it lets Tab go", () => {
    const { unmount } = draw(null);
    expect(press()).toBe(true);
    unmount();
    expect(press()).toBe(false);
  });
});

describe("dayRangeRules", () => {
  const rules = dayRangeRules({ max: 2, clock: /^\d{2}:\d{2}$/, firstRange: () => ({ from: "09:00", to: "17:00" }) });
  const day = (...ranges) => ({ open: true, ranges: ranges.map(([from, to]) => ({ from, to })) });

  it("adds after the last range, and not past midnight or the cap", () => {
    expect(rules.nextRange(undefined)).toEqual({ from: "09:00", to: "17:00" });
    expect(rules.nextRange({ from: "09:00", to: "13:00" })).toEqual({ from: "13:00", to: "15:00" });
    expect(rules.nextRange({ from: "09:00", to: "23:00" })).toEqual({ from: "23:00", to: "23:59" });
    expect(rules.canAddRange(day(["18:00", "24:00"]))).toBe(false);
    expect(rules.canAddRange(day(["09:00", "13:00"]))).toBe(true);
    expect(rules.canAddRange(day(["09:00", "13:00"], ["16:00", "19:00"]))).toBe(false);
    expect(rules.canAddRange({ open: false })).toBe(false);
  });

  it("names what is wrong with a day, and accepts a close at midnight", () => {
    const issues = rules.dayIssues([
      day(["09:00", "13:00"], ["13:00", "24:00"]),
      day(["13:00", "09:00"]),
      day(["09:00", "13:00"], ["12:00", "15:00"]),
      { open: false, ranges: [] },
      { open: true, ranges: [] },
      { open: true, ranges: [{ from: null, to: "10:00" }] },
    ]);
    expect(issues).toEqual([
      { index: 1, reason: "invalid_range" },
      { index: 2, reason: "invalid_overlap" },
      { index: 4, reason: "invalid_range" },
      { index: 5, reason: "invalid_range" },
    ]);
  });
});

describe("fieldSetter · toggleInSet · nav gate cache", () => {
  it("writes the field, a tick as true/false, and clears only that field's error", () => {
    let form = { name: "", ok: false };
    let errors = { name: "חסר", city: "חסר" };
    const set = fieldSetter((f) => { form = f(form); }, (f) => { errors = f(errors); });
    set("name")({ target: { type: "text", value: "דנה" } });
    set("ok")({ target: { type: "checkbox", value: "on", checked: true } });
    expect(form).toEqual({ name: "דנה", ok: true });
    expect(errors).toEqual({ name: undefined, city: "חסר" });
  });

  it("switches one item in a new Set", () => {
    const before = new Set(["a"]);
    expect([...toggleInSet(before, "b")]).toEqual(["a", "b"]);
    expect([...toggleInSet(before, "a")]).toEqual([]);
    expect([...before]).toEqual(["a"]);
  });

  it("forgets a record after its time, and reads a broken one as none", () => {
    writeGateCache("k", { any: true });
    expect(readGateCache("k", 1000)?.any).toBe(true);
    expect(readGateCache("k", -1)).toBeNull();
    for (const raw of ["{", "null", '{"any":true}']) {
      sessionStorage.setItem("k", raw);
      expect(readGateCache("k", 1000)).toBeNull();
    }
    expect(readGateCache("missing", 1000)).toBeNull();
  });
});
