/**
 * MEH-2932 (C18) — an owner who has already saved her selling points picks one
 * for an event instead of retyping the address and the town.
 *
 * The matrix the card and CLAUDE.md's 5-state rule ask for is (0 / 1 / many)
 * saved locations × (a saved one chosen / «כתובת אחרת» chosen). Counting the
 * two lists separately looks like coverage and leaves a cell with no test
 * (MEH-1583), so every cell below is named after the input it covers.
 *
 * The zero cell is the load-bearing one: a business with no saved locations
 * must see exactly today's form, with no picker and no empty-list furniture.
 *
 * MEH-4467: with saved points the list is folded to the one picked, and the
 * address fields show only for «כתובת אחרת». So the matrix gains an axis, the
 * list closed / open, and a pick is read from the closed row and the payload.
 *
 * REUSES: __tests__/EventFormImageAccessibility.test.jsx (harness shape).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EventForm from "@/components/EventForm";
import { setTime } from "./helpers/time-of-day";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => (
    // A whole town is «known», as CitySearch reports a town from its list.
    <input id={id} value={value || ""} onChange={(e) => onChange(e.target.value, { known: e.target.value.length > 2 })} />
  ),
}));
vi.mock("@/components/AddressSearch", async () => {
  const { default: Button } = await vi.importActual("@/components/ui/Button");
  return {
    default: ({ id, value, onChange, onSelect }) => (
      <>
        <input id={id} value={value || ""} onChange={(e) => onChange(e.target.value)} />
        <Button onClick={() => onSelect({ street: "הגפן 3", lat: 32.1, lng: 34.8 })}>suggestion</Button>
        <Button onClick={() => onSelect({ lat: 32.2, lng: 34.9 })}>nameless suggestion</Button>
      </>
    ),
  };
});

const FARM = {
  id: "11111111-1111-1111-1111-111111111111",
  kind: "farm",
  label: "החווה",
  city: "זכרון יעקב",
  address: "הרצל 1",
  lat: 32.57,
  lng: 34.95,
  is_primary: true,
};
const STALL = {
  id: "22222222-2222-2222-2222-222222222222",
  kind: "market",
  label: "הדוכן בשוק",
  city: "חיפה",
  address: "הנמל 5",
  lat: null,
  lng: null,
  is_primary: false,
};

function mockLocations(rows) {
  api.get.mockImplementation((url) =>
    url === "/producers/me/locations"
      ? Promise.resolve({ data: rows })
      : Promise.resolve({ data: {} }),
  );
}

function renderForm(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EventForm {...props} />
    </NextIntlClientProvider>,
  );
}

const picker = () => screen.queryByTestId("event-saved-locations");
const row = () => document.getElementById("event-place");
/** Opens the list of saved points (closed until asked). */
async function openPicker() {
  await waitFor(() => expect(picker()).toBeTruthy());
  fireEvent.click(row());
  expect(row()).toHaveAttribute("aria-expanded", "true");
}
/** Everything the form asks for besides the place. */
function fillRest(title) {
  fireEvent.change(document.getElementById("title"), { target: { value: title } });
  pickDate(document.getElementById("event_date"), "2026-12-07");
  setTime(document.getElementById("event_time").closest("[data-time-value]"), "09:30");
  fireEvent.change(document.getElementById("category"), { target: { value: "שוק" } });
}
const addressInput = () => document.getElementById("location");
const cityInput = () => document.getElementById("city");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("MEH-2932 · count axis", () => {
  it("0 saved locations — no picker at all, and the form is exactly today's", async () => {
    mockLocations([]);
    renderForm();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/locations"));
    // Not "an empty picker": no furniture, no «כתובת אחרת» with nothing to be
    // other THAN. The two fields she has always had are still there.
    expect(picker()).toBeNull();
    expect(addressInput()).toBeTruthy();
    expect(cityInput()).toBeTruthy();
  });

  it("1 saved location — it is offered, beside «כתובת אחרת»", async () => {
    mockLocations([FARM]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(screen.getByTestId(`event-saved-location-${FARM.id}`)).toBeTruthy();
    expect(screen.getByTestId("event-saved-location-other")).toBeTruthy();
  });

  it("many saved locations — every one is offered, beside «כתובת אחרת»", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(screen.getByTestId(`event-saved-location-${FARM.id}`)).toBeTruthy();
    expect(screen.getByTestId(`event-saved-location-${STALL.id}`)).toBeTruthy();
    expect(screen.getByTestId("event-saved-location-other")).toBeTruthy();
    await openPicker();
    // Derived, not stated: one radio per row plus exactly one «other».
    // Scoped to the picker — the form has other radio groups
    // (registration_method), and an unscoped count would be measuring them.
    expect(within(picker()).getAllByRole("radio")).toHaveLength(3);
  });

  it("a failed read leaves the form as it is — the picker is an addition, not a gate", async () => {
    api.get.mockImplementation((url) =>
      url === "/producers/me/locations"
        ? Promise.reject(new Error("boom"))
        : Promise.resolve({ data: {} }),
    );
    renderForm();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/locations"));
    expect(picker()).toBeNull();
    expect(addressInput()).toBeTruthy();
  });

  it("a failed read says so, and «נסו שוב» brings the points and takes the line away", async () => {
    let up = false;
    api.get.mockImplementation((url) => {
      if (url !== "/producers/me/locations") return Promise.resolve({ data: {} });
      return up ? Promise.resolve({ data: [FARM, STALL] }) : Promise.reject(new Error("boom"));
    });
    renderForm();
    const line = await screen.findByTestId("event-locations-error");
    expect(line).toHaveTextContent(he.settings.locations.load_failed);
    up = true;
    fireEvent.click(within(line).getByRole("button"));
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(screen.queryByTestId("event-locations-error")).toBeNull();
  });
});

