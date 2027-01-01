import { describe, expect, it, vi } from "vitest";
import { discHtml, openOnKeys, pinIcon, placePin } from "@/lib/map-pin";

/** The pin as the browser reads it, not as text. */
function disc(options) {
  const box = document.createElement("div");
  box.innerHTML = discHtml({ size: 24, color: "#2e6853", glyph: "<svg></svg>", ...options });
  return box.firstElementChild;
}
const rgb = (hex) => { const el = document.createElement("i"); el.style.color = hex; return el.style.color; };

describe("map-pin", () => {
  it("a business is a filled disc with a white line", () => {
    const { style } = disc();
    expect([style.width, style.height, style.borderRadius]).toEqual(["24px", "24px", "50%"]);
    expect(style.backgroundColor).toBe(rgb("#2e6853"));
    expect(style.borderColor).toBe(rgb("#ffffff"));
    expect(disc().querySelector("svg")).not.toBeNull();
  });

  it("a pickup point is the same disc hollow, dashed when the address is approximate", () => {
    const { style } = disc({ hollow: true, lineWidth: 3, lineStyle: "dashed" });
    expect(style.backgroundColor).toBe(rgb("#ffffff"));
    expect(style.borderColor).toBe(rgb("#2e6853"));
    expect([style.borderWidth, style.borderStyle]).toEqual(["3px", "dashed"]);
  });

  it("the icon sits centered on its point, and a moved pin takes its tooltip along", () => {
    const still = pinIcon("<i></i>", { size: 24, className: "c" }).options;
    expect(still).toMatchObject({ className: "c", iconSize: [24, 24], iconAnchor: [12, 12] });
    const moved = pinIcon("<i></i>", { size: 24, className: "c", move: { dx: 5, dy: -3 } }).options;
    expect(moved).toMatchObject({ iconAnchor: [7, 15], tooltipAnchor: [5, -3] });
  });

  it("placePin puts it where it was told", () => {
    expect(placePin([32, 34], { title: "עסק" }).getLatLng()).toMatchObject({ lat: 32, lng: 34 });
  });

  describe("a pin opens from the keyboard", () => {
    const press = (pin, key) => {
      const originalEvent = { key, preventDefault: vi.fn() };
      pin.fire("keydown", { originalEvent });
      return originalEvent;
    };

    it("Enter and Space open it, and Space does not scroll the page", () => {
      const pin = placePin([32, 34], { title: "עסק" });
      const open = vi.fn();
      openOnKeys(pin, open);
      press(pin, "Enter");
      const space = press(pin, " ");
      expect(open).toHaveBeenCalledTimes(2);
      expect(space.preventDefault).toHaveBeenCalled();
    });

    it("any other key leaves it closed", () => {
      const pin = placePin([32, 34], { title: "עסק" });
      const open = vi.fn();
      openOnKeys(pin, open);
      expect(press(pin, "Tab").preventDefault).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
    });
  });
});
