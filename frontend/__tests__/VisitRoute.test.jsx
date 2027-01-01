/**
 * MEH-4784: a day of visits from the map. Real he.json, the real store, the
 * real link builder. States: (0 / 1 / many) × (dialog closed / open), and full.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { contractRow, uuidFor } from "./helpers/contract-row";

vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
const info = vi.fn();
vi.mock("@/lib/toast", () => ({ showToast: { info: (...a) => info(...a), success: vi.fn() } }));

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));

import MapPane from "@/app/[locale]/map/components/MapPane";
import MapCardList from "@/app/[locale]/map/components/MapCardList";
import MobileSheetSelectedCard from "@/app/[locale]/map/components/MobileSheetSelectedCard";
import VisitRouteDialog from "@/app/[locale]/map/components/VisitRouteDialog";
import { showReal } from "./helpers/real-dynamic";
import { VisitRouteTile, routeStopFor } from "@/app/[locale]/map/components/VisitRoute";
import { MAX_ROUTE_STOPS, ROUTE_STORAGE_KEY, ROUTE_TTL_MS, addRouteStop, clearRoute, getRouteStops } from "@/lib/visit-route";
import { ProducerDetailSchema } from "@/lib/schemas";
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
// eslint-disable-next-line no-restricted-syntax -- a test reading what the screen stored, nothing on screen
const storedRoute = () => localStorage.getItem(ROUTE_STORAGE_KEY);
const names = () => screen.getAllByTestId("map-route-stop").map((row) => within(row).getByRole("link").firstChild.textContent);
const openDialog = () => fireEvent.click(screen.getByTestId("map-route-pill"));

showReal({ VisitRouteDialog });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  clearRoute();
  info.mockClear();
  get.mockReset();
});
afterEach(() => {
  act(() => clearRoute());
  vi.useRealTimers();
});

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
    fireEvent.click(screen.getByTestId("map-route-tile"));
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
    expect(info).toHaveBeenCalledWith(he.map.route.full, { action: { label: he.map.route.title, onClick: expect.any(Function) } });
    expect(getRouteStops()).toHaveLength(MAX_ROUTE_STOPS);
  });

  it("the list offers it under the active row only", () => {
    const { rerender } = ui(<MapCardList visibleProducers={[biz(1), biz(2)]} cardRefs={{ current: new Map() }} activeProducerId={null} />);
    expect(screen.queryByTestId("map-route-tile")).toBeNull();
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <MapCardList visibleProducers={[biz(1), biz(2)]} cardRefs={{ current: new Map() }} activeProducerId="p2" />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("map-route-tile"));
    expect(getRouteStops().map((s) => s.name)).toEqual(["עסק 2"]);
  });
});

describe("the picked row in the list", () => {
  /** @param {object} props */
  const list = (props) => ui(<MapCardList visibleProducers={[biz(1), biz(2)]} cardRefs={{ current: new Map() }} activeProducerId="p1" {...props} />);

  it("the computer's list opens the phone card's own row of actions", () => {
    const { unmount: closePhone } = ui(<MobileSheetSelectedCard selectedProducer={biz(1)} selectedLocation={null} onClose={() => {}} />);
    const row = () => screen.getByTestId("map-picked-actions").textContent;
    const onPhone = row();
    closePhone();
    list();
    expect(onPhone).toContain(he.map.route.add);
    expect(row()).toBe(onPhone);
  });

  it("the X closes the pick, and so does Escape", () => {
    const onClosePicked = vi.fn();
    list({ onClosePicked });
    const close = screen.getByRole("button", { name: he.common.aria.close });
    fireEvent.click(close);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClosePicked).toHaveBeenCalledTimes(2);
  });

  it("names the tapped branch, and nothing when the pick came from the list", () => {
    const branch = list({ selectedLocation: { ...biz(1).locations[0], label: "דוכן בשוק" } });
    expect(screen.getByTestId("map-selected-card-location")).toHaveTextContent("דוכן בשוק");
    branch.unmount();
    list();
    expect(screen.queryByTestId("map-selected-card-location")).toBeNull();
  });

  it("the phone's sheet leaves the actions to the picked card", () => {
    list({ pickedPanel: false });
    expect(screen.queryByTestId("map-picked-actions")).toBeNull();
  });

  it("hovered and picked: the card's own frame only; hovered alone: the ring", () => {
    const picked = list({ hoveredProducerId: "p1" });
    expect(picked.container.querySelector("#card-p1")).not.toHaveClass("ring-2");
    picked.unmount();
    expect(list({ hoveredProducerId: "p2" }).container.querySelector("#card-p2")).toHaveClass("ring-2");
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
});

