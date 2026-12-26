/**
 * MEH-2004 — the category colour cannot inject an attribute into MiniMap's
 * divIcon markup.
 *
 * WHY THIS FILE EXISTS. MEH-1998 put a colour validator inside
 * MapComponent.jsx, which left the two other consumers of the same registry
 * value — MiniMap's `locationIcon` and HomepageMiniMap's `createPreviewMarker`
 * — interpolating it into raw markup with no guard at all. The validator now
 * lives on `styleForProducer` (lib/category-registry.js), so this asserts the
 * property at a consumer that never had its own copy.
 *
 * WHAT MAKES IT A BEHAVIOUR TEST. The assertion reads the PARSED markup and
 * asks what attributes the browser ends up with. It says nothing about which
 * function was called: a fix that swapped the validator for an identity
 * function, or moved it somewhere `locationIcon` does not reach, goes red here
 * — which a "was the escape helper called" spy would not (ADR-032 §3.6).
 *
 * WHY THE REGISTRY IS NOT MOCKED. The validator IS the registry now. A stub
 * standing in for `styleForProducer` would route around the code under test
 * and report the payload landing in the markup however sound the fix is. The
 * hostile colour is therefore planted in the REAL `CATEGORY_STYLES` under a
 * throwaway key and resolved through the REAL resolver — which also models the
 * DB-driven palette this validator was filed for.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";
import { CATEGORY_GROUP_STYLES, CATEGORY_STYLES, DEFAULT_CATEGORY_STYLE } from "@/lib/category-registry";

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key) => key,
}));

// A double quote is the whole attack: `background:${color}` sits inside a
// style="..." attribute, so a quote closes it and everything after becomes
// sibling attributes on the pin element.
const PAYLOAD = '#fff" onload="alert(1)';
const HOSTILE_CATEGORY = "hostile-test"; // a throwaway slug

const recorder = vi.hoisted(() => ({ icons: [] }));

vi.mock("react-leaflet", async () => {
  const { createContext, useContext } = await vi.importActual("react");
  const MapStubContext = createContext(null);
  const mapStub = {
    // Pins far apart: lib/mini-map-spread.js has its own test on a real projection.
    getZoom: () => 14,
    project: ([lat, lng]) => ({ x: lng * 1e5, y: -lat * 1e5 }),
    setView: () => {},
    fitBounds: () => {},
    dragging: { enable: () => {}, disable: () => {} },
    touchZoom: { enable: () => {}, disable: () => {} },
    doubleClickZoom: { enable: () => {}, disable: () => {} },
    scrollWheelZoom: { enable: () => {}, disable: () => {} },
    boxZoom: { enable: () => {}, disable: () => {} },
    keyboard: { enable: () => {}, disable: () => {} },
    on: () => {},
    off: () => {},
  };
  return {
    MapContainer: ({ children }) => (
      <div data-testid="map">
        <MapStubContext.Provider value={mapStub}>{children}</MapStubContext.Provider>
      </div>
    ),
    TileLayer: () => <div data-testid="tile-layer" />,
    Marker: ({ children, icon }) => {
      recorder.icons.push(icon);
      return <div data-testid="marker">{children}</div>;
    },
    Tooltip: ({ children }) => <div data-testid="tooltip">{children}</div>,
    useMap: () => useContext(MapStubContext),
  };
});

vi.mock("leaflet/dist/leaflet.css", () => ({}));
vi.mock("leaflet", () => ({
  default: {
    Icon: { Default: { prototype: {}, mergeOptions: () => {} } },
    divIcon: (options) => ({ options }),
  },
}));

import MiniMap from "@/components/MiniMap";

const producer = {
  id: "p-1",
  name: "עסק בדיקה",
  categories: [{ id: 99, name: "בדיקה-עוינת", slug: HOSTILE_CATEGORY }], // MEH-4467: styles are keyed by slug
};

const locations = [
  { id: "loc-0", kind: "branch", label: "הסניף", lat: 32.5732, lng: 34.9519, is_primary: true },
  { id: "loc-1", kind: "pickup", label: "איסוף", lat: 32.58, lng: 34.96, is_primary: false },
];

function setCategoryColour(colour) {
  CATEGORY_STYLES[HOSTILE_CATEGORY] = {
    color: colour,
    icon: () => null,
    iconName: "Test",
  };
}

/** Every element the divIcon markup produces, as the browser parses it. */
function pinElements() {
  return recorder.icons.filter(Boolean).flatMap((icon) => {
    const doc = new DOMParser().parseFromString(icon.options?.html ?? "", "text/html");
    return [...doc.body.querySelectorAll("*")];
  });
}

function renderPins() {
  recorder.icons.length = 0;
  render(<MiniMap lat={32.5732} lng={34.9519} name="עסק בדיקה" locations={locations} producer={producer} />);
  const elements = pinElements();
  // Guard the guard: an empty element list satisfies every assertion below,
  // and "the stub recorded nothing" is exactly what a broken harness prints.
  expect(elements.length).toBeGreaterThan(0);
  return elements;
}

describe("MEH-2004 — a hostile category colour injects no attribute into the MiniMap pin", () => {
  afterEach(() => {
    delete CATEGORY_STYLES[HOSTILE_CATEGORY];
  });

  it("plants no event-handler attribute and no attribute beyond style", () => {
    setCategoryColour(PAYLOAD);
    for (const el of renderPins()) {
      const names = [...el.attributes].map((a) => a.name);
      expect(names).not.toContain("onload");
      // The pin's markup carries `style` and nothing else — the glyph stub
      // renders null, so there is no SVG to contribute attributes of its own.
      // Asserting the WHOLE attribute set, rather than just the one name in
      // the payload, catches a differently-shaped injection too.
      expect(names).toEqual(["style"]);
      expect(el.getAttribute("style") ?? "").not.toContain("alert(1)");
    }
  });

  it("degrades the hostile value to the primary token rather than dropping the colour", () => {
    setCategoryColour(PAYLOAD);
    const styles = renderPins().map((el) => el.getAttribute("style") ?? "");
    expect(styles.some((s) => s.includes(DEFAULT_CATEGORY_STYLE.color))).toBe(true);
    expect(styles.some((s) => s.includes("alert"))).toBe(false);
  });

  // The validator's real risk is rejecting a colour it should have passed: a
  // single-colour control cannot see that, and would stay green while eight of
  // the nine pins silently fell back to the primary token.
  // MEH-3076: DERIVED from the registry's six group colours (+ their glyph
  // tints and the default), so a palette change cannot leave this list stale.
  // "#C8821E" is added by hand: the uppercase form the regex must accept.
  const REAL_PALETTE = [
    ...new Set([
      ...Object.values(CATEGORY_GROUP_STYLES).flatMap((s) => [s.color, s.textColor].filter(Boolean)),
      DEFAULT_CATEGORY_STYLE.color,
      "#C8821E",
    ]),
  ];
  // Note the one row that does not discriminate: "#2e6853" is also the
  // fallback, so it would pass even against a validator that rejected
  // everything. The other six carry the assertion; it stays in the list
  // because "the DEFAULT colour still renders" is the thing it checks.

  it.each(REAL_PALETTE)("passes the legitimate palette colour %s through unchanged", (colour) => {
    setCategoryColour(colour);
    const styles = renderPins().map((el) => el.getAttribute("style") ?? "");
    // Primary pin fills with the colour, secondary pin rings with it — both
    // read the same validated value, so at least one carries it verbatim.
    expect(styles.some((s) => s.includes(colour))).toBe(true);
  });
});
