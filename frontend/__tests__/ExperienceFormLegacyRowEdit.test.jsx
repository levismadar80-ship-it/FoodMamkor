/**
 * MEH-2013 — editing a row that predates the new required rules.
 *
 * WHY THIS FILE EXISTS. The CI adversarial reviewer raised a Must Fix on
 * PR #2797: for a legacy row with `location_type: null`, `seed()` produces
 * `""`, the edit payload sends `location_type: ""`, `ExperienceUpdate`
 * applies `pattern="^(home|public)$"` to it, and the owner is 422'd out of
 * her own experience.
 *
 * The mechanism it describes is real. The conclusion is not: `submit` runs
 * `validateExperienceForm` FIRST and returns early, and `!f.location_type`
 * catches `""`. So the PUT never fires and no 422 is possible — the owner is
 * shown two inline Hebrew messages instead, which is the documented intent.
 *
 * The reviewer's own evidence for the gap was that the backend test sends
 * `{"title": …}` directly and never exercises the form's payload. That is
 * true, and it is what this file fixes: these cases drive the REAL form and
 * assert on what it actually sends.
 *
 * The payload was still hardened (`|| null` on both fields) so it does not
 * DEPEND on the validation gate — the last case pins that, by reaching past
 * the gate the only way a user never can.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { act, render, screen, fireEvent, waitFor, renderHook } from "@testing-library/react";
import { usePinTown } from "@/lib/use-pin-town";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceForm from "@/components/ExperienceForm";

// MEH-1981: the surface now renders CollectionNotice, whose privacy link is
// the next-intl Link — stubbed like the register/EventForm suites do, so the
// key-echo next-intl mock above/below does not drag next/navigation in.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(() => Promise.resolve({ data: {} })) },
}));
vi.mock("@/components/CitySearch", () => ({
  // A whole town is «known», as CitySearch reports a town from its list.
  default: ({ id, value, onChange }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value, { known: e.target.value.length > 2 })} />
  ),
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const T = he.experiences.new;

/** A row written before MEH-2013: no city, no location_type. */
const LEGACY = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "סדנת גבינות ותיקה",
  description: "סדנה בת שלוש שעות להכנת גבינות עיזים מחלב טרי מהרפת שלנו",
  event_date: "2026-09-01",
  city: null,
  location_type: null,
};

function renderEdit(initial = LEGACY) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ExperienceForm mode="edit" initial={initial} />
    </NextIntlClientProvider>,
  );
}

const saveButton = () => screen.getByRole("button", { name: T.save_cta });

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockResolvedValue({ data: {} });
});

describe("ExperienceForm — legacy row edit (MEH-2013, PR #2797 review)", () => {
  it("does NOT fire a PUT that would 422 — the client gate stops it first", () => {
    renderEdit();

    fireEvent.click(saveButton());

    // The reviewer's predicted failure was a 422 from the server. It cannot
    // happen: no request is made at all.
    expect(api.put).not.toHaveBeenCalled();
  });

  it("tells the owner what to fill instead of failing opaquely", () => {
    renderEdit();

    fireEvent.click(saveButton());

    expect(screen.getByText(T.error_location_type_required)).toBeInTheDocument();
    expect(screen.getByText(T.error_city_required)).toBeInTheDocument();
  });

  it("saves once both are supplied, and sends real values — never empty strings", async () => {
    renderEdit();

    fireEvent.click(screen.getByRole("button", { name: T.location_public }));
    fireEvent.change(document.getElementById("experience-city"), {
      target: { value: "חיפה" },
    });
    fireEvent.click(saveButton());

    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [, body] = api.put.mock.calls[0];
    expect(body.city).toBe("חיפה");
    expect(body.location_type).toBe("public");
  });

  it("an existing row's stored values are preserved, not reset", async () => {
    renderEdit({ ...LEGACY, city: "תל אביב", location_type: "home" });

    fireEvent.click(saveButton());

    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [, body] = api.put.mock.calls[0];
    expect(body.city).toBe("תל אביב");
    expect(body.location_type).toBe("home");
  });

  // NOT ASSERTED HERE, deliberately: that the hardened payload serialises ""
  // to null. The gate makes that state unreachable through the real
  // component, and "covering" it would mean re-implementing the serialisation
  // in the test and asserting on the copy — which proves the copy works, not
  // the component (.claude/rules/testing.md: exercise the real implementation,
  // never a copy).
  //
  // It WAS measured, once, rather than assumed. With the two gate lines
  // temporarily deleted from validateExperienceForm, this same legacy fixture
  // drove the real form and the PUT body came back
  // `location_type: null, city: null` — so `|| null` does what it claims on
  // the real implementation. That probe was a throwaway; it is not shipped,
  // because a test that has to break the component to reach its subject is a
  // measurement, not a guard.
  //
  // The same run is also the control for the two cases above: with the gate
  // removed they BOTH go red (the PUT fires, the messages vanish), which is
  // what proves the gate is what prevents the reviewer's 422 — not luck.
});

