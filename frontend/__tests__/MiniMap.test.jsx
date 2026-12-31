import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

// MEH-1233 B5: the mini-map navigation offers Waze next to Google on ALL
// viewports (previously Waze was mobile-only, so the desktop audit saw only
// Google). Leaflet + react-leaflet are stubbed — jsdom has no real map.

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key) => {
    const map = {
      default_label: "מיקום",
      // MEH-1305 B: short visible labels; full purpose in the accessible name.
      open_in_waze: "Waze",
      open_in_google: "מפות Google",
      open_in_waze_aria: "פתיחה ב-Waze",
      open_in_google_aria: "פתיחה במפות Google",
      // MEH-1659: expand / close affordances.
      expand_aria: "הגדלת המפה למסך מלא",
      close_aria: "סגירת המפה במסך מלא",
      expanded_aria: "מפה במסך מלא",
    };
    return map[key] ?? key;
  },
}));

// MEH-1659: every <MapContainer> that mounts registers a stub here, in mount
// order, and each stub RECORDS what the component did to it — which gesture
// handlers were enabled or disabled, and which Leaflet events were bound. That
// is what lets a test assert the inline map is frozen and the overlay map is
// live in the same run, instead of asserting one and assuming the other.
// `data-stub-index` on the rendered div ties a DOM node back to its stub, so a
// test can say "the map INSIDE the dialog" rather than "the second one".
const leafletStubs = vi.hoisted(() => ({ maps: [] }));

// MEH-1611: Marker renders its pin + tooltip, so the stub surfaces the props
// the location pins are asserted on (it used to render null).
vi.mock("react-leaflet", async () => {
  const { createContext, useContext, useState } = await vi.importActual("react");
  const MapStubContext = createContext(null);

  // enabled starts `null` — "the component never touched this handler" is a
  // distinct outcome from "it disabled it", and the tests rely on the
  // difference (a no-op InteractionMode must not read as a frozen map).
  const makeHandler = () => {
    const handler = {
      enabled: null,
      enable() {
        handler.enabled = true;
      },
      disable() {
        handler.enabled = false;
      },
    };
    return handler;
  };

  const makeMapStub = () => ({
    // MEH-4194: the options of every programmatic frame, so a test can read
    // whether it asked Leaflet for an animation.
    // Not Leaflet's projection (lib/mini-map-spread.js is tested on that one),
    // only one where a deeper zoom draws the same two points further apart.
    zoom: 14,
    getZoom() {
      return this.zoom;
    },
    project: ([lat, lng], zoom) => ({ x: lng * 100 * 2 ** (zoom - 4), y: -lat * 100 * 2 ** (zoom - 4) }),
    frameOpts: [],
    setView(center, zoom, opts) {
      this.frameOpts.push(opts);
    },
    fitBoundsCalls: 0,
    fitBounds(bounds, opts) {
      this.fitBoundsCalls += 1;
      this.frameOpts.push(opts);
    },
    // MEH-3509: counted, so a test can prove the overlay map is re-measured
    // when the visible box it sits in changes.
    invalidateSizeCalls: 0,
    invalidateSize() {
      this.invalidateSizeCalls += 1;
    },
    panInside: vi.fn(), // MEH-2944
    dragging: makeHandler(),
    touchZoom: makeHandler(),
    doubleClickZoom: makeHandler(),
    scrollWheelZoom: makeHandler(),
    boxZoom: makeHandler(),
    keyboard: makeHandler(),
    // Leaflet 1.9.4 ships NO `tap` handler (leaflet-src.js has only TapHold),
    // so the stub omits it too — the component must tolerate its absence.
    listeners: {},
    on(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
    off(type, fn) {
      this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
    },
  });

  const MapContainer = ({ children, zoomControl, attributionControl, zoom }) => {
    const [stub] = useState(() => {
      const created = makeMapStub();
      leafletStubs.maps.push(created);
      return created;
    });
    const index = leafletStubs.maps.indexOf(stub);
    return (
      <div
        data-testid="map"
        data-stub-index={index}
        // `undefined` here is the assertion target: a present-and-false value
        // on either prop is what MEH-1633 (attribution) and MEH-1659 (zoom)
        // both turned out to be.
        data-zoom-control={String(zoomControl)}
        data-attribution-control={String(attributionControl)}
        // MEH-1808: the camera the container is built with. Exposed so the
        // default-preserving assertions below read the real value instead of
        // trusting that nothing moved.
        data-zoom={String(zoom)}
      >
        <MapStubContext.Provider value={stub}>{children}</MapStubContext.Provider>
      </div>
    );
  };

  return {
    MapContainer,
    TileLayer: ({ attribution }) => <div data-testid="tile-layer" data-attribution={attribution} />,
    // MEH-2182: `draggable` and a `dragend` binding are surfaced the same way
    // `direction` was for the tooltip below — `String(draggable)` keeps the
    // undefined (nobody opted in) case assertable instead of dropping the
    // attribute, which is the state four of the five consumers are in.
    Marker: ({ children, title, icon, eventHandlers, draggable, keyboard }) => (
      <div
        data-testid="marker"
        data-title={title}
        data-icon-class={icon?.options?.className ?? ""}
        data-icon-anchor={String(icon?.options?.iconAnchor)}
        data-tooltip-anchor={String(icon?.options?.tooltipAnchor)}
        data-icon-size={icon?.options?.iconSize?.join("x") ?? ""}
        data-has-click={String(Boolean(eventHandlers?.click))}
        data-draggable={String(draggable)}
        data-keyboard={String(keyboard)}
        data-has-dragend={String(Boolean(eventHandlers?.dragend))}
        onClick={eventHandlers?.click}
      >
        {children}
        {eventHandlers?.dragend ? (
          <button
            type="button"
            data-testid="marker-dragend"
            aria-label="marker-dragend"
            onClick={(e) => {
              e.stopPropagation();
              eventHandlers.dragend({
                target: { getLatLng: () => ({ lat: 31.7683, lng: 35.2137 }) },
              });
            }}
          />
        ) : null}
      </div>
    ),
    // MEH-1682: the stub used to swallow `direction` and `offset`, so the
    // tooltip's placement was invisible to every test here — which is exactly
    // how a bare, `direction:'auto'` tooltip shipped. `String(direction)` keeps
    // "undefined" (the buggy default-inheriting form) assertable rather than
    // dropping the attribute.
    Tooltip: ({ children, direction, offset }) => (
      <div
        data-testid="tooltip"
        data-direction={String(direction)}
        data-offset-y={String(offset?.[1])}
      >
        {children}
      </div>
    ),
    useMap: () => useContext(MapStubContext),
  };
});

vi.mock("leaflet/dist/leaflet.css", () => ({}));
vi.mock("leaflet", () => ({
  default: {
    Icon: { Default: { prototype: {}, mergeOptions: () => {} } },
    // MEH-1611: real L.divIcon exposes the options it was built with; the
    // location pins are identified through `icon.options.className`.
    divIcon: (o) => ({ options: o }),
    icon: (o) => ({ options: o }), // MEH-2944: the pin an owner drags
  },
}));

// MEH-1611: MiniMap now pulls the category glyph through category-registry,
// which imports several Phosphor icons by name (and re-exports CategoryIcons).
// A fixed {MapPin} stub left those undefined and renderToStaticMarkup threw, so
// the mock resolves ANY icon name to a stub component.
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, MapPin: () => <span data-testid="map-pin" /> };
});