describe("the hours of a stop", () => {
  const line = (producer, location = null) => {
    addRouteStop(routeStopFor(producer, location));
    ui(pane());
    openDialog();
    return screen.getByTestId("map-route-hours").textContent;
  };
  const hours = "Sun-Thu 09:00-17:00, Fri 08:00-13:00";

  it("the whole week, not only today", () => {
    expect(line(biz(1, { is_primary: true, opening_hours: hours }))).toBe("ראשון–חמישי 9:00–17:00 · שישי 8:00–13:00");
  });
  it("hours no grammar reads show as the owner typed them", () => {
    expect(line(biz(1, { is_primary: true, opening_hours: "בימי שישי בבוקר" }))).toBe("בימי שישי בבוקר");
  });
  it("a market stand shows its own hours, not the shop's", () => {
    const stand = { kind: "market_stand", label: "דוכן", lat: 32.3, lng: 34.8, precision: "exact", opening_hours: "Fri 08:00-14:00" };
    expect(line(biz(1, { is_primary: true, opening_hours: hours }), stand)).toBe("שישי 8:00–14:00");
  });
  it("on vacation: that, and not the usual hours", () => {
    expect(line({ ...biz(1, { is_primary: true, opening_hours: hours }), availability_state: "on_vacation" })).toBe("סגור זמנית");
  });
  it.each([
    [null, "ביקור בתיאום מראש"],
    ["Sun-Fri 07:30-14:00", "ביקור בתיאום מראש · ראשון–שישי 7:30–14:00"],
  ])("by arrangement, hours %s", (opening_hours, text) => {
    expect(line({ ...biz(1), has_physical_location: true, by_arrangement: true, opening_hours })).toBe(text);
  });
  it("on vacation with a return date: the date", () => {
    expect(line({ ...biz(1), availability_state: "on_vacation", vacation_until: "2027-01-05" })).toContain("5 בינואר");
  });
  it("not open yet: the opening date", () => {
    expect(line({ ...biz(1, { is_primary: true, opening_hours: hours }), opening_date: "2027-02-01" })).toContain("1 בפברואר");
  });
  it.each([["Fri 08:00-12:00", "שישי 8:00–12:00"], [null, he.map.route.no_hours]])("a second branch, own hours %s: never the main one's", (own, text) => {
    const branch = { kind: "branch", lat: 32.7, lng: 35, precision: "exact", is_primary: false, opening_hours: own };
    expect(line(biz(1, { is_primary: true, opening_hours: hours }), branch)).toBe(text);
  });
  it("hours past midnight keep the day that has them", () => {
    expect(line(biz(1, { is_primary: true, opening_hours: "Sun-Thu 09:00-17:00, Sat 20:00-01:00" }))).toContain("Sat 20:00-01:00");
  });
  it("a pickup point with days and no hours: no line, not «no hours»", () => {
    addRouteStop(routeStopFor(biz(1), { kind: "pickup", lat: 32.3, lng: 34.8, precision: "exact", pickup_days: ["tue"] }));
    ui(pane());
    openDialog();
    expect(screen.queryByTestId("map-route-hours")).toBeNull();
  });
  it("no hours on the page: says so", () => {
    expect(line(biz(1))).toBe(he.map.route.no_hours);
  });
});