// MEH-4467 (R1): the map point belongs to the address and town it was set
// under; a retyped address or another town does not keep it.
describe("ExperienceForm — the map point after an edit", () => {
  const PINNED = { ...LEGACY, city: "חיפה", location_type: "public", address: "הנמל 5", lat: 32.8, lng: 35 };
  it.each([
    ["the address is retyped", T.field_address, "הנמל 50", null],
    ["the town is changed", T.field_city, "עכו", null],
    ["the town is only retyped the same", T.field_city, "חיפה", 32.8],
  ])("%s", async (_what, field, value, lat) => {
    renderEdit(PINNED);
    fireEvent.change(screen.getByLabelText(new RegExp(`^${field}`)), { target: { value } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].lat).toBe(lat);
  });
});

describe("usePinTown — which town a map point stands under (MEH-4467)", () => {
  it("a point that arrives with its town (a filled draft, a picked address) is that town's", () => {
    const { result, rerender } = renderHook(({ place }) => usePinTown(place), { initialProps: { place: { lat: null, lng: null, city: "" } } });
    rerender({ place: { lat: 32.8, lng: 35, city: "חיפה" } });
    expect(result.current("עכו", { known: true })).toEqual({ lat: null, lng: null });
  });

  it.each([
    ["another spelling", "תל אביב - יפו", true],
    ["its short name", "תל אביב", true],
    ["half a name", "תל", false],
  ])("%s of the same town keeps the point", (_what, typed, known) => {
    const { result } = renderHook(() => usePinTown({ lat: 32.08, lng: 34.78, city: "תל אביב-יפו" }));
    expect(result.current(typed, { known })).toBeNull();
  });

  /** A form that spreads the answer into its fields, as the three forms do. */
  const form = (start) => {
    const { result } = renderHook(() => {
      const [place, setPlace] = useState(start);
      return { place, setPlace, townMoves: usePinTown(place) };
    });
    const town = (city, known = true) =>
      act(() => {
        const point = result.current.townMoves(city, { known });
        result.current.setPlace((p) => ({ ...p, city, ...point }));
      });
    return { town, place: () => result.current.place, set: (patch) => act(() => result.current.setPlace((p) => ({ ...p, ...patch }))) };
  };
  const MIGDAL = { lat: 32.67, lng: 35.24, city: "מגדל העמק", address: "הנמל 5" };

  it("back in the point's own town the point is back, also after passing another town's name", () => {
    const { town, place } = form(MIGDAL);
    town("מגדל");
    expect(place().lat).toBeNull();
    town("מגדל ה", false);
    town("מגדל העמק");
    expect(place()).toEqual(MIGDAL);
  });

  it("a point does not come back to another address, or over a new point", () => {
    const retyped = form(MIGDAL);
    retyped.town("חיפה");
    retyped.set({ address: "הנמל 50" });
    retyped.town("מגדל העמק");
    expect(retyped.place().lat).toBeNull();

    const placed = form(MIGDAL);
    placed.town("חיפה");
    placed.set({ lat: 32.8, lng: 35 });
    placed.town("מגדל העמק");
    expect(placed.place().lat).toBeNull();
  });
});
