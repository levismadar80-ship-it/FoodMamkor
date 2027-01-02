import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

// MEH-4452: MiniMapLazy's placeholder must take the very box MiniMap takes, or
// the map's late arrival pushes the page below it (the fine print and footer
// of a business page moved 368px, run 48082549889). These tests render the
// placeholder and the real MiniMap for the same props and compare what decides
// the height: whether anything renders, the frame's height, and the
// navigation row.

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key) => `t:${key}`,
}));

// The chunk "never arrives": next/dynamic renders its `loading` component, as
// it does in the server HTML and until the chunk is in. This mock stands in for
// next/dynamic itself, so the real Suspense-fallback path and the hop from
// MiniMapLazy's props provider to `loading` are held by the e2e spec
// flows/68-minimap-reserves-its-box (placeholder present, map absent, before
// the held chunk arrives), not here.
vi.mock("next/dynamic", () => ({
  default: (_load, opts) => opts.loading,
}));

// Just enough Leaflet for MiniMap's inline map to render in jsdom.
vi.mock("react-leaflet", () => {
  const map = {
    getZoom: () => 14, project: () => ({ x: 0, y: 0 }), setView() {}, fitBounds() {}, invalidateSize() {}, on() {}, off() {},
    getContainer: () => document.createElement("div"),
    dragging: { enable() {}, disable() {} }, touchZoom: { enable() {}, disable() {} },
    doubleClickZoom: { enable() {}, disable() {} }, scrollWheelZoom: { enable() {}, disable() {} },
    boxZoom: { enable() {}, disable() {} }, keyboard: { enable() {}, disable() {} },
    tap: null,
  };
  return {
    MapContainer: ({ children }) => <div data-testid="leaflet-stub">{children}</div>,
    TileLayer: () => null,
    Marker: () => null,
    Tooltip: () => null,
    useMap: () => map,
  };
});
vi.mock("leaflet", () => ({
  default: { Icon: { Default: { prototype: {}, mergeOptions: () => {} } }, divIcon: (o) => ({ options: o }) },
}));
vi.mock("leaflet/dist/leaflet.css", () => ({}));

import MiniMapLazy from "@/components/MiniMapLazy";
import MiniMap from "@/components/MiniMap";
import { MINI_MAP_HEIGHT } from "@/lib/mini-map-points";

/** What decides the box's height, read the same way from either render. */
function shellOf(container) {
  const root = container.firstElementChild;
  if (!root) return null;
  const frame = root.firstElementChild;
  // In the map's own box, or beside it in MiniMapLazy: the height is the same.
  const nav = container.querySelector('[data-testid="map-nav"]');
  return {
    frameHeight: frame?.style.height,
    frameClass: frame?.className,
    // useId() differs between two renders; the markup must not.
    nav: nav ? nav.outerHTML.replace(/_r_[0-9a-z]+_/g, "ID") : null,
  };
}

const BRANCH = { lat: 32.57, lng: 34.95 };
const CASES = [
  ["a branch with its own point", { lat: BRANCH.lat, lng: BRANCH.lng, name: "משק" }],
  ["a point and its pickup rows", {
    lat: BRANCH.lat, lng: BRANCH.lng, name: "משק",
    locations: [{ ...BRANCH, is_primary: true }, { lat: 32.1, lng: 34.8, kind: "pickup" }],
  }],
  ["only a primary row (no lat/lng prop)", { name: "משק", locations: [{ ...BRANCH, is_primary: true }] }],
  ["an approximate home point (no navigation row)", {
    lat: BRANCH.lat, lng: BRANCH.lng, name: "משק",
    locations: [{ ...BRANCH, is_primary: true, precision: "approximate" }],
  }],
  ["navigation switched off", { lat: BRANCH.lat, lng: BRANCH.lng, name: "משק", showNavigation: false }],
  ["a compact map in a form (MEH-2944)", { lat: BRANCH.lat, lng: BRANCH.lng, name: "משק", showNavigation: false, compact: true }],
  ["no usable point at all", { name: "משק", locations: [{ lat: 32.1, lng: 34.8, kind: "pickup" }] }],
];

describe("MiniMapLazy placeholder takes MiniMap's box (MEH-4452)", () => {
  it.each(CASES)("%s: same frame, same row, same nothing", (_label, props) => {
    const placeholder = shellOf(render(<MiniMapLazy {...props} />).container);
    const real = shellOf(render(<MiniMap {...props} />).container);
    expect(placeholder).toEqual(real);
  });

  it("a compact map is shorter on a phone and the usual height from sm up (MEH-2944)", () => {
    const { container } = render(<MiniMapLazy lat={BRANCH.lat} lng={BRANCH.lng} name="משק" compact />);
    const { frameClass } = shellOf(container);
    expect(frameClass).toContain("h-52");
    expect(frameClass).toContain(`sm:h-[${MINI_MAP_HEIGHT}px]`);
  });

  it("a renderable map reserves the frame in the placeholder (not an empty box)", () => {
    render(<MiniMapLazy lat={BRANCH.lat} lng={BRANCH.lng} name="משק" />);
    const frame = screen.getByTestId("minimap-placeholder").firstElementChild;
    expect(frame.style.height).toBe(`${MINI_MAP_HEIGHT}px`);
    // «ניווט» sits beside the placeholder, so the swap does not close its window.
    expect(screen.getAllByTestId("map-nav")).toHaveLength(1);
    expect(within(screen.getByTestId("minimap-placeholder")).queryByTestId("map-nav")).toBeNull();
  });
});
