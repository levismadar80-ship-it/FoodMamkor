// MEH-4464: a selected tab outside the sideways-scrolling row is brought into
// it, along the row only. jsdom has no layout, so the rects are stubbed.
import { render } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import PillTabs from "@/components/ui/PillTabs";

const TABS = ["a", "b", "c"].map((v) => ({ value: v, label: v }));
const rect = (left, right) => ({ left, right, top: 0, bottom: 40, width: right - left, height: 40, x: left, y: 0, toJSON() {} });

function mount(selectedBox) {
  const scrollBy = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
    if (this.getAttribute("role") === "tablist") return rect(0, 390);
    if (this.getAttribute("aria-selected") === "true") return selectedBox;
    return rect(0, 0);
  });
  HTMLElement.prototype.scrollBy = scrollBy;
  render(<PillTabs label="x" tabs={TABS} value="c" onChange={() => {}} />);
  return scrollBy;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete HTMLElement.prototype.scrollBy;
});

describe("PillTabs keeps the selected tab in view", () => {
  it("a tab cut off on the left scrolls the row left by the hidden part", () => {
    expect(mount(rect(-67, 20))).toHaveBeenCalledWith({ left: -75 });
  });
  it("a tab cut off on the right scrolls the row right by the hidden part", () => {
    expect(mount(rect(350, 430))).toHaveBeenCalledWith({ left: 48 });
  });
  it("a tab already in the row does not scroll anything", () => {
    expect(mount(rect(100, 180))).not.toHaveBeenCalled();
  });
});
