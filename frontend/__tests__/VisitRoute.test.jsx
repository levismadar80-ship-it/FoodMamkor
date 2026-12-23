/**
 * MEH-4784: a day of visits from the map. Real he.json, the real store, the
 * real link builder. States: (0 / 1 / many) × (dialog closed / open), and full.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
const info = vi.fn();
vi.mock("@/lib/toast", () => ({ showToast: { info: (...a) => info(...a) } }));

import MapPane from "@/app/[locale]/map/components/MapPane";
import MapCardList from "@/app/[locale]/map/components/MapCardList";
import MobileSheetSelectedCard from "@/app/[locale]/map/components/MobileSheetSelectedCard";
import { VisitRouteTile, routeStopFor } from "@/app/[locale]/map/components/VisitRoute";
import { MAX_ROUTE_STOPS, addRouteStop, clearRoute, getRouteStops } from "@/lib/visit-route";
import { routeNavLink } from "@/lib/nav-links";

vi.mock("@/components/MapProducerCard", () => ({ default: ({ producer }) => <p>{producer.name}</p> }));
vi.mock("@/app/[locale]/map/components/MapRescueRow", () => ({ default: () => null }));

const biz = (n, extra = {}) => ({
  id: `p${n}`,
  slug: `biz-${n}`,
  name: `עסק ${n}`,
  city: "חדרה",
  locations: [{ kind: "primary", lat: 32 + n / 10, lng: 34.9, precision: "exact", ...extra }],
});

const ui = (node) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>,
);
const pane = (props = {}) => (
  <MapPane
    producers={[]} visibleProducers={[{ id: 1 }]} allProducers={[{ id: 1 }]}
    legendRef={{ current: null }} mapRef={{ current: null }} onSearchThisArea={() => {}} {...props}
  />
);
const fill = (count) => {
  for (let n = 1; n <= count; n += 1) addRouteStop(routeStopFor(biz(n), null));
};
const names = () => screen.getAllByTestId("map-route-stop").map((row) => within(row).getByRole("link").firstChild.textContent);
const openDialog = () => fireEvent.click(screen.getByTestId("map-route-pill"));

beforeEach(() => {
  clearRoute();
  info.mockClear();
});
afterEach(() => act(() => clearRoute()));

describe("the Google Maps link", () => {
  const read = (href) => Object.fromEntries(new URL(href).searchParams);

  it("one stop: a destination, no waypoints, no start", () => {
    expect(read(routeNavLink([{ lat: 32.1, lng: 34.9 }]))).toEqual({ api: "1", destination: "32.1,34.9", travelmode: "driving" });
  });

  it("four stops: the last is the destination, the rest in order", () => {
    fill(4);
    const q = read(routeNavLink(getRouteStops()));
    expect(q.waypoints).toBe("32.1,34.9|32.2,34.9|32.3,34.9");
    expect(q.destination).toBe("32.4,34.9");
  });

  it("no stops: no link", () => {
    expect(routeNavLink([])).toBeNull();
  });
});

describe("which business can be a stop", () => {
  it("an approximate point (a private home) never can", () => {
    const { container } = ui(<VisitRouteTile producer={biz(1, { precision: "approximate" })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("a business with no point cannot", () => {
    const { container } = ui(<VisitRouteTile producer={{ id: "x", name: "בלי מקום", locations: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  // The API serves location rows with no id.
  const stand = { kind: "market_stand", label: "דוכן בשוק", city: "נתניה", lat: 32.3, lng: 34.8, precision: "exact" };

  it("the tapped pickup point is the stop, not the shop", () => {
    expect(routeStopFor(biz(1), stand)).toMatchObject({ place: "דוכן בשוק · נתניה", lat: 32.3 });
  });

  it("a shop and its market stand are two stops", () => {
    addRouteStop(routeStopFor(biz(1), null));
    ui(<VisitRouteTile producer={biz(1)} location={stand} />);
    fireEvent.click(screen.getByRole("button", { name: he.map.route.add }));
    expect(getRouteStops().map((s) => s.lat)).toEqual([32.1, 32.3]);
  });

  it("the list passes the tapped pin on", () => {
    ui(<MapCardList visibleProducers={[biz(1)]} cardRefs={{ current: new Map() }} activeProducerId="p1" selectedLocation={stand} />);
    fireEvent.click(screen.getByTestId("map-route-row"));
    expect(getRouteStops()[0].lat).toBe(32.3);
  });
});

describe("add and remove", () => {
  it("the tile adds, says so, and removes", () => {
    ui(<VisitRouteTile producer={biz(1)} />);
    fireEvent.click(screen.getByRole("button", { name: "הוספה למסלול" }));
    expect(getRouteStops()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: he.map.route.added }));
    expect(getRouteStops()).toHaveLength(0);
  });

  it("the phone's picked card carries it, for the tapped pin", () => {
    ui(<MobileSheetSelectedCard selectedProducer={biz(1)} selectedLocation={{ ...biz(1).locations[0], lat: 32.7 }} onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("map-route-tile"));
    expect(getRouteStops()[0].lat).toBe(32.7);
  });

  it("full: a tap explains and adds nothing", () => {
    fill(MAX_ROUTE_STOPS);
    ui(<VisitRouteTile producer={biz(9)} />);
    fireEvent.click(screen.getByTestId("map-route-tile"));
    expect(info).toHaveBeenCalledWith(he.map.route.full);
    expect(getRouteStops()).toHaveLength(MAX_ROUTE_STOPS);
  });

  it("the list offers it under the active row only", () => {
    const { rerender } = ui(<MapCardList visibleProducers={[biz(1), biz(2)]} cardRefs={{ current: new Map() }} activeProducerId={null} />);
    expect(screen.queryByTestId("map-route-row")).toBeNull();
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <MapCardList visibleProducers={[biz(1), biz(2)]} cardRefs={{ current: new Map() }} activeProducerId="p2" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("map-route-row"));
    expect(getRouteStops().map((s) => s.name)).toEqual(["עסק 2"]);
  });
});

describe("the pill and the list of stops", () => {
  it("0 stops: no pill", () => {
    ui(pane());
    expect(screen.queryByTestId("map-route-pill")).toBeNull();
  });

  it("1 stop, closed then open: no reorder, asks for more", () => {
    fill(1);
    ui(pane());
    expect(screen.getByTestId("map-route-pill")).toHaveTextContent("המסלול שלי · עצירה אחת");
    expect(screen.queryByRole("dialog")).toBeNull();
    openDialog();
    expect(screen.getByRole("dialog", { name: "המסלול שלי" })).toHaveTextContent(he.map.route.intro_one);
    expect(screen.queryByRole("button", { name: /להקדים/ })).toBeNull();
  });

  it("many stops, closed: the pill counts, beside the search-area pill", () => {
    fill(3);
    ui(pane({ mapMoved: true }));
    const pill = screen.getByTestId("map-route-pill");
    expect(pill).toHaveTextContent("3 עצירות");
    expect(screen.getByTestId("map-search-this-area")).toBeInTheDocument();
  });

  it("many stops, open: reorder changes the link", () => {
    fill(3);
    ui(pane());
    openDialog();
    fireEvent.click(screen.getByRole("button", { name: "להקדים את עסק 3 במסלול" }));
    expect(names()).toEqual(["עסק 1", "עסק 3", "עסק 2"]);
    expect(screen.getByTestId("map-route-google")).toHaveAttribute("href", expect.stringContaining("destination=32.2%2C34.9"));
    fireEvent.click(screen.getByRole("button", { name: "להקדים את עסק 1 במסלול" }));
    expect(names()[0]).toBe("עסק 1");
  });

  it("removing one keeps the dialog and moves focus to its title; the last one closes it", () => {
    fill(2);
    ui(pane());
    openDialog();
    fireEvent.click(screen.getByRole("button", { name: "להסיר את עסק 1 מהמסלול" }));
    expect(names()).toEqual(["עסק 2"]);
    expect(screen.getByRole("heading", { name: "המסלול שלי" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "להסיר את עסק 2 מהמסלול" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("map-route-pill")).toBeNull();
  });

  it("opening a business page closes the list and keeps the route", () => {
    fill(2);
    ui(pane());
    openDialog();
    const link = screen.getByRole("link", { name: /עסק 1/ });
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(getRouteStops()).toHaveLength(2);
  });

  it("clear empties the route and closes", () => {
    fill(4);
    ui(pane());
    openDialog();
    fireEvent.click(screen.getByTestId("map-route-clear"));
    expect(getRouteStops()).toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("nothing is kept in the browser's storage (the privacy page lists what is)", () => {
    fill(2);
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });
});
