/** MEH-4821: a hidden map still receives its destination without invalid frames. */
import { expect, it, vi } from "vitest";
import L from "leaflet";
import { moveMapTo } from "@/lib/map-flight";

it("keeps the requested view on a real zero-size Leaflet map", () => {
  const container = document.createElement("div");
  const previous = L.Browser.any3d;
  const map = L.map(container, { zoomControl: false, attributionControl: false }).setView([32, 35], 8);
  try {
    L.Browser.any3d = true;
    expect(map.getSize()).toMatchObject({ x: 0, y: 0 });
    moveMapTo(map, [32.1, 35.1], 13);
    expect(map.getCenter()).toMatchObject({ lat: 32.1, lng: 35.1 });
    expect(map.getZoom()).toBe(13);
  } finally {
    map.remove();
    L.Browser.any3d = previous;
  }
});

it.each([true, false])("a visible map respects reduced motion (%s)", (reduce) => {
  vi.stubGlobal("matchMedia", () => ({ matches: reduce }));
  try {
    const map = { getSize: () => ({ x: 390, y: 844 }), flyTo: vi.fn() };
    moveMapTo(map, [32, 35], 8);
    expect(map.flyTo).toHaveBeenCalledWith([32, 35], 8, { animate: !reduce, duration: 1.2 });
  } finally {
    vi.unstubAllGlobals();
  }
});