describe("the route kept in the browser", () => {
  const id = uuidFor(1);
  const loc = { kind: "branch", label: null, city: "חדרה", lat: 32.1, lng: 34.9, precision: "exact", is_primary: true, opening_hours: "Fri 08:00-14:00" };
  const served = (extra = {}) => ({ data: contractRow(ProducerDetailSchema, { id, name: "שם חדש", city: "חדרה", locations: [loc], ...extra }) });
  const saved = (stop = {}, savedAt = Date.now()) => localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify({
    savedAt,
    stops: [{ key: `${id}:32.1,34.9`, producerId: id, main: true, name: "שם ישן", place: "חדרה", lat: 32.1, lng: 34.9, path: "/old", ...stop }],
  }));

  it("is written on every change, without the hours, and removed when cleared", () => {
    fill(2);
    const { stops } = JSON.parse(storedRoute());
    expect(stops.map((s) => s.name)).toEqual(["עסק 1", "עסק 2"]);
    expect(stops[0]).not.toHaveProperty("live");
    clearRoute();
    expect(storedRoute()).toBeNull();
  });

  it("comes back, and the server's name and hours replace the old ones", async () => {
    saved();
    get.mockResolvedValue(served());
    ui(pane());
    expect(screen.getByTestId("map-route-pill")).toHaveTextContent("עצירה אחת");
    openDialog();
    expect(await screen.findByTestId("map-route-hours")).toHaveTextContent("שישי 8:00–14:00");
    expect(names()).toEqual(["שם חדש"]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("a business that left the site leaves the route, with a message", async () => {
    saved();
    get.mockRejectedValue({ response: { status: 404 } });
    ui(pane());
    await waitFor(() => expect(info).toHaveBeenCalledWith("הסרנו את שם ישן מהמסלול שלכם, כי כבר אין באתר כתובת מדויקת לנסיעה אליו."));
    expect(getRouteStops()).toEqual([]);
    expect(storedRoute()).toBeNull();
  });

  it("the phone and the desktop map together: one read, one message", async () => {
    saved();
    get.mockRejectedValue({ response: { status: 404 } });
    ui(<>{pane()}{pane()}</>);
    await waitFor(() => expect(getRouteStops()).toEqual([]));
    expect(get).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it("an address now shown only roughly leaves the route", async () => {
    saved();
    get.mockResolvedValue(served({ locations: [{ ...loc, precision: "approximate" }] }));
    ui(pane());
    await waitFor(() => expect(getRouteStops()).toEqual([]));
  });

  it("a business that moved is followed; a stand that closed is not swapped for the shop", async () => {
    saved({ lat: 31.5, key: `${id}:31.5,34.9` });
    get.mockResolvedValue(served());
    const { unmount } = ui(pane());
    await waitFor(() => expect(getRouteStops()[0].lat).toBe(32.1));
    unmount();
    saved({ lat: 31.5, key: `${id}:31.5,34.9`, main: false });
    ui(pane());
    await waitFor(() => expect(getRouteStops()).toEqual([]));
  });

  it("a failed read keeps the stop and shows no hours", async () => {
    saved();
    get.mockRejectedValue({ response: { status: 500 } });
    ui(pane());
    openDialog();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    await expect(get.mock.results[0].value).rejects.toBeTruthy();
    expect(names()).toEqual(["שם ישן"]);
    expect(screen.queryByTestId("map-route-hours")).toBeNull();
    expect(info).not.toHaveBeenCalled();
  });

  it("a change in another tab shows here", () => {
    fill(1);
    ui(pane());
    get.mockResolvedValue({ data: {} });
    saved();
    act(() => { window.dispatchEvent(new Event("storage")); });
    openDialog();
    expect(names()).toEqual(["שם ישן"]);
  });

  it.each([
    ["too old", () => saved({}, Date.now() - ROUTE_TTL_MS - 1)],
    ["broken text", () => localStorage.setItem(ROUTE_STORAGE_KEY, "{")],
    ["a link to another site", () => saved({ path: "//evil.example" })],
    ["no coordinates", () => saved({ lat: null })],
  ])("%s: no route", (_, write) => {
    write();
    expect(getRouteStops()).toEqual([]);
    expect(storedRoute()).toBeNull();
  });

  it("storage that throws: the route still works until a reload", () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    fill(2);
    expect(getRouteStops()).toHaveLength(2);
    set.mockRestore();
  });
});
