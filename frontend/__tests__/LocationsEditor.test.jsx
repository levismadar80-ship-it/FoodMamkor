import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import LocationsEditor from "@/components/dashboard/edit/LocationsEditor";
import { registerApiErrorResolver } from "@/lib/errors";
import { confirmAsked } from "./helpers/ask-first";

// MEH-1421 (MEH-1388 chunk 4a): owner location CRUD editor. Verifies the
// Rule-19 safeParse gate (an out-of-bounds coord toasts + never POSTs) and the
// happy-path create.
// MEH-1936: the city/address fields became CitySearch + AddressSearch, so the
// form now legitimately fetches GET /cities as well. Two consequences the
// fixtures below absorb — see the api mock note.

const LOCATIONS_URL = "/producers/me/locations";

// MEH-1936 — the api mock is URL-AWARE, and that is load-bearing rather than
// tidiness. It used to answer every GET with the same body, which was harmless
// while the form fetched nothing: after this ticket a `mockResolvedValue` of
// location ROWS was also served to `GET /cities`, and CitySearch spreads that
// response into a string sort — `a.localeCompare is not a function`, a crash
// caused entirely by a fixture that cannot happen against the real API.
// Routing by URL also lets the create test count calls to the endpoint it
// actually means, instead of every GET the tree happens to make.
const apiMock = vi.hoisted(() => {
  const state = { locations: [], windows: [], center: null };
  return {
    state,
    get: vi.fn((url) => {
      if (url === "/cities/center") return Promise.resolve({ data: { center: state.center } }); // MEH-2944
      if (url === "/cities") return Promise.resolve({ data: [] });
      if (url === "/producers/me/order-windows") return Promise.resolve({ data: { windows: state.windows } });
      return Promise.resolve({ data: state.locations });
    }),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
    delete: vi.fn(() => Promise.resolve({})),
  };
});
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

vi.mock("next-intl", () => ({
  // MEH-1940: the mock now echoes interpolation values, because the same-town
  // message is chosen by param SHAPE (labelled / unlabelled / 2+) and a mock
  // that dropped the values would render all three branches identically —
  // a test that cannot tell apart the thing it exists to check.
  useTranslations: (scope) => (key, values) => {
    const base = scope ? `${scope}.${key}` : key;
    if (!values) return base;
    const parts = Object.entries(values).map(([k, v]) => `${k}=${v}`);
    return `${base}(${parts.join(",")})`;
  },
}));

// MEH-1936 — AddressSearch is stubbed so a test can drive BOTH paths
// deterministically: free typing (onChange only, no coordinates) and picking a
// suggestion (onSelect with a full payload). The real component's debounce and
// provider handling are its own concern; what is under test here is what
// LocationsEditor does with the contract at AddressSearch.jsx:39.
// REUSES: __tests__/RegisterProducerClient-01.test.jsx:103-128 — same stub shape.
vi.mock("@/components/AddressSearch", () => ({
  default: ({ value, onChange, onSelect, inputTestId, id, placeholder }) => (
    <div>
      <input
        id={id}
        data-testid={inputTestId}
        placeholder={placeholder}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        data-testid="address-pick"
        onClick={() =>
          onSelect({
            street: "דרך שרה",
            city: "זכרון יעקב",
            displayName: "דרך שרה, זכרון יעקב",
            lat: 32.5731,
            lng: 34.9512,
          })
        }
      >
        pick
      </button>
    </div>
  ),
}));

// The confirmation map is Leaflet, which wants a real layout box. Only its
// props matter to this file — that it is handed the picked point, at the
// street-level zoom, with navigation off.
vi.mock("next/dynamic", () => ({
  default: () =>
    function MiniMapStub({ lat, lng, zoom, showNavigation, draggableMarker, onMarkerDragEnd }) {
      const [mountedAt] = useState(`${lat},${lng}`);
      return (
        <div
          data-testid="mini-map"
          data-mounted-at={mountedAt}
          onDragEnd={draggableMarker ? () => onMarkerDragEnd({ lat: 32.1234567, lng: 34.7654321 }) : undefined}
          data-lat={String(lat)}
          data-lng={String(lng)}
          data-zoom={String(zoom)}
          data-nav={String(showNavigation)}
        />
      );
    },
}));

beforeEach(() => {
  apiMock.state.locations = [];
  apiMock.state.center = null;
  apiMock.get.mockClear();
  apiMock.post.mockClear();
  // MEH-1940: `delete` and `toast.error` were previously never reset, so the
  // new "no bottom toast" assertions would have depended on execution order —
  // green only because nothing earlier in the file happened to error.
  apiMock.delete.mockClear();
  toastMock.info.mockClear();
  toastMock.error.mockClear();
});

// CitySearch takes no testid prop (and is REUSE-only for this ticket), but it
// renders a real <label htmlFor> — so the accessible name is the handle, which
// is the better locator anyway.
const cityInput = () => screen.getByLabelText("settings.locations.form.city_label");

const locationGets = () =>
  apiMock.get.mock.calls.filter(([url]) => url === LOCATIONS_URL).length;

async function openAddForm() {
  render(<LocationsEditor />);
  // Empty-state CTA opens the add form.
  await screen.findByText("settings.locations.empty_cta");
  fireEvent.click(screen.getByText("settings.locations.empty_cta"));
  await screen.findByTestId("location-form");
}

async function openEditForm(row) {
  apiMock.state.locations = [row];
  render(<LocationsEditor />);
  await screen.findByLabelText("settings.locations.edit_aria");
  fireEvent.click(screen.getByLabelText("settings.locations.edit_aria"));
  await screen.findByTestId("location-form");
}

const precisionButtons = () => screen.getByTestId("location-precision");
const precision = () => within(precisionButtons()).queryByRole("radio", { checked: true })?.dataset.value;
const pickPrecision = (value) =>
  fireEvent.click(within(precisionButtons()).getAllByRole("radio").find((el) => el.dataset.value === value));