describe("MEH-2932 · selection axis", () => {
  it("choosing a saved location fills the address, the town and the coordinates", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    // What will be published is read on the row; there is no second copy in fields.
    await waitFor(() => expect(row()).toHaveTextContent("החווה"));
    expect(row()).toHaveTextContent("הרצל 1, זכרון יעקב");
    expect(addressInput()).toBeNull();
    expect(cityInput()).toBeNull();
  });

  it("choosing a location with no coordinates clears the previous ones", async () => {
    // The cell a "just fill the fields" implementation gets wrong: picking the
    // farm and then the stall must not leave the FARM's pin on the event.
    // Asserted on what the server is actually sent, not on a data- attribute
    // added for the test to read — the payload is the thing that matters, and
    // a hook exposed only to tests proves only that the hook was set.
    mockLocations([FARM, STALL]);
    api.post.mockResolvedValue({ data: { id: 3 } });
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    await waitFor(() => expect(row()).toHaveTextContent("הרצל 1"));
    fireEvent.click(screen.getByTestId(`event-saved-location-${STALL.id}`));
    await waitFor(() => expect(row()).toHaveTextContent("הנמל 5"));
    expect(screen.getByTestId(`event-saved-location-${STALL.id}`).checked).toBe(true);

    fillRest("שוק גלם");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith(
      "/events",
      expect.objectContaining({ location: "הנמל 5", city: "חיפה", lat: null, lng: null }),
      expect.anything(),
    );
  });

  it("control — a location WITH coordinates sends them", async () => {
    // Without this, the cell above is satisfied by an implementation that never
    // sends coordinates at all.
    mockLocations([FARM, STALL]);
    api.post.mockResolvedValue({ data: { id: 4 } });
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    await waitFor(() => expect(row()).toHaveTextContent("הרצל 1"));

    fillRest("שוק גלם");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith(
      "/events",
      expect.objectContaining({ location: "הרצל 1", city: "זכרון יעקב", lat: 32.57, lng: 34.95 }),
      expect.anything(),
    );
  });

  it("«כתובת אחרת» keeps the address of the point she started from, ready to edit", async () => {
    mockLocations([FARM]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    fireEvent.click(screen.getByTestId("event-saved-location-other"));
    expect(addressInput().value).toBe("הרצל 1");
    expect(cityInput().value).toBe("זכרון יעקב");
    fireEvent.change(addressInput(), { target: { value: "אצלי בחצר" } });
    expect(addressInput().value).toBe("אצלי בחצר");
    expect(screen.getByTestId("event-saved-location-other").checked).toBe(true);
  });

  it("points that load after she started typing do not hide what she typed", async () => {
    /** @type {(v: any) => void} */
    let arrive = () => {};
    api.get.mockImplementation((url) =>
      url === "/producers/me/locations"
        ? new Promise((resolve) => (arrive = resolve))
        : Promise.resolve({ data: {} }),
    );
    renderForm();
    fireEvent.change(addressInput(), { target: { value: "מקום אחר לגמרי" } });
    arrive({ data: [FARM] });
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(addressInput().value).toBe("מקום אחר לגמרי");
    expect(screen.getByTestId("event-saved-location-other").checked).toBe(true);
  });

  it("editing an event that has a place shows that place, never a closed «pick one»", async () => {
    mockLocations([FARM]);
    renderForm({ mode: "edit", initial: { id: "e1", title: "קיים", event_date: "2026-12-01", city: "חיפה", location: "הנמל 5" } });
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(addressInput().value).toBe("הנמל 5");
    expect(cityInput().value).toBe("חיפה");
    expect(row()).toHaveTextContent(he.sweep_tail.event_new.saved_location_other);
  });

  it("a picked point with no town still asks for the town", async () => {
    mockLocations([{ ...FARM, city: null }]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    await waitFor(() => expect(cityInput()).toBeTruthy());
  });

  it("typing the town of a point that has none makes it an address of her own", async () => {
    mockLocations([{ ...FARM, city: null }]);
    renderForm();
    await openPicker();
    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    fireEvent.change(cityInput(), { target: { value: "חיפה" } });
    expect(screen.getByTestId("event-saved-location-other").checked).toBe(true);
    expect(cityInput().value).toBe("חיפה");
    expect(addressInput().value).toBe("הרצל 1");
  });

  it("an address suggestion sends its street and pin, and one with no name keeps what she typed", async () => {
    mockLocations([]);
    api.post.mockResolvedValue({ data: { id: 6 } });
    renderForm();
    fillRest("שוק גלם");
    fireEvent.change(cityInput(), { target: { value: "חיפה" } });
    fireEvent.click(screen.getByText("suggestion"));
    expect(addressInput().value).toBe("הגפן 3");
    fireEvent.click(screen.getByText("nameless suggestion"));
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/events", expect.objectContaining({ location: "הגפן 3", city: "חיפה", lat: 32.2, lng: 34.9 }), expect.anything());
  });

  // MEH-4467 (R1): the pin belongs to the suggestion; a typed address or
  // another town is another place.
  it.each([
    ["the address is retyped", () => fireEvent.change(addressInput(), { target: { value: "הגפן 30" } })],
    ["the town is changed", () => fireEvent.change(cityInput(), { target: { value: "עכו" } })],
  ])("a picked pin is not sent once %s", async (_what, retype) => {
    mockLocations([]);
    api.post.mockResolvedValue({ data: { id: 7 } });
    renderForm();
    fillRest("שוק גלם");
    fireEvent.change(cityInput(), { target: { value: "חיפה" } });
    fireEvent.click(screen.getByText("suggestion"));
    retype();
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/events", expect.objectContaining({ lat: null, lng: null }), expect.anything());
  });

  // The pin stays when the town is only filled in, not changed.
  it("a pin set before the town was filled in is sent with it", async () => {
    mockLocations([]);
    api.post.mockResolvedValue({ data: { id: 8 } });
    renderForm();
    fillRest("שוק גלם");
    fireEvent.click(screen.getByText("suggestion"));
    fireEvent.change(cityInput(), { target: { value: "ח" } });
    fireEvent.change(cityInput(), { target: { value: "חיפה" } });
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/events", expect.objectContaining({ city: "חיפה", lat: 32.1, lng: 34.8 }), expect.anything());
  });

  it("a saved point with a pin and no town keeps its pin when the town is typed", async () => {
    mockLocations([{ ...FARM, city: null }]);
    api.post.mockResolvedValue({ data: { id: 9 } });
    renderForm();
    fillRest("שוק גלם");
    await openPicker();
    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post).toHaveBeenCalledWith("/events", expect.objectContaining({ lat: FARM.lat, lng: FARM.lng }), expect.anything());
  });

  it("nothing is pre-selected — the seller chooses, the form does not choose for her", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await openPicker();
    expect(within(picker()).getAllByRole("radio").filter((r) => r.checked)).toHaveLength(0);
    expect(row()).toHaveTextContent(he.sweep_tail.event_new.saved_location_placeholder);
    expect(addressInput()).toBeNull();
  });
});

