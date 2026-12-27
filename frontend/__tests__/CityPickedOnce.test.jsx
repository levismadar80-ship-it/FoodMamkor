/**
 * MEH-3080 (Sapir 22/12) — a visitor says her city once, in one dialog.
 *
 * Before: events, group buys and rescue opened the shared LocationModal but
 * never saved the pick; the business page's delivery checker did not either;
 * /map's delivery chip opened a second dialog that took the first typed letter
 * as the city; and the phone's dialog asked «איך מקבלים?» on top of a row that
 * already shows «משלוח» and «איסוף עצמי».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import api from "@/lib/api";
import LocationModal from "@/components/LocationModal";
import RescueList from "@/components/rescue/RescueList";
import DeliveryChecker from "@/components/DeliveryChecker";
import PersonalMatchSheet from "@/components/PersonalMatchSheet";
import { useMapFilters } from "@/app/[locale]/map/state/useMapFilters";
import { readUserCity, USER_CITY_CHANGED_EVENT, useUserCity } from "@/lib/use-user-city";

const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>);
const field = () => screen.getByRole("combobox");
const type = (value) => { fireEvent.change(field(), { target: { value } }); };
const enter = () => { fireEvent.keyDown(field(), { key: "Enter" }); };
const realMatchMedia = window.matchMedia;
/** Answers `max-width` queries for a screen this wide. */
const screenWidth = (px) => {
  window.matchMedia = (query) => ({ matches: px <= Number(/max-width: (-?\d+)px/.exec(query)?.[1] ?? -1) });
};

beforeEach(() => {
  localStorage.removeItem("user_city");
  window.history.replaceState(null, "", "/map");
});
afterEach(() => { window.matchMedia = realMatchMedia; });

describe("the location dialog remembers the city itself", () => {
  it("a page that only filters still leaves the city saved", () => {
    const onSelectCity = vi.fn();
    show(<LocationModal open onClose={() => {}} onSelectCity={onSelectCity} />);
    fireEvent.click(screen.getByRole("button", { name: "חיפה" }));
    expect(onSelectCity).toHaveBeenCalledWith("חיפה");
    expect(readUserCity()).toBe("חיפה");
  });

  it("a page that saves the city too causes one save, not two", () => {
    const { result } = renderHook(() => useUserCity());
    const saves = vi.fn();
    window.addEventListener(USER_CITY_CHANGED_EVENT, saves);
    show(<LocationModal open onClose={() => {}} onSelectCity={(city) => result.current.setCity(city)} />);
    fireEvent.click(screen.getByRole("button", { name: "חיפה" }));
    window.removeEventListener(USER_CITY_CHANGED_EVENT, saves);
    expect(saves).toHaveBeenCalledTimes(1);
  });

  it.each([["זזזז", null], ["חיפה", "חיפה"]])("typed «%s» and Enter: the page gets it, saved city is %s", (typed, saved) => {
    const onSelectCity = vi.fn();
    show(<LocationModal open onClose={() => {}} onSelectCity={onSelectCity} />);
    type(typed);
    enter();
    expect(onSelectCity).toHaveBeenCalledWith(typed);
    expect(readUserCity()).toBe(saved);
  });

  it("a city only the server knows is remembered once the server answers", async () => {
    api.get.mockResolvedValueOnce({ data: ["כפר לדוגמה"] });
    show(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    type("כפר לדוגמה");
    await screen.findByRole("option", { name: "כפר לדוגמה" });
    enter();
    expect(readUserCity()).toBe("כפר לדוגמה");
  });

  it("text from a link that is no city is not saved by an untouched Enter", () => {
    show(<LocationModal open onClose={() => {}} onSelectCity={() => {}} currentCity="זזזז" />);
    enter();
    expect(readUserCity()).toBeNull();
  });

  it("a page that only filters does not move a city already saved", () => {
    renderHook(() => useUserCity()).result.current.setCity("תל אביב");
    show(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "חיפה" }));
    expect(readUserCity()).toBe("תל אביב");
  });

  it("closing without a pick saves nothing", () => {
    show(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: he.modals.location.skip }));
    expect(readUserCity()).toBeNull();
  });
});