import MiniMap from "@/components/MiniMap";
import tailwindConfig from "../tailwind.config.js";

const Z_SCALE = tailwindConfig.theme.extend.zIndex;

describe("MiniMap — B5 Waze next to Google (MEH-1233)", () => {
  it("renders both Waze and Google nav links with correct hrefs + accessible names", () => {
    render(<MiniMap lat={32.57} lng={34.95} name="רוח השדה" />);
    // MEH-1305 B: short visible label, full "open in ..." purpose in aria-label.
    const waze = screen.getByText("Waze").closest("a");
    const google = screen.getByText("מפות Google").closest("a");
    expect(waze).toHaveAttribute("href", "https://waze.com/ul?ll=32.57,34.95&navigate=yes");
    expect(google).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&destination=32.57,34.95",
    );
    // opens in a new tab, safely
    expect(waze).toHaveAttribute("target", "_blank");
    expect(waze).toHaveAttribute("rel", "noopener noreferrer");
    // WCAG 2.4.6: accessible name conveys the link purpose despite the short label.
    expect(waze).toHaveAttribute("aria-label", "פתיחה ב-Waze");
    // MEH-2308: the Google link has NO aria-label — "פתיחה במפות Google" did
    // not contain the visible "מפות Google" as a word (axe 4.14
    // label-content-name-mismatch, WCAG 2.5.3), so the visible text is the name.
    expect(google).not.toHaveAttribute("aria-label");
    expect(screen.getByRole("link", { name: "מפות Google" })).toBe(google);
  });

  it("renders no nav links without valid coordinates", () => {
    render(<MiniMap lat={null} lng={null} name="x" />);
    expect(screen.queryByText("Waze")).not.toBeInTheDocument();
    expect(screen.queryByText("מפות Google")).not.toBeInTheDocument();
  });
});

/**
 * MEH-1611 chunk 2 — the business page's map shows every point the business
 * owns (branch + pickup / market_stand) and nothing else. The store-locator
 * half of the ticket: /map demotes neighbours, this page isolates outright.
 */
