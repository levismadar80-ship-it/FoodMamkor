// MEH-4300: closing a map while it zooms threw «_leaflet_pos» from a timer
// Leaflet leaves behind. Real Leaflet, no mock: the bug is in its teardown.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import L from "leaflet";

import "@/lib/leaflet-zoom-teardown";

/** A map in the middle of a zoom, as after a tap on «+». */
function zoomingMap() {
  const box = document.createElement("div");
  document.body.append(box);
  const map = L.map(box).setView([32.1, 34.8], 10);
  map._animateZoom(map.getCenter(), 11, true);
  return map;
}

describe("a map removed while it zooms", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("leaves no timer that touches the removed map", () => {
    const map = zoomingMap();
    map.remove();
    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });

  it("still finishes the zoom when the map stays", () => {
    const map = zoomingMap();
    const ended = vi.fn();
    map.on("zoomend", ended);
    vi.advanceTimersByTime(1000);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(map.getZoom()).toBe(11);
  });
});

describe("a map removed between the end of a flick and its glide", () => {
  function newMap() {
    const box = document.createElement("div");
    document.body.append(box);
    return L.map(box).setView([32.1, 34.8], 10);
  }
  const glide = { animate: true, noMoveStart: true };

  it("is not moved by the glide that Leaflet starts in the next frame", () => {
    const map = newMap();
    map.remove();
    expect(() => map.panBy([60, 0], glide)).not.toThrow();
  });

  it("the glide is a call to map.panBy, and a map that stays still glides", async () => {
    const map = newMap();
    const panned = vi.spyOn(map, "panBy");
    const now = Date.now();
    const from = L.point(0, 0);
    const to = L.point(60, 0);
    // What a finger leaves behind: two positions, 40 ms and 60 px apart.
    Object.assign(map.dragging, { _positions: [from, to], _times: [now - 40, now], _lastPos: to, _lastTime: now });
    map.dragging._onDragEnd({});
    await vi.waitFor(() => expect(panned).toHaveBeenCalledWith(expect.anything(), expect.objectContaining(glide)));
    map.remove();
  });
});

describe("every file that builds a map", () => {
  const root = resolve(import.meta.dirname, "..");
  const files = ["app", "components", "lib", "hooks"].flatMap(function walk(dir) {
    const full = join(root, dir);
    if (!statSync(full, { throwIfNoEntry: false })) return [];
    return readdirSync(full, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : /\.(jsx?|tsx?)$/.test(e.name) ? [join(dir, e.name)] : [],
    );
  });
  const builders = files.filter((f) => /<MapContainer\b|\bL\.map\(/.test(readFileSync(join(root, f), "utf8")));

  it("finds the three known maps", () => {
    expect(builders).toEqual(
      expect.arrayContaining(["components/HomepageMiniMap.jsx", "components/MapComponent.jsx", "components/MiniMap.jsx"]),
    );
  });

  it.each(builders)("%s imports the zoom teardown", (file) => {
    expect(readFileSync(join(root, file), "utf8")).toContain('"@/lib/leaflet-zoom-teardown"');
  });
});