describe("rescue offers the saved city", () => {
  it("on its city chip, as an offer that is never applied by itself", async () => {
    renderHook(() => useUserCity()).result.current.setCity("חיפה");
    show(<RescueList />);
    const chip = await screen.findByTestId("rescue-bar-location");
    // «חיפה?»: one tap applies it; until then the chip opens no window.
    await waitFor(() => expect(chip).toHaveTextContent("חיפה"));
    expect(chip).not.toHaveAttribute("aria-haspopup");
    expect(chip).toHaveAttribute("aria-label", he.modals.location.use_saved_city.replace("{city}", "חיפה"));
  });
});

describe("the dialog asks delivery or pickup only where the page does not", () => {
  const dialog = () => show(<LocationModal open onClose={() => {}} onSelectCity={() => {}}
    fulfillmentControl={<p>איך מקבלים?</p>} fulfillmentFrom={768} />);
  it.each([[390, 0], [767, 0], [768, 1], [1440, 1]])("%i px wide: asked %i times", (px, times) => {
    screenWidth(px);
    dialog();
    expect(screen.queryAllByText("איך מקבלים?")).toHaveLength(times);
  });
  it("home names no width, so its dialog always asks", () => {
    screenWidth(390);
    show(<LocationModal open onClose={() => {}} onSelectCity={() => {}} fulfillmentControl={<p>איך מקבלים?</p>} />);
    expect(screen.getByText("איך מקבלים?")).toBeInTheDocument();
  });
});

describe("the business page's checker keeps a first city only", () => {
  const checker = () => show(<DeliveryChecker offersDelivery areas={[{ id: 1, city: "חיפה" }]} />);
  it("no saved city: the city she checked is saved", () => {
    checker();
    type("עכו");
    enter();
    expect(screen.getByTestId("delivery-checker-result")).toHaveAttribute("data-result", "no");
    expect(readUserCity()).toBe("עכו");
  });
  it("a saved city is not replaced by the one she checks", () => {
    renderHook(() => useUserCity()).result.current.setCity("חיפה");
    checker();
    type("עכו");
    enter();
    expect(readUserCity()).toBe("חיפה");
  });
  it("text that is no city is answered and not saved", () => {
    checker();
    type("זזזז");
    enter();
    expect(screen.getByTestId("delivery-checker-result")).toHaveAttribute("data-result", "no");
    expect(readUserCity()).toBeNull();
  });
});

describe("/map's delivery chip", () => {
  const map = (props = {}) => {
    const onNeedCity = vi.fn();
    const { result } = renderHook(() => useMapFilters({ allProducers: [], categories: [], loadProducers: vi.fn(), userCity: null, onNeedCity, ...props }));
    return { result, onNeedCity };
  };
  it("asks for a city through the page's one dialog", () => {
    const { result, onNeedCity } = map();
    act(() => result.current.onToggleChipClick("has_delivery"));
    expect(onNeedCity).toHaveBeenCalledTimes(1);
    expect(result.current.chipState.has_delivery).toBe(true);
  });
  it("does not ask when the map is already filtered by a city", () => {
    const { result, onNeedCity } = map();
    act(() => result.current.handleCityFilter("חיפה"));
    act(() => result.current.onToggleChipClick("has_delivery"));
    expect(onNeedCity).not.toHaveBeenCalled();
  });
  it("does not ask when a city is saved", () => {
    const { result, onNeedCity } = map({ userCity: "חיפה" });
    act(() => result.current.onToggleChipClick("has_delivery"));
    expect(onNeedCity).not.toHaveBeenCalled();
  });
});

describe("the match quiz offers the saved city", () => {
  it("offered when the field is focused, never filled in", async () => {
    renderHook(() => useUserCity()).result.current.setCity("חיפה");
    show(<PersonalMatchSheet open profile={null} onApply={() => {}} onClear={() => {}} onClose={() => {}} />);
    expect(field()).toHaveValue("");
    fireEvent.focus(field());
    expect(await screen.findByRole("option", { name: /חיפה/ })).toBeInTheDocument();
  });
});