describe("MEH-1611 — producer locations on the mini map", () => {
  // The demo business shape: 1 branch + 9 satellite points.
  const demoLocations = [
    {
      id: "loc-0",
      kind: "branch",
      label: "המאפייה (הסניף המרכזי)",
      lat: 32.5732,
      lng: 34.9519,
      is_primary: true,
      opening_hours: "א׳–ה׳ 08:00–17:00",
    },
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `loc-${i + 1}`,
      kind: i % 2 === 0 ? "pickup" : "market_stand",
      label: `איסוף ${i + 1}`,
      lat: 32.5 + i * 0.01,
      lng: 34.95 + i * 0.01,
      is_primary: false,
    })),
  ];
  const producer = { id: "p1", name: "רוח השדה", categories: [{ id: 4, name: "לחמים ואפייה" }] };

  const renderWith = (locations, overrides = {}) =>
    render(
      <MiniMap
        lat={32.5732}
        lng={34.9519}
        name="רוח השדה"
        locations={locations}
        producer={producer}
        {...overrides}
      />,
    );

  it("renders exactly one pin per location — 10 for the demo business, 1 primary + 9 secondary", () => {
    renderWith(demoLocations);
    const markers = screen.getAllByTestId("marker");
    expect(markers).toHaveLength(10);
    const isSecondary = (m) =>
      m.getAttribute("data-icon-class").includes("mehamakor-minimap-pin-secondary");
    expect(markers.filter(isSecondary)).toHaveLength(9);
    // Counted independently, not derived from the two assertions above: a
    // `secondary.length + 1` check would be arithmetically guaranteed by them
    // and could never fail on its own. This one falsifies if the branch row
    // ever renders as a secondary pin (or a second primary appears).
    expect(markers.filter((m) => !isSecondary(m))).toHaveLength(1);
  });

  it("renders ZERO foreign pins — the count never exceeds this producer's own points", () => {
    renderWith(demoLocations.slice(0, 3));
    // 3 rows in, 3 pins out. The component is handed one producer's locations
    // and never fetches, so a foreign pin cannot appear by construction.
    expect(screen.getAllByTestId("marker")).toHaveLength(3);
  });

  it("labels each point, and adds its opening hours when present", () => {
    renderWith(demoLocations);
    expect(screen.getByText("המאפייה (הסניף המרכזי)")).toBeInTheDocument();
    expect(screen.getByText("א׳–ה׳ 08:00–17:00")).toBeInTheDocument();
    expect(screen.getByText("איסוף 1")).toBeInTheDocument();
  });

  it("drops coordinate-invalid rows instead of NaN-ing the whole map", () => {
    renderWith([
      demoLocations[0],
      { id: "bad-1", kind: "pickup", label: "בלי קואורדינטות", lat: null, lng: null },
      { id: "bad-2", kind: "pickup", label: "NaN", lat: Number.NaN, lng: 34.9 },
    ]);
    expect(screen.getAllByTestId("marker")).toHaveLength(1);
  });

  it("is absent from the DOM entirely when the business has no usable coordinates", () => {
    const { container } = render(
      <MiniMap lat={null} lng={null} name="x" locations={[]} producer={producer} />,
    );
    // No empty map, no placeholder — nothing at all.
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId("map")).not.toBeInTheDocument();
  });

  it("is absent from the DOM when it has rows but none of them is primary (STRICT)", () => {
    // MEH-1938 follow-up (Sapir, 02/09). Before it, the camera resolved
    // `points.find(is_primary) ?? points[0]`, so an arbitrary DB row — a
    // pickup, in this fixture — silently became the map centre AND the Waze /
    // Google navigation target. STRICT is the is_primary row or nothing.
    //
    // Rendering nothing IS the semantic: rows with no primary are a data
    // defect that must stay visible as one, and a delivery-only business
    // correctly has no pin at all (MEH-213).
    const { container } = render(
      <MiniMap
        lat={null}
        lng={null}
        name="x"
        producer={producer}
        locations={[
          { id: "p-1", kind: "pickup", label: "איסוף", lat: 32.5, lng: 34.9 },
          { id: "p-2", kind: "market_stand", label: "דוכן", lat: 32.6, lng: 34.8 },
        ]}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("centres on the primary row, not on the first row, when it has no lat/lng", () => {
    // The control for the case above: STRICT must not mean "render nothing
    // whenever hasCoords is false". With a primary present it renders, and it
    // navigates to THAT point — the pickup listed first is not the target.
    render(
      <MiniMap
        lat={null}
        lng={null}
        name="x"
        producer={producer}
        locations={[
          { id: "p-1", kind: "pickup", label: "איסוף", lat: 32.5, lng: 34.9 },
          {
            id: "b-1",
            kind: "branch",
            label: "ראשי",
            is_primary: true,
            lat: 31.77,
            lng: 35.21,
          },
        ]}
      />,
    );
    expect(screen.getByText("Waze").closest("a")).toHaveAttribute(
      "href",
      "https://waze.com/ul?ll=31.77,35.21&navigate=yes",
    );
  });

  it("MEH-4423: no Waze / Google buttons when the target is the business's own «משוער» point", () => {
    render(
      <MiniMap
        lat={32.72}
        lng={35.13}
        name="x"
        producer={producer}
        locations={[
          { id: "h-1", kind: "branch", label: "בית", is_primary: true, precision: "approximate", lat: 32.72, lng: 35.13 },
        ]}
      />,
    );
    expect(screen.getAllByTestId("marker")).toHaveLength(1); // the map (with its halo) stays
    expect(screen.queryByText("Waze")).not.toBeInTheDocument();
    expect(screen.queryByText("מפות Google")).not.toBeInTheDocument();
  });

  it("renders one pin, in the site's own style, when no locations are passed (events / experiences)", () => {
    // /events + /experiences call MiniMap with lat/lng/name only. Since
    // 24/12/2026 their pin is the business page's circle, not the library's.
    render(<MiniMap lat={32.57} lng={34.95} name="אירוע" />);
    const markers = screen.getAllByTestId("marker");
    expect(markers).toHaveLength(1);
    expect(markers[0].getAttribute("data-icon-class")).toBe("mehamakor-minimap-pin");
    expect(screen.getByText("Waze").closest("a")).toHaveAttribute(
      "href",
      "https://waze.com/ul?ll=32.57,34.95&navigate=yes",
    );
  });
});

/**
 * MEH-1659 — the inline map stops being frozen (+/− zoom, no scroll-trap) and
 * any tap on it opens a fullscreen overlay where every gesture works.
 *
 * The pair of assertions that carries this ticket is the gesture one: it reads
 * BOTH maps in the same run and requires opposite states. Asserting only the
 * overlay would pass just as well if the inline map had quietly become
 * draggable too — which is the scroll-trap the ticket exists to avoid.
 */
describe("MEH-1659 — inline zoom + fullscreen expand", () => {
  beforeEach(() => {
    leafletStubs.maps.length = 0;
  });

  const EXPAND_LABEL = "הגדלת המפה למסך מלא";
  const CLOSE_LABEL = "סגירת המפה במסך מלא";
  // Every name in INTERACTION_HANDLERS that Leaflet 1.9.4 actually ships. `tap`
  // is deliberately absent (the component's guard skips it — see
  // leaflet-interaction-contract.test.js); `keyboard` is NOT, and its omission
  // here was a real hole: deleting `"keyboard"` from INTERACTION_HANDLERS left
  // the inline map arrow-pannable and every assertion still green.
  const GESTURES = [
    "dragging",
    "touchZoom",
    "doubleClickZoom",
    "scrollWheelZoom",
    "boxZoom",
    "keyboard",
  ];

  const renderMini = () => render(<MiniMap lat={32.57} lng={34.95} name="רוח השדה" />);
  const stubFor = (node) => leafletStubs.maps[Number(node.dataset.stubIndex)];

  it("renders exactly ONE expand button and ONE map before anything is opened", () => {
    renderMini();
    // Not `getByLabelText` — that passes on 1 and THROWS on 2, which reads as a
    // failure of the wrong thing. The count is the assertion: a duplicated
    // button is the shape a second MiniMap mount (or a stray render) takes.
    expect(screen.getAllByLabelText(EXPAND_LABEL)).toHaveLength(1);
    expect(screen.getAllByTestId("map")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens a fullscreen dialog on expand, focuses close, locks body scroll, and Esc closes it", () => {
    renderMini();
    fireEvent.click(screen.getAllByLabelText(EXPAND_LABEL)[0]);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-label", "מפה במסך מלא");
    // A SECOND MapContainer — the overlay gets a fresh instance rather than
    // re-parenting the inline one (Leaflet must size against the final box).
    expect(screen.getAllByTestId("map")).toHaveLength(2);
    expect(within(dialog).getByLabelText(CLOSE_LABEL)).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("map")).toHaveLength(1);
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on the X button as well as on Esc", () => {
    renderMini();
    fireEvent.click(screen.getAllByLabelText(EXPAND_LABEL)[0]);
    fireEvent.click(screen.getByLabelText(CLOSE_LABEL));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
  });

  it("opens from a tap on the map CANVAS (Leaflet click), not only from the button", () => {
    renderMini();
    const inline = screen.getByTestId("map");
    const bound = stubFor(inline).listeners.click ?? [];
    expect(bound).toHaveLength(1);
    act(() => {
      for (const fn of bound) fn();
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("opens from a tap on a PIN — Leaflet delivers marker clicks to the marker, not the map", () => {
    renderMini();
    const pin = screen.getByTestId("marker");
    expect(pin).toHaveAttribute("data-has-click", "true");
    fireEvent.click(pin);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("freezes every gesture INLINE while enabling every gesture in the OVERLAY", () => {
    renderMini();
    fireEvent.click(screen.getAllByLabelText(EXPAND_LABEL)[0]);

    const dialog = screen.getByRole("dialog");
    const overlayMap = within(dialog).getByTestId("map");
    const inlineMap = screen.getAllByTestId("map").find((node) => !dialog.contains(node));
    const inline = stubFor(inlineMap);
    const overlay = stubFor(overlayMap);

    for (const gesture of GESTURES) {
      // `false` (not falsy): `null` would mean the handler was never touched.
      expect(inline[gesture].enabled, `inline ${gesture}`).toBe(false);
      expect(overlay[gesture].enabled, `overlay ${gesture}`).toBe(true);
    }
    // A pin in the overlay is already at its destination — no expand handler.
    for (const marker of within(dialog).getAllByTestId("marker")) {
      expect(marker).toHaveAttribute("data-has-click", "false");
    }
  });

  it("keeps the +/− control AND the OSM attribution on both surfaces", () => {
    renderMini();
    fireEvent.click(screen.getAllByLabelText(EXPAND_LABEL)[0]);

    const maps = screen.getAllByTestId("map");
    expect(maps).toHaveLength(2);
    for (const map of maps) {
      // MEH-1633 / MEH-1659: the failure mode of both is a present-and-false
      // prop that deletes the control a sibling prop configures. "undefined"
      // is react-leaflet's default-on path.
      expect(map.dataset.zoomControl).toBe("undefined");
      expect(map.dataset.attributionControl).toBe("undefined");
    }
    const tiles = screen.getAllByTestId("tile-layer");
    expect(tiles).toHaveLength(2);
    for (const tile of tiles) expect(tile.dataset.attribution).toContain("OpenStreetMap");
  });

  it("still renders exactly TWO nav pills — Waze and Google, never a third", () => {
    renderMini();
    // The expand/close affordances are <button>s, so a new pill-shaped link
    // sneaking into the nav row is the only way this count moves.
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });
});

/**
 * MEH-1682 — the pin tooltip is anchored VERTICALLY, on purpose.
 *
 * Leaflet's default `direction: 'auto'` chooses a horizontal side from the
 * marker's container x, and that choice is broken under `html { direction: rtl }`
 * (Leaflet #7201, open upstream, present in 1.9.4): the tooltip floats detached
 * beside the pin with a lateral gap and no arrow. `direction="top"` removes the
 * horizontal decision from the equation.
 *
 * Two independent properties are asserted, because either one alone passes on a
 * shape the ticket exists to prevent: a `direction="top"` with the wrong offset
 * buries the tooltip inside the pin, and a correct offset with `direction`
 * unset is still the RTL bug.
 */
describe("MEH-1682 — tooltip anchored above the pin, not auto-placed", () => {
  const PRIMARY_PIN_PX = 32;
  const SECONDARY_PIN_PX = 24;

  // Deliberately NOT imported from the component: these mirror its constants so
  // that resizing a pin without revisiting the offset reds this test instead of
  // silently shifting the tooltip onto the pin.
  const locations = [
    { id: "a", kind: "branch", label: "הסניף", lat: 32.57, lng: 34.95, is_primary: true },
    { id: "b", kind: "pickup", label: "איסוף", lat: 32.58, lng: 34.96 },
    { id: "c", kind: "market_stand", label: "דוכן", lat: 32.59, lng: 34.97 },
  ];
  const producer = { id: "p1", name: "רוח השדה", categories: [{ id: 4, name: "לחמים ואפייה" }] };

  const renderPins = () =>
    render(
      <MiniMap
        lat={32.57}
        lng={34.95}
        name="רוח השדה"
        locations={locations}
        producer={producer}
      />,
    );

  // Each tooltip paired with the pin it belongs to, so the offset is checked
  // against that pin's real size rather than against a global expectation.
  const tooltipsWithPinSize = () =>
    screen.getAllByTestId("marker").map((marker) => ({
      tooltip: within(marker).getByTestId("tooltip"),
      pinPx: marker.getAttribute("data-icon-class").includes("mehamakor-minimap-pin-secondary")
        ? SECONDARY_PIN_PX
        : PRIMARY_PIN_PX,
    }));

  it("gives EVERY tooltip an explicit vertical direction — never Leaflet's 'auto'", () => {
    renderPins();
    const pairs = tooltipsWithPinSize();
    expect(pairs).toHaveLength(3);
    for (const { tooltip } of pairs) {
      // "undefined" is the bare form that inherits `auto`; "auto" is it spelled
      // out. Both are the bug, and asserting equality with "top" rejects the
      // horizontal values ("left" / "right") too.
      expect(tooltip.dataset.direction).toBe("top");
    }
  });

  it("offsets every tooltip clear of its OWN pin — bigger pin, bigger offset", () => {
    renderPins();
    for (const { tooltip, pinPx } of tooltipsWithPinSize()) {
      const offsetY = Number(tooltip.dataset.offsetY);
      // Upward is negative in Leaflet's offset space.
      expect(offsetY).toBeLessThan(0);
      // The invariant that matters: the tooltip's anchor edge sits ABOVE the
      // circle. iconAnchor is the pin CENTRE, so anything within half the pin
      // renders on top of it. This is what rejects reusing HomepageMiniMap's
      // -8 (correct for its 24px pin, 8 < 16 = inside the 32px primary pin).
      expect(Math.abs(offsetY)).toBeGreaterThan(pinPx / 2);
    }
  });

  it("uses two DISTINCT offsets — the primary and secondary pins are not interchangeable", () => {
    renderPins();
    const pairs = tooltipsWithPinSize();
    const primary = pairs.filter((p) => p.pinPx === PRIMARY_PIN_PX);
    const secondary = pairs.filter((p) => p.pinPx === SECONDARY_PIN_PX);
    expect(primary).toHaveLength(1);
    expect(secondary).toHaveLength(2);
    // Exact values, so collapsing both sizes onto one shared constant fails
    // here even though it would still satisfy the clears-the-pin check above
    // (a single -18 clears both pins, but floats the 24px one too high).
    expect(primary[0].tooltip.dataset.offsetY).toBe("-18");
    for (const { tooltip } of secondary) expect(tooltip.dataset.offsetY).toBe("-14");
  });
});

// MEH-1808 — `zoom` and `showNavigation` were added so the register address
// confirmation can reuse this component instead of growing a second
// map-rendering path. Both are OPT-IN: the producer / events / experiences
// mounts pass neither, so their behaviour has to be bit-for-bit what it was.
//
// Failing-by-construction, and each construction discriminates: flip either
// default (zoom → 16, showNavigation → false) and the two "unchanged" tests go
// red on the exact values the three existing consumers depend on; drop the
// prop plumbing entirely (hardcode SINGLE_POINT_ZOOM / always render the pills)
// and the two "override" tests go red instead. No single edit satisfies both
// pairs, which is what makes them evidence rather than decoration.
describe("MiniMap — opt-in zoom + showNavigation (MEH-1808)", () => {
  beforeEach(() => {
    leafletStubs.maps.length = 0;
  });

  it("defaults are unchanged: zoom 14 and both nav pills, when neither prop is passed", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" />);
    expect(screen.getByTestId("map").dataset.zoom).toBe("14");
    expect(screen.getByText("Waze")).toBeInTheDocument();
    expect(screen.getByText("מפות Google")).toBeInTheDocument();
  });

  it("zoom override reaches the map container", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" zoom={16} />);
    expect(screen.getByTestId("map").dataset.zoom).toBe("16");
  });

  it("showNavigation={false} drops BOTH nav pills and nothing else", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" showNavigation={false} />);
    expect(screen.queryByText("Waze")).not.toBeInTheDocument();
    expect(screen.queryByText("מפות Google")).not.toBeInTheDocument();
    // the map itself still renders — this prop hides the CTAs, not the map
    expect(screen.getByTestId("map")).toBeInTheDocument();
    expect(screen.getByTestId("marker")).toBeInTheDocument();
  });
});

// MEH-2182 — the opt-in draggable marker, from the MiniMap side.
//
// The register wizard is the only caller that asks for it. The four other
// mounts (producer detail ×2, the admin preview, the fullscreen overlay) pass
// nothing, and the first test below is the one that pins their non-regression:
// `draggable` must be *undefined*, not `false` — a present-and-false prop is
// the MEH-1633 / MEH-1659 shape, and react-leaflet's Marker reads it either
// way, so only the absent form proves the opt-out path is untouched.
//
// Failing-by-construction (both directions, run before this block was trusted):
//   • hardcode `draggable` (drop the `|| undefined`) → test 1 goes red on
//     "false" while tests 2–4 stay green.
//   • drop the `draggableMarker ?` arm of `eventHandlers` → tests 2–4 go red
//     (no dragend to fire, and the click handler comes back) while 1 stays green.
//   • revert `coordKeyPart` to `${lat}-${lng}` → only test 5 goes red.
// No single edit reddens the whole block, which is what makes them evidence.
describe("MiniMap — opt-in draggable marker (MEH-2182)", () => {
  beforeEach(() => {
    leafletStubs.maps.length = 0;
  });

  it("without the prop the marker carries NO draggable and NO dragend", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" />);
    const marker = screen.getByTestId("marker");
    expect(marker.dataset.draggable).toBe("undefined");
    expect(marker.dataset.hasDragend).toBe("false");
    // ...and the tap-to-expand handler the untouched consumers rely on is still
    // bound, so this is a pure addition rather than a swap.
    expect(marker.dataset.hasClick).toBe("true");
  });

  // MEH-2944: a pin she has to grab is at least 44px each way.
  it("only a pin that can be dragged gets the finger-sized icon", () => {
    const { rerender } = render(<MiniMap lat={32.5} lng={34.9} name="א" draggableMarker />);
    expect(screen.getByTestId("marker")).toHaveAttribute("data-icon-size", "45x51");
    rerender(<MiniMap lat={32.5} lng={34.9} name="א" />);
    expect(screen.getByTestId("marker")).not.toHaveAttribute("data-icon-size", "45x51");
  });

  it("draggableMarker binds dragend and hands the caller the dropped point", () => {
    const onMarkerDragEnd = vi.fn();
    render(
      <MiniMap
        lat={32.5}
        lng={34.9}
        name="הבית של רותי"
        draggableMarker
        onMarkerDragEnd={onMarkerDragEnd}
      />,
    );
    const marker = screen.getByTestId("marker");
    expect(marker.dataset.draggable).toBe("true");
    expect(marker.dataset.hasDragend).toBe("true");

    fireEvent.click(screen.getByTestId("marker-dragend"));
    // The coordinates come off the Leaflet event target, not off the props —
    // reading them from props would report the OLD point after every drag.
    expect(onMarkerDragEnd).toHaveBeenCalledTimes(1);
    expect(onMarkerDragEnd).toHaveBeenCalledWith({ lat: 31.7683, lng: 35.2137 });
  });

  it("a draggable marker does not also expand the map on click", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" draggableMarker />);
    expect(screen.getByTestId("marker").dataset.hasClick).toBe("false");
  });

  it("dragging without a callback does not throw", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" draggableMarker />);
    expect(() => fireEvent.click(screen.getByTestId("marker-dragend"))).not.toThrow();
  });

  // The open half of the reveal. The automated reviewer spotted that
  // `surfaceProps` forwards the two props to the OVERLAY as well, and called it
  // inert because `showNavigation={false}` supposedly hides the expand button.
  // That reason is false — `showNavigation` gates only the nav pills
  // (`MiniMap.jsx:605`); the expand button (`:564`) is unconditional, and the
  // register QA screenshots show it sitting on the confirmation map. So the
  // overlay is one tap away and its marker really is draggable, which makes
  // this the (open × draggable) cell of the conditional-UI matrix — the exact
  // shape MEH-1583 left orphaned by counting two lists instead of the cells.
  it("the OVERLAY marker is draggable too, and its drag reaches the caller", () => {
    const onMarkerDragEnd = vi.fn();
    render(
      <MiniMap
        lat={32.5}
        lng={34.9}
        name="הבית של רותי"
        showNavigation={false}
        draggableMarker
        onMarkerDragEnd={onMarkerDragEnd}
      />,
    );

    // The expand affordance survives showNavigation={false} — assert it rather
    // than assume it, since that assumption is what the review got wrong.
    const expandButtons = screen.getAllByLabelText("הגדלת המפה למסך מלא");
    expect(expandButtons.length).toBeGreaterThan(0);

    fireEvent.click(expandButtons[0]);
    const dialog = screen.getByRole("dialog");
    expect(screen.getAllByTestId("map")).toHaveLength(2);

    const overlayMarker = within(dialog).getByTestId("marker");
    expect(overlayMarker.dataset.draggable).toBe("true");
    expect(overlayMarker.dataset.hasDragend).toBe("true");

    fireEvent.click(within(dialog).getByTestId("marker-dragend"));
    expect(onMarkerDragEnd).toHaveBeenCalledWith({ lat: 31.7683, lng: 35.2137 });
  });

  it("without the prop the overlay marker is NOT draggable either", () => {
    render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" />);
    fireEvent.click(screen.getAllByLabelText("הגדלת המפה למסך מלא")[0]);
    const dialog = screen.getByRole("dialog");
    const overlayMarker = within(dialog).getByTestId("marker");
    expect(overlayMarker.dataset.draggable).toBe("undefined");
    expect(overlayMarker.dataset.hasDragend).toBe("false");
  });

  // MEH-2944: a pin dropped at the edge, or moved on the full-screen map, must
  // not end up outside the inline map, which cannot be panned.
  it("a moved pin is brought back into view, only on a draggable map", () => {
    const { rerender, unmount } = render(<MiniMap lat={32.5} lng={34.9} name="א" draggableMarker />);
    rerender(<MiniMap lat={31.7} lng={35.2} name="א" draggableMarker />);
    expect(leafletStubs.maps.at(-1).panInside).toHaveBeenLastCalledWith([31.7, 35.2], expect.anything());
    unmount();

    leafletStubs.maps.length = 0;
    render(<MiniMap lat={32.5} lng={34.9} name="א" />);
    expect(leafletStubs.maps).toHaveLength(1);
    expect(leafletStubs.maps[0].panInside).not.toHaveBeenCalled();
  });

  it("the container survives a coordinate change while draggable, and is rebuilt without it", () => {
    // Draggable: the caller owns the point, so a coordinate change must NOT
    // remount — a remount mid-drag tears the map down under the seller's finger.
    const { rerender, unmount } = render(
      <MiniMap lat={32.5} lng={34.9} name="הבית של רותי" draggableMarker />,
    );
    expect(leafletStubs.maps).toHaveLength(1);
    rerender(<MiniMap lat={31.7} lng={35.2} name="הבית של רותי" draggableMarker />);
    expect(leafletStubs.maps).toHaveLength(1);
    unmount();

    // Opt-out: the remount-on-move behaviour every other consumer has today is
    // unchanged. Without this half the test above would pass on a MiniMap that
    // simply never remounts, which is a different (and worse) component.
    leafletStubs.maps.length = 0;
    const second = render(<MiniMap lat={32.5} lng={34.9} name="הבית של רותי" />);
    expect(leafletStubs.maps).toHaveLength(1);
    second.rerender(<MiniMap lat={31.7} lng={35.2} name="הבית של רותי" />);
    expect(leafletStubs.maps).toHaveLength(2);
  });
});

// MEH-2148 — the inline map's expand button used a PAGE-level z token while its
// wrapper created no stacking context, so the value competed at the root and
// painted over the producer page's StickyContactBar (fixed, token 598). The fix
// is two halves and BOTH are load-bearing: a local value on the button, and a
// stacking context on the wrapper that keeps it local. Asserting either one
// alone passes on a component that is still broken — a local value with no
// context is one careless z away from escaping again, and a context around a
// page-scale value still wins against the CTA inside its own box.
describe("MEH-2148 — the mini-map contains its own z-index", () => {
  // Every element between the page and the CTA bar; anything the button could
  // outrank at page scale. 598 is StickyContactBar
  // (app/[locale]/producer/[id]/components/StickyContactBar.jsx:79).
  const STICKY_CONTACT_BAR_Z = 598;

  const zTokenOf = (className) => {
    // Both Tailwind forms: the scale token (z-10) and the arbitrary one
    // (bracketed). The regression this guards reintroduces the arbitrary form,
    // so a check that only understood the scale would go green on it.
    //
    // Negatives are PARSED (`-?`) but not ACCEPTED — see the bounds below. The
    // reader and the gate are two different jobs: parsing `z-[-1]` is what lets
    // the failure name the real value instead of claiming the button carries no
    // token at all, while the lower bound is what keeps that case failing.
    // Widening the reader alone turns a correct red into a green: measured on
    // `z-[-1]`, reader-only goes 31/31 on a button rendered BEHIND its own map.
    //
    // MEH-3169 added the third form, a named page-scale token (`z-map-controls`),
    // resolved through tailwind.config.js — the regression reintroducing a page
    // token would now arrive in that spelling.
    const match = className.match(/(?:^|\s)z-(?:\[(-?\d+)\]|(-?\d+))(?:\s|$)/);
    if (match) return Number(match[1] ?? match[2]);
    const named = className.split(/\s+/).find((c) => /^z-[a-z]/.test(c) && c.slice(2) in Z_SCALE);
    return named ? Number(Z_SCALE[named.slice(2)]) : null;
  };

  // Anchor on `expand.parentElement`, then VALIDATE that anchor by containment,
  // so a future wrapper around the button produces a named failure instead of a
  // wrong result. Containment is the check, not the lookup — the box is still
  // the button's parent, and this comment says so because an earlier version of
  // it claimed the box was "resolved by containment", which the code never did.
  //
  // Why the validation earns its place: `expand.parentElement` silently becomes
  // the wrong element the day the button gains a wrapper of its own (a tooltip
  // trigger, a span), and the two tests below fail DIFFERENTLY on that. The
  // first reds with a message about a className, naming nothing structural. The
  // second does not red at all — a nested span trivially does not contain the
  // overlay, so `contains(overlay)` is false for the wrong reason and reads as
  // a pass. Measured on that construction: without this guard 1 test fails,
  // with it 2 do. The false pass is the half worth the shared helper.
  const isolatedBoxOf = (container, expand) => {
    const map = container.querySelector('[data-testid="map"]');
    expect(map, "no map surface rendered — the react-leaflet stub did not mount").not.toBeNull();
    const box = expand.parentElement;
    expect(
      box.contains(map),
      "the expand button's parent no longer holds the map surface: the button gained its own wrapper, so this test is pointed at the wrong element and its verdict means nothing",
    ).toBe(true);
    return box;
  };

  it("keeps the expand button's z below the page CTA, inside an isolated wrapper", () => {
    const { container } = render(<MiniMap lat={32.57} lng={34.95} name="רוח השדה" />);
    const expand = screen.getByRole("button", { name: "הגדלת המפה למסך מלא" });
    const wrapper = isolatedBoxOf(container, expand);

    // Half 1 — the button's own value is local: high enough to sit above its
    // own map, low enough that it cannot reach the page CTA. Both bounds are
    // load-bearing. The upper one is the MEH-2148 defect. The lower one is the
    // opposite failure and is just as silent: `z-0` or a negative renders the
    // expand control BEHIND the tiles, where it is invisible and untappable —
    // and nothing about the page CTA would notice.
    const z = zTokenOf(expand.className);
    expect(z, `expand button carries no z token: "${expand.className}"`).not.toBeNull();
    expect(z, "a non-positive z puts the expand control behind its own map").toBeGreaterThan(0);
    expect(z).toBeLessThan(STICKY_CONTACT_BAR_Z);

    // Half 2 — the wrapper creates a stacking context, so the value cannot
    // escape to the root even if it later grows. `relative` alone does not:
    // position without a z-index leaves the child competing at page scale,
    // which is exactly how the original defect reached the CTA.
    expect(wrapper.className).toMatch(/(^|\s)isolate(\s|$)/);
    expect(wrapper.className).toMatch(/(^|\s)relative(\s|$)/);
  });

  it("keeps the fullscreen overlay OUT of that stacking context", () => {
    // The overlay must still outrank the global header (1050) and the cookie
    // banner (1100) — .claude/rules/rtl.md § Map z-index tokens. It can only do
    // that as a SIBLING of the isolated wrapper. If a refactor moves it inside,
    // isolation traps it and the overlay renders under the header with no error
    // anywhere: the half of the fix that is invisible until someone opens it.
    const { container } = render(<MiniMap lat={32.57} lng={34.95} name="רוח השדה" />);
    const expand = screen.getByRole("button", { name: "הגדלת המפה למסך מלא" });
    const isolatedWrapper = isolatedBoxOf(container, expand);

    fireEvent.click(expand);
    const overlay = screen.getByRole("dialog", { name: "מפה במסך מלא" });

    expect(isolatedWrapper.contains(overlay)).toBe(false);
    expect(zTokenOf(overlay.className)).toBeGreaterThan(1100);
  });
});

// MEH-3509 — Sapir, iPhone, 20/11: the fullscreen overlay opened with no X, no
// +/− and no attribution on screen, and nothing closed it. The overlay was
// `fixed inset-0`, i.e. sized to the LAYOUT viewport. When the page is
// pinch-zoomed (a pinch on the gesture-less inline map zooms the page) or iOS
// 26 has drifted the layout viewport, the VISUAL viewport is a smaller window
// inside it, so the X at the overlay's top corner was off-screen, and every
// touch inside the overlay went to Leaflet, so the page could not be zoomed
// back out. The overlay now covers the visual viewport exactly.
describe("MEH-3509 — the fullscreen overlay covers what is on screen", () => {
  const EXPAND_LABEL = "הגדלת המפה למסך מלא";
  const CLOSE_LABEL = "סגירת המפה במסך מלא";
  let original;

  const fakeViewport = (box) => {
    const listeners = {};
    return {
      ...box,
      listeners,
      addEventListener(type, fn) {
        (listeners[type] ||= []).push(fn);
      },
      removeEventListener(type, fn) {
        listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
      },
      fire(type) {
        for (const fn of listeners[type] ?? []) fn();
      },
    };
  };

  beforeEach(() => {
    leafletStubs.maps.length = 0;
    original = Object.getOwnPropertyDescriptor(window, "visualViewport");
  });

  const restore = () => {
    if (original) Object.defineProperty(window, "visualViewport", original);
    else delete window.visualViewport;
  };

  const setViewport = (value) =>
    Object.defineProperty(window, "visualViewport", { value, configurable: true });

  // Two points, so the overlay frames them with fitBounds (one point → setView).
  const twoPoints = [
    { id: "a", kind: "branch", label: "סניף", lat: 32.08, lng: 34.78, is_primary: true },
    { id: "b", kind: "pickup", label: "איסוף", lat: 32.32, lng: 34.85, is_primary: false },
  ];
  const openOverlay = () => {
    render(<MiniMap lat={32.08} lng={34.78} name="השיקוי" locations={twoPoints} />);
    fireEvent.click(screen.getAllByLabelText(EXPAND_LABEL)[0]);
    return screen.getByRole("dialog");
  };

  it("a pinch-zoomed page: the overlay sits on the visible window, not on the layout viewport", () => {
    // Page zoomed ×2 and panned: the visible window is 195×422 css px, 300px
    // down and 40px in. With `inset-0` alone the X (top corner) is outside it.
    setViewport(fakeViewport({ offsetTop: 300, offsetLeft: 40, width: 195, height: 422, scale: 2 }));
    try {
      const dialog = openOverlay();
      expect(dialog.style.top).toBe("300px");
      expect(dialog.style.left).toBe("40px"); // rtl-ok: viewport geometry, not layout direction
      expect(dialog.style.width).toBe("195px");
      expect(dialog.style.height).toBe("422px");
      // Over-constrained in an RTL document, `left` would be dropped.
      expect(dialog.style.right).toBe("auto"); // rtl-ok: viewport geometry
      expect(dialog.style.bottom).toBe("auto");
      // The X is a child of that box, so it is on screen with it.
      expect(within(dialog).getByLabelText(CLOSE_LABEL)).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("follows the visible window when it moves, and re-measures the overlay map", () => {
    // iOS drift: the visible window sits 200px down and is shorter.
    const vv = fakeViewport({ offsetTop: 200, offsetLeft: 0, width: 390, height: 420, scale: 1 });
    setViewport(vv);
    try {
      const dialog = openOverlay();
      expect(dialog.style.top).toBe("200px");
      expect(dialog.style.height).toBe("420px");
      const overlayStub = leafletStubs.maps[Number(within(dialog).getByTestId("map").dataset.stubIndex)];
      const before = overlayStub.invalidateSizeCalls;
      const fitsBefore = overlayStub.fitBoundsCalls;

      act(() => {
        Object.assign(vv, { offsetTop: 120, height: 500 });
        vv.fire("resize");
      });
      expect(dialog.style.top).toBe("120px");
      expect(dialog.style.height).toBe("500px");
      expect(overlayStub.invalidateSizeCalls).toBeGreaterThan(before);
      // …and frames the points again in the new box, so none is cut off.
      expect(overlayStub.fitBoundsCalls).toBeGreaterThan(fitsBefore);

      act(() => {
        Object.assign(vv, { offsetTop: 60 });
        vv.fire("scroll");
      });
      expect(dialog.style.top).toBe("60px");
    } finally {
      restore();
    }
  });

  it("healthy viewport (desktop, unzoomed phone): no inline box, inset-0 as before", () => {
    // Full height, no zoom, no offset; narrower than innerWidth like a desktop
    // with a classic scrollbar. Nothing to correct, so nothing is applied.
    setViewport(
      fakeViewport({ offsetTop: 0, offsetLeft: 0, width: window.innerWidth - 15, height: window.innerHeight, scale: 1 }),
    );
    try {
      const dialog = openOverlay();
      expect(dialog.style.top).toBe("");
      expect(dialog.style.width).toBe("");
      expect(dialog.className).toContain("inset-0");
    } finally {
      restore();
    }
  });

  it("closed × zoomed: nothing listens and nothing is styled until it opens", () => {
    const vv = fakeViewport({ offsetTop: 300, offsetLeft: 40, width: 195, height: 422, scale: 2 });
    setViewport(vv);
    try {
      render(<MiniMap lat={32.08} lng={34.78} name="השיקוי" locations={twoPoints} />);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(vv.listeners.resize ?? []).toHaveLength(0);
      expect(vv.listeners.scroll ?? []).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it("closed: no listener is left on the visual viewport", () => {
    const vv = fakeViewport({ offsetTop: 300, offsetLeft: 40, width: 195, height: 422, scale: 2 });
    setViewport(vv);
    try {
      openOverlay();
      expect(vv.listeners.resize).toHaveLength(1);
      fireEvent.click(screen.getByLabelText(CLOSE_LABEL));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(vv.listeners.resize).toHaveLength(0);
      expect(vv.listeners.scroll).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it("no visualViewport (old browser): falls back to inset-0 with no inline box", () => {
    setViewport(undefined);
    try {
      const dialog = openOverlay();
      expect(dialog.className).toContain("inset-0");
      expect(dialog.style.top).toBe("");
      expect(dialog.style.height).toBe("");
    } finally {
      restore();
    }
  });
});

// MEH-4194: RemountWhenShown removes the map when its page is hidden (Back).
// Leaflet 1.9.4 ends an animated zoom from a 250 ms timer that reads the
// removed map pane, so an animated first frame threw «e._leaflet_pos» on
// WebKit (flows/58). Every frame the component asks for is unanimated.
describe("MEH-4194 — the map frames its points without an animation", () => {
  beforeEach(() => {
    leafletStubs.maps.length = 0;
  });

  const point = (id, lat, isPrimary) => ({ id, kind: "branch", label: id, lat, lng: 34.8, is_primary: isPrimary });

  it.each([
    ["one point (setView)", [point("a", 32.08, true)]],
    ["two points (fitBounds)", [point("a", 32.08, true), point("b", 32.32, false)]],
  ])("%s: every frame passes animate:false", (_label, locations) => {
    render(<MiniMap lat={32.08} lng={34.8} name="השיקוי" locations={locations} />);
    const frames = leafletStubs.maps.flatMap((m) => m.frameOpts);
    expect(frames.length).toBeGreaterThan(0);
    for (const opts of frames) expect(opts).toMatchObject({ animate: false });
  });

  // Two close points were two overlapping buttons (axe target-size, MEH-4467).
  it("pins are buttons only in the opened map", () => {
    render(<MiniMap lat={32.08} lng={34.8} name="השיקוי" locations={[point("a", 32.08, true), point("b", 32.081, false)]} />);
    const inline = screen.getAllByTestId("marker").map((pin) => pin.dataset.keyboard);
    expect(new Set(inline)).toEqual(new Set(["false"]));
    fireEvent.click(screen.getByRole("button", { name: "הגדלת המפה למסך מלא" }));
    const opened = within(screen.getByRole("dialog")).getAllByTestId("marker");
    expect(opened).toHaveLength(inline.length);
    expect(new Set(opened.map((pin) => pin.dataset.keyboard))).toEqual(new Set(["true"]));
  });
});

// Two points close enough to share a spot on the map: the pickup's pin is
// drawn beside the shop's, not under it (axe target-size, 23/12/2026).
describe("pins of close points do not cover each other", () => {
  beforeEach(() => {
    leafletStubs.maps.length = 0;
  });

  const locations = [
    { id: "shop", kind: "branch", label: "החנות", lat: 32.5, lng: 34.95, is_primary: true },
    { id: "pickup", kind: "pickup", label: "איסוף", lat: 32.5, lng: 34.9501, is_primary: false },
  ];
  const anchors = () => screen.getAllByTestId("marker").map((pin) => pin.dataset.iconAnchor);

  it("the pickup moves aside with its tooltip, the shop stays on its point", () => {
    render(<MiniMap lat={32.5} lng={34.95} name="החנות" locations={locations} />);
    const [shop, pickup] = screen.getAllByTestId("marker");
    // 10px apart; a 32px pin and a 24px pin need 30.
    expect(shop.dataset.iconAnchor).toBe("16,16");
    expect(pickup.dataset.iconAnchor).toBe("-8,12");
    expect(pickup.dataset.tooltipAnchor).toBe("20,0");
  });

  it("of two branches, the main one stays on its point whatever the order", () => {
    const branches = [
      { id: "b", kind: "branch", label: "סניף", lat: 32.5, lng: 34.9501, is_primary: false },
      { id: "a", kind: "branch", label: "החנות", lat: 32.5, lng: 34.95, is_primary: true },
    ];
    render(<MiniMap lat={32.5} lng={34.95} name="החנות" locations={branches} />);
    const [branch, main] = anchors();
    expect(main).toBe("16,16");
    expect(branch).not.toBe("16,16");
  });

  it("zoomed in to where there is room, the pickup is back on its point", () => {
    render(<MiniMap lat={32.5} lng={34.95} name="החנות" locations={locations} />);
    const [map] = leafletStubs.maps;
    act(() => {
      map.zoom = 16;
      map.listeners.zoomend.forEach((fn) => fn());
    });
    expect(anchors()).toEqual(["16,16", "12,12"]);
  });
});