describe("LocationsEditor (MEH-1421)", () => {
  it("renders the empty state when there are no locations", async () => {
    render(<LocationsEditor />);
    expect(await screen.findByText("settings.locations.empty_title")).toBeTruthy();
    expect(apiMock.get).toHaveBeenCalledWith(LOCATIONS_URL);
  });

  it("blocks an out-of-bounds coordinate before POSTing (Rule 19 safeParse)", async () => {
    await openAddForm();
    fireEvent.change(screen.getByTestId("location-lat"), { target: { value: "200" } });
    fireEvent.click(screen.getByTestId("location-save"));

    // MEH-1940: the Rule-19 message moved out of the bottom toast and into the
    // form, same as the server-side save error. Asserting the destination, not
    // merely that "something was reported".
    await screen.findByTestId("location-form-error");
    expect(toastMock.info).not.toHaveBeenCalled();
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("POSTs a valid location and reloads the list", async () => {
    await openAddForm();
    // A name is enough: the town and the address may stay empty.
    fireEvent.change(screen.getByLabelText("settings.locations.form.label_label"), { target: { value: "הסניף בצפון" } });
    fireEvent.click(screen.getByTestId("location-save"));

    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ kind: "branch", is_primary: false }),
      ),
    );
    // One initial fetch + one reload after the successful create. Counted on
    // the locations endpoint alone: CitySearch's GET /cities is a third call
    // that has nothing to do with what this assertion is about.
    await waitFor(() => expect(locationGets()).toBe(2));
    // The form is gone, so a toast is what says it was saved.
    expect(toastMock.success).toHaveBeenCalledWith("dashboard.producer.location.saved");
  });

  it("a location with nothing written in it is not sent (it went up as «סניף» alone)", async () => {
    await openAddForm();
    fireEvent.click(screen.getByTestId("location-save"));
    expect(await screen.findByTestId("location-form-error")).toHaveTextContent("validation.city_required");
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("MEH-4467: a name that is too long is refused in Hebrew, not in Zod's English", async () => {
    registerApiErrorResolver((code, params) => `${code} ${params.max}`);
    try {
      await openAddForm();
      fireEvent.change(screen.getByLabelText("settings.locations.form.label_label"), { target: { value: "ס".repeat(201) } });
      fireEvent.click(screen.getByTestId("location-save"));
      expect((await screen.findByTestId("location-form-error")).textContent).toBe("text_too_long 200");
      expect(apiMock.post).not.toHaveBeenCalled();
    } finally {
      registerApiErrorResolver(undefined);
    }
  });
});

// MEH-2937 (pilot «מיקום אחד» after adding a second): the edit page's summary
// counted the mount-time profile. The editor now reports its live list length.
describe("live count for the accordion summary (MEH-2937)", () => {
  it("reports the list on load and again after a create reloads the list", async () => {
    const onLocationsChange = vi.fn();
    const lastCount = () => onLocationsChange.mock.calls.at(-1)?.[0]?.length;
    apiMock.state.locations = [];
    render(<LocationsEditor onLocationsChange={onLocationsChange} />);
    await waitFor(() => expect(lastCount()).toBe(0));
    fireEvent.click(screen.getByText("settings.locations.empty_cta"));
    await screen.findByTestId("location-form");
    apiMock.state.locations = [{ id: 1, kind: "branch", is_primary: true }, { id: 2, kind: "branch", is_primary: false }];
    fireEvent.change(screen.getByLabelText("settings.locations.form.label_label"), { target: { value: "הסניף בצפון" } });
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(lastCount()).toBe(2));
  });
});

// MEH-1563: the coords disclosure is the only non-trivial logic in the
// field-guidance layer — a NEW location must not open on two unexplained
// numeric inputs, but editing a row that already carries coordinates must not
// hide a value the owner previously set.
describe("coords disclosure (MEH-1563)", () => {
  const detailsOf = () =>
    screen.getByTestId("location-coords-toggle").closest("details");

  it("starts closed on a new location", async () => {
    await openAddForm();
    expect(detailsOf().open).toBe(false);
    // The site's caret, not the browser's black triangle.
    expect(screen.getByTestId("location-coords-toggle").innerHTML).toContain("<svg");
  });

  it("starts open when the edited location already has coordinates", async () => {
    await openEditForm({ id: 5, kind: "branch", lat: 32.818, lng: 34.999 });
    expect(detailsOf().open).toBe(true);
  });
});

// MEH-1936 — the editor now geocodes through the same canonical components the
// register flow uses. What matters is what LocationsEditor does with the result:
// the point must reach the payload, a failure must stay nullable and unblocked,
// and precision must follow how the row was entered without ever overruling the
// owner.
describe("geocoding (MEH-1936)", () => {
  it("a picked address fills lat/lng and sends them in the payload", async () => {
    await openAddForm();
    fireEvent.click(screen.getByTestId("address-pick"));

    // Visible confirmation first — the owner's evidence that a point was taken.
    await screen.findByTestId("location-address-confirm");
    const map = screen.getByTestId("mini-map");
    expect(map.dataset.lat).toBe("32.5731");
    expect(map.dataset.lng).toBe("34.9512");
    expect(map.dataset.zoom).toBe("16");
    expect(map.dataset.nav).toBe("false");

    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({
          lat: 32.5731,
          lng: 34.9512,
          address: "דרך שרה",
          // The address may be a home: picking it does not publish the point.
          location_precision: "approximate",
        }),
      ),
    );
  });

  it("an address that never resolves stays nullable and still saves", async () => {
    await openAddForm();
    fireEvent.change(screen.getByTestId("location-address"), {
      target: { value: "רחוב שלא קיים 999" },
    });

    // The fallback line appears and the confirmation does not — the two states
    // are exclusive, so a green here cannot mean "both rendered".
    await screen.findByTestId("location-address-unresolved");
    expect(screen.queryByTestId("location-address-confirm")).not.toBeInTheDocument();

    // Critically: saving is NOT blocked. lat/lng stay null.
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ lat: null, lng: null, address: "רחוב שלא קיים 999" }),
      ),
    );
    expect(toastMock.info).not.toHaveBeenCalled();
    // MEH-1940: and nothing was reported in the form either — the old
    // toast-only assertion could not have caught an inline error appearing.
    expect(screen.queryByTestId("location-form-error")).toBeNull();
  });

  it("typing over a picked address retires the coordinates it belonged to", async () => {
    await openAddForm();
    fireEvent.click(screen.getByTestId("address-pick"));
    await screen.findByTestId("location-address-confirm");

    fireEvent.change(screen.getByTestId("location-address"), {
      target: { value: "משהו אחר לגמרי" },
    });

    // Stale coordinates surviving a rewritten address would put a confident pin
    // on the wrong place — worse than no pin. MEH-1808 found this on register.
    expect(screen.queryByTestId("location-address-confirm")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ lat: null, lng: null }),
      ),
    );
  });

});

