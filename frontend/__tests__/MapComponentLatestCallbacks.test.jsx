/**
 * MEH-4467: MapComponent keeps its callback props in refs (useLatestRef), so
 * the map is built once but a marker click always reaches the callback of the
 * latest render. Pins that a new onProducerClick from the parent is the one
 * called, and that the map is not rebuilt for it.
 * Leaflet is stubbed (repo convention, see MapFocusOnSelect.test.jsx).
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import MapComponent from "@/components/MapComponent";

vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (k) => k }));

const rec = vi.hoisted(() => ({ maps: 0, clicks: [], mapClicks: [] }));

vi.mock("leaflet", () => {
  const makeStub = () => {
    const base = {
      on: (evt, fn) => {
        if (evt === "click") rec.mapClicks.push(fn);
        return proxy;
      },
      whenReady: (fn) => {
        if (fn) fn();
        return proxy;
      },
      getBounds: () => ({ getNorth: () => 0, getSouth: () => 0, getEast: () => 0, getWest: () => 0 }),
      getContainer: () => document.createElement("div"),
    };
    const proxy = new Proxy(base, {
      get(target, prop) {
        if (prop in target) return target[prop];
        return () => proxy;
      },
    });
    return proxy;
  };
  const makeMarker = (latlng) => {
    const marker = {
      on: (evt, fn) => {
        if (evt === "click") rec.clicks.push(fn);
        return marker;
      },
      bindTooltip: () => marker,
      setIcon: () => marker,
      getLatLng: () => ({ lat: latlng[0], lng: latlng[1] }),
      getElement: () => null,
    };
    return marker;
  };
  return {
    default: {
      map: () => {
        rec.maps += 1;
        return makeStub();
      },
      tileLayer: () => makeStub(),
      markerClusterGroup: () => makeStub(),
      marker: (latlng) => makeMarker(latlng),
      circleMarker: () => makeStub(),
      divIcon: (o) => ({ __divIcon: o }),
    },
  };
});
vi.mock("leaflet-defaulticon-compatibility", () => ({}));
vi.mock("leaflet.markercluster", () => ({}));

const producer = {
  id: "p-1",
  name: "עסק",
  lat: 32.1,
  lng: 34.9,
  locations: [{ kind: "branch", is_primary: true, lat: 32.1, lng: 34.9, precision: "exact" }],
};

const PRODUCERS = [producer];

describe("MapComponent callback props (MEH-4467)", () => {
  it("handlers bound once at mount reach the latest callbacks; the map is built once", () => {
    rec.maps = 0;
    rec.clicks.length = 0;
    rec.mapClicks.length = 0;
    const mapRef = { current: null };
    const first = { click: vi.fn(), canvas: vi.fn(), move: vi.fn(), bounds: vi.fn() };
    const second = { click: vi.fn(), canvas: vi.fn(), move: vi.fn(), bounds: vi.fn() };
    const props = (cb) => ({
      producers: PRODUCERS,
      mapRef,
      onProducerClick: cb.click,
      onMapCanvasClick: cb.canvas,
      onMapMove: cb.move,
      onBoundsChange: cb.bounds,
    });
    const { rerender } = render(<MapComponent {...props(first)} />);
    expect(rec.maps).toBe(1);
    const markerClick = rec.clicks[0];
    const canvasClick = rec.mapClicks[0];
    expect(markerClick).toBeTypeOf("function");
    expect(canvasClick).toBeTypeOf("function");

    // New arrow functions from the parent on every render, as MapClient does.
    rerender(<MapComponent {...props(second)} />);
    expect(rec.maps).toBe(1); // a callback in the init effect's deps would rebuild here

    markerClick();
    canvasClick();
    expect(second.click).toHaveBeenCalledTimes(1);
    expect(second.click.mock.calls[0][0].id).toBe("p-1");
    expect(second.canvas).toHaveBeenCalledTimes(1);
    expect(first.click).not.toHaveBeenCalled();
    expect(first.canvas).not.toHaveBeenCalled();
  });
});