describe("MEH-4467 · the folded list", () => {
  it("is closed until asked, and a tap on a point closes it and keeps the focus on the row", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(within(picker()).queryAllByRole("radio")).toHaveLength(0);
    await openPicker();
    const farm = screen.getByTestId(`event-saved-location-${FARM.id}`);
    fireEvent.pointerDown(farm);
    fireEvent.click(farm);
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(row()).toHaveFocus();
  });

  it("an arrow-key pick leaves it open, so she can go on through the options", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await openPicker();
    const farm = screen.getByTestId(`event-saved-location-${FARM.id}`);
    fireEvent.pointerDown(farm); // an earlier tap must not decide for the keys
    fireEvent.keyDown(farm, { key: "ArrowDown" });
    fireEvent.click(farm); // what a browser fires on the radio an arrow lands on
    expect(farm.checked).toBe(true);
    expect(row()).toHaveAttribute("aria-expanded", "true");
  });

  it("publishing with no place picked opens the list, says so and focuses the row", async () => {
    mockLocations([FARM, STALL]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    fillRest("שוק גלם");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));

    expect(await screen.findByText(he.sweep_tail.event_new.error_place_required)).toBeInTheDocument();
    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(row()).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
    // Picking one answers it.
    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    expect(screen.queryByText(he.sweep_tail.event_new.error_place_required)).toBeNull();
  });

  it("a point saved without a town answers it too: the town field opens clean", async () => {
    mockLocations([{ ...FARM, city: null }]);
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());
    fillRest("שוק גלם");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));
    expect(await screen.findByText(he.sweep_tail.event_new.error_place_required)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId(`event-saved-location-${FARM.id}`));
    expect(cityInput()).toBeTruthy();
    expect(screen.queryByText(he.sweep_tail.event_new.error_place_required)).toBeNull();
  });
});

describe("MEH-4423 · an «משוער» saved point lends the event its name and town only", () => {
  const HOME = {
    id: "33333333-3333-3333-3333-333333333333",
    kind: "branch",
    label: "המטבח של דנה",
    city: "קריית טבעון",
    address: "האלונים 12",
    lat: 32.7234,
    lng: 35.1271,
    is_primary: true,
    location_precision: "approximate",
  };

  it("never copies the street or the exact pin of a private address into the event", async () => {
    mockLocations([HOME, FARM]);
    api.post.mockResolvedValue({ data: { id: 5 } });
    renderForm();
    await waitFor(() => expect(picker()).toBeTruthy());

    fireEvent.click(screen.getByTestId(`event-saved-location-${HOME.id}`));
    await waitFor(() => expect(row()).toHaveTextContent("המטבח של דנה"));
    expect(row()).toHaveTextContent("קריית טבעון");
    expect(row()).not.toHaveTextContent("האלונים"); // the row shows what will be published

    fillRest("סדנת לחם");
    fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const body = api.post.mock.calls[0][1];
    expect(body).toEqual(expect.objectContaining({ location: "המטבח של דנה", lat: null, lng: null }));
    expect(JSON.stringify(body)).not.toContain("האלונים");
  });
});