// Both cases below came out of the local adversarial review rather than a
// failing run, which is exactly why they get tests: nothing else would have
// caught either, and both are states a real owner reaches.
describe("states the review found (MEH-1936)", () => {
  it("says nothing about a failed lookup before one could have run", async () => {
    await openAddForm();
    // AddressSearch's query floor is 3 characters — under it the provider has
    // not been asked, so claiming we couldn't find the address would be false.
    fireEvent.change(screen.getByTestId("location-address"), {
      target: { value: "דר" },
    });
    expect(
      screen.queryByTestId("location-address-unresolved"),
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId("location-address"), {
      target: { value: "דרך" },
    });
    expect(screen.getByTestId("location-address-unresolved")).toBeInTheDocument();
  });

  it("shows the map without a dangling caption when there is nothing to name", async () => {
    await openAddForm();
    // Hand-typed coordinates, no address and no town: the 0-item arm of the
    // confirmation. `confirmLabel` is empty, so the caption must not render —
    // the unguarded version printed "המיקום זוהה: " with a trailing colon.
    fireEvent.change(screen.getByTestId("location-lat"), { target: { value: "32.818" } });
    fireEvent.change(screen.getByTestId("location-lng"), { target: { value: "34.999" } });

    expect(screen.getByTestId("location-address-confirm")).toBeInTheDocument();
    expect(screen.getByTestId("mini-map")).toBeInTheDocument();
    expect(
      screen.queryByTestId("location-address-confirm-label"),
    ).not.toBeInTheDocument();
  });

  it("still captions the confirmation once there IS something to name", async () => {
    await openAddForm();
    fireEvent.click(screen.getByTestId("address-pick"));
    await screen.findByTestId("location-address-confirm-label");
    expect(screen.getByTestId("location-address-confirm-label").textContent).toContain(
      "settings.locations.form.address_confirmed",
    );
  });
});

// An address may be a home. A point is an area until the owner says «מדויק»
// herself, in a choice that is in view.
describe("a new point is an area until she chooses exact", () => {
  it("the choice is in view, and no way of giving the place turns it to exact", async () => {
    await openAddForm();
    expect(screen.getByTestId("location-details").contains(precisionButtons())).toBe(false);
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    expect(precision()).toBe("approximate");
    fireEvent.click(screen.getByTestId("address-pick"));
    expect(precision()).toBe("approximate");
  });

  it("her choice is what is saved, before or after the address", async () => {
    await openAddForm();
    pickPrecision("exact");
    fireEvent.click(screen.getByTestId("address-pick"));
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ lat: 32.5731, location_precision: "exact" }),
      ),
    );
  });

  it("opening an existing row does not rewrite its saved precision", async () => {
    await openEditForm({
      id: 7,
      kind: "branch",
      city: "חיפה",
      lat: 32.818,
      lng: 34.999,
      location_precision: "approximate",
    });
    expect(precision()).toBe("approximate");
  });

  it.each([
    ["approximate", "approximate"],
    ["exact", "exact"],
  ])("a picked address on a row saved as %s stays %s", async (saved, after) => {
    await openEditForm({ id: 7, kind: "branch", city: "חיפה", address: "הנמל 5", lat: 32.818, lng: 34.999, location_precision: saved });
    fireEvent.click(screen.getByTestId("address-pick"));
    expect(screen.getByTestId("location-lat")).toHaveValue("32.5731");
    expect(precision()).toBe(after);
  });
});

// MEH-213 bans free-text towns: `city` is CitySearch's canonical value, and the
// server's same-city-label invariant (producer_me.py:1412) compares it across
// the producer's rows. A geocoder string must therefore only ever fill a gap.
describe("city is never clobbered by the geocoder (MEH-1936)", () => {
  it("keeps the town the owner chose when a pick resolves a different one", async () => {
    await openAddForm();
    fireEvent.change(cityInput(), { target: { value: "תל אביב" } });
    fireEvent.click(screen.getByTestId("address-pick")); // resolves זכרון יעקב

    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ city: "תל אביב" }),
      ),
    );
  });
});

// MEH-1940 — the same-city 422 used to arrive as a bottom toast, in the strip
// already occupied by the cookie banner, the chat widget and the BottomNav:
// dimmed at 1440, clipped at 375, and gone on a timer while the owner was
// still looking at the field that caused it.
//
// These assert the DESTINATION and the PERSISTENCE, which is what changed. A
// test that only checked "the message text is somewhere on the page" would
// pass on both the toast and the inline version and could not tell them
// apart — which of the two it is IS the ticket.
describe("save errors render in the form, not in the bottom strip (MEH-1940)", () => {
  const SAME_CITY_422 = {
    response: {
      status: 422,
      data: {
        detail:
          "כבר יש לך מיקום ביישוב זכרון יעקב. תני למיקום החדש תווית שתבדיל ביניהם — למשל 'הדוכן בשוק' או 'החנות'.",
      },
    },
  };

  async function submitAndFail(rejection = SAME_CITY_422) {
    await openAddForm();
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    apiMock.post.mockRejectedValueOnce(rejection);
    fireEvent.click(screen.getByTestId("location-save"));
    return waitFor(() => screen.getByTestId("location-form-error"));
  }

  it("puts the server's message inside the form", async () => {
    const box = await submitAndFail();
    expect(box.textContent).toContain("כבר יש לך מיקום ביישוב זכרון יעקב");
    // Inside the form element — not a sibling floating at the page bottom.
    expect(screen.getByTestId("location-form").contains(box)).toBe(true);
  });

  it("does NOT also fire a bottom toast", async () => {
    await submitAndFail();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.info).not.toHaveBeenCalled();
  });

  it("is announced without stealing focus", async () => {
    const box = await submitAndFail();
    expect(box.getAttribute("role")).toBe("alert");
  });

  it("does not disappear on its own", async () => {
    // The toast auto-dismissed; this must not. Real elapsed time, because a
    // dismissal timer is exactly what is being ruled out — faking timers here
    // would hide the thing under test.
    const box = await submitAndFail();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByTestId("location-form-error")).toBe(box);
  });

  it("clears once she starts correcting it", async () => {
    await submitAndFail();
    fireEvent.change(screen.getByLabelText("settings.locations.form.label_label"), {
      target: { value: "הדוכן בשוק" },
    });
    await waitFor(() =>
      expect(screen.queryByTestId("location-form-error")).toBeNull(),
    );
  });

  it("falls back to the generic string when the server sends no detail", async () => {
    const box = await submitAndFail({ response: { status: 500, data: {} } });
    expect(box.textContent).toBe("settings.locations.errors.save_failed");
  });

  it("row actions keep the toast — there is no open form to put them in", async () => {
    apiMock.state.locations = [
      { id: "a1", kind: "branch", city: "חדרה", label: null, is_primary: true },
    ];
    render(<LocationsEditor />);
    await screen.findByRole("button", { name: /menu_aria/ });
    apiMock.delete.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    // Behind the ⋮ (29/12/2026), never one tap away in the row itself.
    expect(screen.queryByText("settings.locations.delete_aria")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /menu_aria/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "settings.locations.delete_aria" }));
    confirmAsked(apiMock.delete);

    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(screen.queryByTestId("location-form-error")).toBeNull();
  });
});

// MEH-1940 (copy rework) — the message is now rendered from messages/*.json,
// keyed on the backend's `code`, and describes the location she ALREADY has.
//
// The old copy invented label examples ('הדוכן בשוק', 'החנות'). Those are KIND
// names, in a form that already has a kind selector, so an owner copying one
// while kind=סניף writes contradictory data — and the label field's own
// placeholder already carried an example, so the same hint appeared twice.
//
// These assert the BRANCH SELECTION by param shape. A test that only checked
// "some message appeared" would pass on all three branches and on the old
// Hebrew string too.
describe("same-town error renders from code + params (MEH-1940)", () => {
  const CODE = "location_same_city_needs_label";

  const reject = (params) => ({
    response: {
      status: 422,
      data: {
        detail: {
          code: CODE,
          message: "כשיש שני מיקומים באותו יישוב יש להוסיף שם מזהה",
          params,
        },
      },
    },
  });

  async function submitAndFail(rejection) {
    await openAddForm();
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    apiMock.post.mockRejectedValueOnce(rejection);
    fireEvent.click(screen.getByTestId("location-save"));
    return waitFor(() => screen.getByTestId("location-form-error"));
  }

  it("names the existing location when it HAS a label", async () => {
    const box = await submitAndFail(
      reject({ city: "זכרון יעקב", existing_kind: "branch", existing_label: "החנות", existing_count: 1 }),
    );
    expect(box.textContent).toContain("errors.same_city.labelled(label=החנות,city=זכרון יעקב)");
    expect(box.textContent).not.toContain("same_city.unlabelled");
    expect(box.textContent).not.toContain("same_city.many");
  });

  it("names the KIND when the existing location has no label", async () => {
    const box = await submitAndFail(
      reject({ city: "זכרון יעקב", existing_kind: "branch", existing_label: null, existing_count: 1 }),
    );
    // Kind is translated in the frontend — the backend never sends Hebrew.
    expect(box.textContent).toContain(
      "errors.same_city.unlabelled(kind=settings.locations.kind.branch,city=זכרון יעקב)",
    );
    expect(box.textContent).not.toContain("same_city.labelled");
  });

  it("counts them when there is more than one", async () => {
    const box = await submitAndFail(
      reject({ city: "זכרון יעקב", existing_kind: "branch", existing_label: "החנות", existing_count: 2 }),
    );
    // The count branch wins even though a label is present.
    expect(box.textContent).toContain("errors.same_city.many(count=2,city=זכרון יעקב)");
    expect(box.textContent).not.toContain("same_city.labelled");
  });

  it("always states what to do, including the three-letter floor", async () => {
    const box = await submitAndFail(
      reject({ city: "זכרון יעקב", existing_kind: "pickup", existing_label: null, existing_count: 1 }),
    );
    expect(box.textContent).toContain("errors.same_city.action");
  });

  it("carries NO invented label examples", async () => {
    const box = await submitAndFail(
      reject({ city: "זכרון יעקב", existing_kind: "branch", existing_label: null, existing_count: 1 }),
    );
    for (const invented of ["הדוכן בשוק", "החנות"]) {
      expect(box.textContent).not.toContain(invented);
    }
  });

  it("degrades to the town-free sentence rather than throwing on an unknown kind", async () => {
    const box = await submitAndFail(
      reject({ city: null, existing_kind: "teleporter", existing_label: null, existing_count: 1 }),
    );
    expect(box.textContent).toContain("errors.same_city.generic");
  });

  it("falls back to the bare message string for a pre-code backend", async () => {
    // Transition safety: the same 422 in its old string shape must still render.
    const box = await submitAndFail({
      response: { status: 422, data: { detail: "כשיש שני מיקומים באותו יישוב יש להוסיף שם מזהה" } },
    });
    expect(box.textContent).toBe("כשיש שני מיקומים באותו יישוב יש להוסיף שם מזהה");
  });
});

// MEH-1943 chunk 1 — the two primary-location 422s now arrive as
// `{code, message, params}`. The editor must render its OWN key for the code
// (settings.locations.errors.<code>), not the server's `message`: the message
// is the same sentence today, so a test that only checked "Hebrew appeared"
// would pass on both the old string and the new object.
describe("primary-location errors render from code (MEH-1943)", () => {
  // REUSES: the submitAndFail helper of the in-form error block above (scoped there).
  async function submitAndFail(rejection) {
    await openAddForm();
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    apiMock.post.mockRejectedValueOnce(rejection);
    fireEvent.click(screen.getByTestId("location-save"));
    return waitFor(() => screen.getByTestId("location-form-error"));
  }

  for (const code of ["one_primary_required", "primary_must_be_branch", "last_market_stand", "location_has_reserved_bags"]) {
    it(`${code} → settings.locations.errors.${code}`, async () => {
      const box = await submitAndFail({
        response: { status: 422, data: { detail: { code, message: "SERVER-SENTENCE", params: {} } } },
      });
      expect(box.textContent).toBe(`settings.locations.errors.${code}`);
    });
  }

  it("an unknown code still falls back to the server message", async () => {
    const box = await submitAndFail({
      response: { status: 422, data: { detail: { code: "some_other_code", message: "SERVER-SENTENCE", params: {} } } },
    });
    expect(box.textContent).toBe("SERVER-SENTENCE");
  });
});

// MEH-2931: the place hint is said once, under the choice it describes, and the copy no
// longer promises a navigation link the business page does not have.
describe("place hint, said once (MEH-2931)", () => {
  it("follows the choice, and is not under the city", async () => {
    await openAddForm();
    const hint = "settings.locations.form.place_hint_approximate";
    expect(screen.getAllByText(hint)).toHaveLength(1);
    pickPrecision("exact");
    expect(screen.queryByText(hint)).toBeNull();
    expect(screen.getAllByText("settings.locations.form.place_hint_exact")).toHaveLength(1);
    pickPrecision("approximate");
    expect(screen.getByTestId("location-city-field").textContent).not.toContain(hint);
  });

  it("the he copy names what the page shows, not «ניווט» or «קואורדינטות»", async () => {
    const he = (await import("../messages/he.json")).default.settings.locations.form;
    for (const k of ["place_hint_exact", "place_hint_approximate", "address_unresolved", "address_unresolved_map", "coords_summary"]) {
      expect(he[k]).not.toMatch(/ניווט|קואורדינטות/);
    }
  });
});

// MEH-3512: a pickup point's days + own order cutoff are fields. A branch has
// no such block and sends them empty; a pickup point round-trips them.
describe("pickup schedule (MEH-3512)", () => {
  it("a branch shows no pickup block and sends the fields empty", async () => {
    await openAddForm();
    expect(screen.queryByTestId("pickup-schedule")).toBeNull();
    fireEvent.change(screen.getByLabelText("settings.locations.form.label_label"), { target: { value: "הסניף בצפון" } });
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith(
        LOCATIONS_URL,
        expect.objectContaining({ pickup_days: [], order_cutoff_day: null, order_cutoff_time: null }),
      ),
    );
  });

  it("an edited pickup point loads its days and sends the changed ones in week order", async () => {
    await openEditForm({
      id: 7,
      kind: "pickup",
      city: "הבונים",
      lat: 32.6,
      lng: 34.9,
      pickup_days: ["חמישי"],
      order_cutoff_day: "רביעי",
      order_cutoff_time: "15:00",
    });
    expect(screen.getByTestId("pickup-day-חמישי").checked).toBe(true);
    fireEvent.click(screen.getByTestId("pickup-day-שלישי"));
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() =>
      expect(apiMock.put).toHaveBeenCalledWith(
        `${LOCATIONS_URL}/7`,
        expect.objectContaining({
          pickup_days: ["שלישי", "חמישי"],
          order_cutoff_day: "רביעי",
          order_cutoff_time: "15:00",
        }),
      ),
    );
  });
});

// MEH-4198: a business that takes site orders sets a point's days in its
// order hours, so the point points there instead of offering its own picker.
describe("pickup days from the order hours (MEH-4198)", () => {
  const point = { id: 9, kind: "pickup", city: "חדרה", lat: 32.4, lng: 34.9, pickup_days: ["שלישי"] };

  const shared = { weekday: 4, fulfilment: "pickup", location_id: null };

  async function openWith(props, row = point, windows = [shared]) {
    apiMock.state.locations = [row];
    apiMock.state.windows = windows;
    render(<LocationsEditor {...props} />);
    await screen.findByLabelText("settings.locations.edit_aria");
    fireEvent.click(screen.getByLabelText("settings.locations.edit_aria"));
    await screen.findByTestId("location-form");
  }

  it("a pickup point of a business that takes site orders links to the order hours", async () => {
    await openWith({ daysFromOrders: true });
    const note = await screen.findByTestId("pickup-days-from-orders");
    expect(note.textContent).toContain("settings.locations.form.pickup_days_from_orders");
    expect(note.querySelector("a").getAttribute("href")).toContain("/producer/dashboard/orders#order-windows");
    expect(screen.queryByTestId("pickup-day-שלישי")).toBeNull();
    // The cutoff stays the point's own.
    expect(screen.getByTestId("pickup-schedule")).toBeTruthy();
  });

  it("a point with its own hours links to them, with no shared week", async () => {
    await openWith({ daysFromOrders: true }, point, [{ weekday: 0, fulfilment: "pickup", location_id: 9 }]);
    expect(await screen.findByTestId("pickup-days-from-orders")).toBeTruthy();
  });

  it("a point with no pickup hours keeps its picker and its days", async () => {
    await openWith({ daysFromOrders: true }, point, [
      { weekday: 0, fulfilment: "pickup", location_id: 5 },
      { weekday: 1, fulfilment: "delivery", location_id: null },
    ]);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith("/producers/me/order-windows"));
    expect(screen.queryByTestId("pickup-days-from-orders")).toBeNull();
    expect(screen.getByTestId("pickup-day-שלישי").checked).toBe(true);
  });

  it("without site orders the day picker stays", async () => {
    await openWith({});
    expect(screen.queryByTestId("pickup-days-from-orders")).toBeNull();
    expect(screen.getByTestId("pickup-day-שלישי").checked).toBe(true);
  });

  // MEH-4206: a market stall is an order pickup place too, so its days come
  // from the order hours like a point's.
  it("a market stand takes its days from the order hours too", async () => {
    await openWith({ daysFromOrders: true }, { ...point, kind: "market_stand" });
    expect(screen.getByTestId("pickup-days-from-orders")).toBeTruthy();
    expect(screen.queryByTestId("pickup-day-שלישי")).toBeNull();
  });
});

// MEH-3593: «הוראות איסוף» live on the pickup point, so the bag page, the
// reservation email and later the order and group-buy pages read one text.
describe("pickup instructions (MEH-3593)", () => {
  const detailsOpen = () => screen.getByTestId("location-pickup-note").closest("details").open;

  it("a stored note opens the details and is sent back as edited", async () => {
    apiMock.put.mockClear();
    await openEditForm({ id: 7, kind: "pickup", city: "חיפה", pickup_note: "דלת אחורית" });
    expect(detailsOpen()).toBe(true);
    const note = screen.getByTestId("location-pickup-note");
    expect(note.value).toBe("דלת אחורית");
    fireEvent.change(note, { target: { value: "נכנסים מהחצר" } });
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls.at(-1)[1].pickup_note).toBe("נכנסים מהחצר");
  });

  it("an emptied note is sent as null, which clears it", async () => {
    apiMock.put.mockClear();
    await openEditForm({ id: 8, kind: "pickup", city: "חיפה", pickup_note: "דלת אחורית" });
    fireEvent.change(screen.getByTestId("location-pickup-note"), { target: { value: "  " } });
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls.at(-1)[1].pickup_note).toBeNull();
  });
});

// MEH-4467: one question, who sees the address. No column of its own: «כולם» is
// an exact point, «after a confirmed order» an approximate one with the address.
describe("who sees the address (MEH-4467)", () => {
  const AREA = { id: 9, kind: "pickup", city: "חיפה", address: "הנמל 5", location_precision: "approximate" };
  const checked = () => precisionButtons().querySelector('[aria-checked="true"]')?.dataset.value ?? null;
  const saved = async () => {
    apiMock.put.mockClear();
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    const { location_precision, private_pickup_address } = apiMock.put.mock.calls.at(-1)[1];
    return { location_precision, private_pickup_address };
  };

  it.each([
    ["confirmed", "approximate", "הנמל 5"],
    ["exact", "exact", null],
  ])("the answer %s is saved as a %s point", async (answer, location_precision, private_pickup_address) => {
    await openEditForm(AREA);
    pickPrecision(answer);
    expect(screen.getAllByText(`settings.locations.form.place_hint_${answer}`)).toHaveLength(1);
    expect(await saved()).toEqual({ location_precision, private_pickup_address });
  });

  it("a stored address opens on «only after a confirmed order»", async () => {
    await openEditForm({ ...AREA, private_pickup_address: "הנמל 5" });
    expect(checked()).toBe("confirmed");
  });

  it("an area point saved without an address has no answer picked, and saving sends none", async () => {
    await openEditForm(AREA);
    expect(checked()).toBeNull();
    expect(screen.getAllByText("settings.locations.form.place_hint_approximate")).toHaveLength(1);
    expect(await saved()).toEqual({ location_precision: "approximate", private_pickup_address: null });
  });

  it("«everyone» takes back an address that was being sent", async () => {
    await openEditForm({ ...AREA, private_pickup_address: "הנמל 5" });
    pickPrecision("exact");
    expect((await saved()).private_pickup_address).toBeNull();
  });
});

// MEH-3790: on the owner's edit page opening hours live in the one «שעות» card
// (HoursCard.jsx). The location form there neither shows the hours picker nor
// sends `opening_hours`, so a form opened before an hours save cannot write the
// old value back (the PUT is a partial update). The admin page passes nothing
// and keeps both.
describe("hours live elsewhere on the owner's page (MEH-3790)", () => {
  const ROW = { id: 9, kind: "branch", city: "חיפה", label: "סניף", lat: 32.8, lng: 35, opening_hours: "Sun 09:00-12:00" };
  const HOURS_LEGEND = "settings.locations.form.hours_label";

  async function openEdit(props) {
    apiMock.state.locations = [ROW];
    apiMock.put.mockClear();
    render(<LocationsEditor {...props} />);
    await screen.findByLabelText("settings.locations.edit_aria");
    fireEvent.click(screen.getByLabelText("settings.locations.edit_aria"));
    await screen.findByTestId("location-form");
  }

  it("hoursElsewhere: no hours picker, and the saved body carries no opening_hours", async () => {
    await openEdit({ hoursElsewhere: true });
    expect(screen.queryByText(HOURS_LEGEND)).toBeNull();
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    const [url, body] = apiMock.put.mock.calls[0];
    expect(url).toBe(`${LOCATIONS_URL}/9`);
    expect(body).not.toHaveProperty("opening_hours");
    expect(body.label).toBe("סניף");
  });

  it("default (admin): the picker shows and the stored hours go back unchanged", async () => {
    await openEdit({});
    expect(screen.getByText(HOURS_LEGEND)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalledTimes(1));
    expect(apiMock.put.mock.calls[0][1].opening_hours).toBe("Sun 09:00-12:00");
  });

  it("a failed re-read is said above the list; the form she is typing in stays (MEH-4467)", async () => {
    apiMock.state.locations = [];
    const onReadFailed = vi.fn();
    const editor = (key) => <LocationsEditor refreshKey={key} onReadFailed={onReadFailed} />;
    const { rerender } = render(editor(0));
    fireEvent.click(await screen.findByText("settings.locations.empty_cta"));
    await screen.findByTestId("location-form");
    apiMock.get.mockRejectedValueOnce(new Error("offline"));
    rerender(editor(1));
    expect(await screen.findByText(/settings\.locations\.load_failed/)).toBeInTheDocument();
    expect(screen.getByTestId("location-form")).toBeInTheDocument();
    expect(onReadFailed).toHaveBeenLastCalledWith(true);
  });

  it("a new refreshKey makes the list read again", async () => {
    apiMock.state.locations = [ROW];
    const { rerender } = render(<LocationsEditor hoursElsewhere refreshKey={0} />);
    await waitFor(() => expect(locationGets()).toBe(1));
    rerender(<LocationsEditor hoursElsewhere refreshKey={1} />);
    await waitFor(() => expect(locationGets()).toBe(2));
  });
});

// MEH-4478 review: place features belong to a public place. The picker shows
// only for an exact point, and a row saved as approximate sends an empty list.
describe("place features only for an exact place (MEH-4478)", () => {
  const exactRow = {
    id: 9,
    kind: "branch",
    city: "חיפה",
    address: "הרצל 5",
    lat: 32.818,
    lng: 34.999,
    location_precision: "exact",
    place_features: ["dine_in", "accessible_entrance"],
  };

  it("shows the picker with the saved features on an exact place", async () => {
    await openEditForm(exactRow);
    expect(screen.getByTestId("place-features")).toBeTruthy();
    expect(screen.getByTestId("place-feature-dine_in").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("place-feature-takeaway").getAttribute("aria-pressed")).toBe("false");
  });

  it("hides the picker once the place is approximate", async () => {
    await openEditForm(exactRow);
    pickPrecision("approximate");
    expect(screen.queryByTestId("place-features")).toBeNull();
  });

  it("saves an approximate place with an empty list, not the old one", async () => {
    await openEditForm(exactRow);
    pickPrecision("approximate");
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls.at(-1)[1].place_features).toEqual([]);
  });

  it("saves the picked features of an exact place", async () => {
    await openEditForm(exactRow);
    fireEvent.click(screen.getByTestId("place-feature-takeaway"));
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls.at(-1)[1].place_features).toEqual(
      expect.arrayContaining(["dine_in", "accessible_entrance", "takeaway"]),
    );
  });
});

// MEH-2944: an address that was not found is marked by dragging a pin.
describe("LocationsEditor — dragging the pin", () => {
  const TOWN = { lat: 32.57, lng: 34.95 };
  const typeUnresolved = () => {
    fireEvent.change(cityInput(), { target: { value: "זכרון יעקב" } });
    fireEvent.change(screen.getByTestId("location-address"), { target: { value: "דרך שלא קיימת" } });
  };
  const dropPin = () => fireEvent.dragEnd(screen.getByTestId("mini-map"));
  const save = async () => {
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalled());
    return apiMock.post.mock.calls[0][1];
  };

  it("an address that was not found opens the map on the town, and the drag is what is saved", async () => {
    apiMock.state.center = TOWN;
    await openAddForm();
    typeUnresolved();
    const map = await screen.findByTestId("mini-map");
    expect(map).toHaveAttribute("data-lat", "32.57");
    expect(screen.getByTestId("location-pin-hint")).toBeInTheDocument();
    expect(screen.getByTestId("location-address-unresolved")).toHaveTextContent(/address_unresolved_map$/);
    expect(screen.getByTestId("location-lat")).toHaveValue("");

    dropPin();
    expect(screen.getByTestId("location-lat")).toHaveValue("32.123457");
    expect(screen.getByTestId("location-lng")).toHaveValue("34.765432");
    expect(screen.queryByTestId("location-address-unresolved")).toBeNull();
    expect(screen.getByTestId("location-address-confirm-label")).toHaveTextContent("address_pin_adjusted");
    // the map she dragged on, not a new one
    expect(screen.getByTestId("mini-map")).toHaveAttribute("data-mounted-at", "32.57,34.95");

    expect(await save()).toMatchObject({ lat: 32.123457, lng: 34.765432, location_precision: "approximate" });
  });

  it("without a drag nothing is written: the server stores the town's centre as approximate", async () => {
    apiMock.state.center = TOWN;
    await openAddForm();
    typeUnresolved();
    await screen.findByTestId("mini-map");
    expect(await save()).toMatchObject({ lat: null, lng: null });
  });

  it("waits until she leaves the address field", async () => {
    apiMock.state.center = TOWN;
    await openAddForm();
    fireEvent.focus(screen.getByTestId("location-address"));
    typeUnresolved();
    expect(apiMock.get.mock.calls.filter(([url]) => url === "/cities/center")).toHaveLength(0);
    fireEvent.blur(screen.getByTestId("location-address"));
    expect(await screen.findByTestId("mini-map")).toBeInTheDocument();
  });

  it("a long press on the button below still gets its click: the map waits for the press, not for a clock (MEH-4467)", async () => {
    apiMock.state.center = TOWN;
    await openAddForm();
    fireEvent.focus(screen.getByTestId("location-address"));
    typeUnresolved();
    fireEvent.pointerDown(screen.getByTestId("location-save"));
    fireEvent.blur(screen.getByTestId("location-address"));
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByTestId("mini-map")).toBeNull();
    fireEvent.click(document.body);
    expect(await screen.findByTestId("mini-map")).toBeInTheDocument();
  });

  it("an unknown town keeps the line and the coordinate fields, with no map", async () => {
    await openAddForm();
    typeUnresolved();
    await waitFor(() =>
      expect(apiMock.get).toHaveBeenCalledWith("/cities/center", { params: { name: "זכרון יעקב" } }),
    );
    expect(screen.getByTestId("location-address-unresolved")).toHaveTextContent(/address_unresolved$/);
    expect(screen.queryByTestId("mini-map")).toBeNull();
    expect(screen.getByTestId("location-lat")).toBeInTheDocument();
  });

  it("a found address can be fine-tuned, and a new address after it mounts a fresh map", async () => {
    await openAddForm();
    fireEvent.click(screen.getByTestId("address-pick"));
    dropPin();
    expect(screen.getByTestId("location-lat")).toHaveValue("32.123457");
    fireEvent.click(screen.getByTestId("address-pick"));
    expect(screen.getByTestId("mini-map")).toHaveAttribute("data-mounted-at", "32.5731,34.9512");
    expect(screen.getByTestId("location-address-confirm-label")).toHaveTextContent("address_confirmed");
  });

  it("moving the pin of a place saved as approximate does not make it exact", async () => {
    await openEditForm({ id: 5, kind: "branch", city: "חיפה", address: "", lat: 32.8, lng: 35, location_precision: "approximate", is_primary: true });
    dropPin();
    expect(screen.getByTestId("location-lat")).toHaveValue("32.123457");
    expect(precision()).toBe("approximate");
  });
});

// A pin belongs to the town it was set in: another town moves the map to that
// town's centre and asks for the place again.
describe("LocationsEditor — another town", () => {
  const HAIFA = { lat: 32.79, lng: 34.98 };
  const PINNED = { id: 6, kind: "branch", city: "זכרון יעקב", address: "דרך שרה 4", lat: 32.5731, lng: 34.9512, location_precision: "exact", is_primary: true };
  const town = (value) => fireEvent.change(cityInput(), { target: { value } });
  const savedBody = async () => {
    apiMock.put.mockClear();
    fireEvent.click(screen.getByTestId("location-save"));
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    return apiMock.put.mock.calls[0][1];
  };

  it.each([
    ["with an address", {}],
    ["with a pin and no address", { address: "" }],
  ])("a place %s: the map moves to the new town's centre, asks for the place, and the old pin is not saved", async (_what, over) => {
    apiMock.state.center = HAIFA;
    await openEditForm({ ...PINNED, ...over });
    town("חיפה");
    await waitFor(() => expect(screen.getByTestId("mini-map")).toHaveAttribute("data-lat", "32.79"));
    expect(screen.getByTestId("location-address-unresolved")).toHaveTextContent(/address_town_moved$/);
    expect(await savedBody()).toMatchObject({ city: "חיפה", lat: null, lng: null });
  });

  it("choosing an address in the new town answers it", async () => {
    apiMock.state.center = HAIFA;
    await openEditForm(PINNED);
    town("חיפה");
    await screen.findByTestId("location-address-unresolved");
    fireEvent.click(screen.getByTestId("address-pick"));
    expect(screen.queryByTestId("location-address-unresolved")).toBeNull();
    expect(await savedBody()).toMatchObject({ lat: 32.5731, location_precision: "exact" });
  });

  it("an address typed after the move that is not picked is «not found», as always", async () => {
    apiMock.state.center = HAIFA;
    await openEditForm(PINNED);
    town("חיפה");
    fireEvent.change(screen.getByTestId("location-address"), { target: { value: "דרך שלא קיימת" } });
    await waitFor(() => expect(screen.getByTestId("location-address-unresolved")).toHaveTextContent(/address_unresolved_map$/));
  });

  it("a new town whose centre is not known still says what to do, and only after she leaves the field", async () => {
    await openEditForm(PINNED);
    fireEvent.focus(cityInput());
    town("חיפה");
    expect(screen.queryByTestId("location-address-unresolved")).toBeNull();
    fireEvent.blur(cityInput());
    expect(await screen.findByTestId("location-address-unresolved")).toHaveTextContent(/address_town_moved$/);
    expect(screen.queryByTestId("mini-map")).toBeNull();
  });

  it("half a name keeps the pin", async () => {
    await openEditForm(PINNED);
    town("חי");
    expect(screen.getByTestId("location-lat")).toHaveValue("32.5731");
  });

  it("a wrong town and back: the pin is back and nothing is asked", async () => {
    apiMock.state.center = HAIFA;
    await openEditForm(PINNED);
    town("חיפה");
    await screen.findByTestId("location-address-unresolved");
    town("זכרון יעקב");
    expect(screen.queryByTestId("location-address-unresolved")).toBeNull();
    expect(await savedBody()).toMatchObject({ lat: 32.5731, lng: 34.9512, location_precision: "exact" });
  });

  it("correcting the town to the one the picked address is in keeps its pin", async () => {
    await openAddForm();
    town("חיפה");
    fireEvent.click(screen.getByTestId("address-pick")); // a street in זכרון יעקב
    town("זכרון יעקב");
    expect(screen.getByTestId("location-lat")).toHaveValue("32.5731");
  });

  it("a place that never had a pin says nothing new", async () => {
    apiMock.state.center = HAIFA;
    await openEditForm({ ...PINNED, address: "", lat: null, lng: null });
    town("חיפה");
    expect(screen.queryByTestId("location-address-unresolved")).toBeNull();
    expect(screen.queryByTestId("mini-map")).toBeNull();
  });
});
