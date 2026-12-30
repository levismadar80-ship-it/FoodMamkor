/**
 * MEH-1192 — LocationModal commit contract.
 *
 * The bug: onChange committed + closed on the first typed character (it called
 * handleCityPick per keystroke while CitySearch fires onChange per keystroke).
 * These tests lock the corrected contract: onChange = setState only; commit
 * happens ONLY on Enter (onSubmit) or a popular-city chip. Uses the REAL
 * CitySearch so the onChange/onSubmit wiring is exercised end-to-end.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act, screen, fireEvent } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));

vi.mock("@phosphor-icons/react", () => ({
  X: () => <span />,
  Crosshair: () => <span />,
  // MEH-3068: the geo button shows ButtonSpinner (CircleNotch) while locating.
  CircleNotch: () => <span />,
}));

vi.mock("@/lib/use-focus-return", () => ({ useFocusReturn: () => {} }));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

import LocationModal from "@/components/LocationModal";
import LocationModalLazy from "@/components/LocationModalLazy";
import { STORAGE_KEY, EVENT_NAME } from "@/lib/user-location";

afterEach(() => vi.clearAllMocks());

function setup() {
  const onSelectCity = vi.fn();
  const onClose = vi.fn();
  render(<LocationModal open onClose={onClose} onSelectCity={onSelectCity} />);
  return { onSelectCity, onClose };
}

describe("LocationModal commit contract (MEH-1192)", () => {
  it("typing characters never commits (onSelectCity stays at zero)", async () => {
    const { onSelectCity } = setup();
    const input = screen.getByRole("combobox");
    await act(async () => { fireEvent.change(input, { target: { value: "ת" } }); });
    await act(async () => { fireEvent.change(input, { target: { value: "תל" } }); });
    await act(async () => { fireEvent.change(input, { target: { value: "תל " } }); });
    expect(onSelectCity).not.toHaveBeenCalled();
  });

  it("Enter commits exactly once", async () => {
    const { onSelectCity } = setup();
    const input = screen.getByRole("combobox");
    await act(async () => { fireEvent.change(input, { target: { value: "זזזז" } }); });
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(onSelectCity).toHaveBeenCalledTimes(1);
    expect(onSelectCity).toHaveBeenCalledWith("זזזז");
  });

  it("a popular-city chip commits exactly once", async () => {
    const { onSelectCity } = setup();
    // Chip label resolves to the namespaced key via the mock.
    const chip = screen.getByText("modals.location.popular_cities.tel_aviv");
    await act(async () => { fireEvent.click(chip); });
    expect(onSelectCity).toHaveBeenCalledTimes(1);
    // MEH-1504: Tel Aviv chip commits the canonical city name "תל אביב-יפו"
    // (the official cities-table value) so backend exact-match filtering hits.
    expect(onSelectCity).toHaveBeenCalledWith("תל אביב-יפו");
  });

  // MEH-1192 (R1): geolocate SUCCESS must persist the GPS fix (the third and
  // last flow after the two MEH-1230 handlers) so /map "מרחק" sort + card
  // distance labels unlock. Persistence happens BEFORE the reverse-geocode, so
  // it must survive even when Nominatim fails.
  it("geolocate success persists user_location + dispatches the sync event, even if reverse-geocode fails", async () => {
    window.localStorage.clear();
    const getCurrentPosition = vi.fn((success) =>
      success({ coords: { latitude: 32.0853, longitude: 34.7818 } }),
    );
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition },
      configurable: true,
    });
    // Reverse-geocode intentionally rejects — persistence must not depend on it.
    global.fetch = vi.fn(() => Promise.reject(new Error("nominatim down")));
    const eventListener = vi.fn();
    window.addEventListener(EVENT_NAME, eventListener);

    setup();
    const geoBtn = screen.getByText("modals.location.geo_button");
    await act(async () => { fireEvent.click(geoBtn); });

    // MEH-3219 (B17): stored rounded to 2 decimals, never the raw fix.
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY))).toEqual({
      lat: 32.09,
      lng: 34.78,
    });
    expect(eventListener).toHaveBeenCalledTimes(1);
    // ...and OpenStreetMap's reverse geocode gets the same rounded point.
    const url = String(global.fetch.mock.calls[0][0]);
    expect(url).toContain("lat=32.09&lon=34.78");
    expect(url).not.toContain("32.0853");

    window.removeEventListener(EVENT_NAME, eventListener);
  });
});

/**
 * MEH-2039 — the dialog contract, guarded at the vitest gate.
 *
 * These exist because the CI reviewer on PR #2847 pointed out that the
 * keyboard evidence for this file lived only in
 * qa-meh2039-modal-a11y.mjs [deleted probe, docs/media-archive.md] — a hand-run QA script that no CI job
 * executes. A trap with no gated test is a trap a future refactor can delete
 * silently. Same three assertions as CategoryRequestModal.test.jsx.
 *
 * The trap test discriminates by construction: jsdom does not implement native
 * Tab focus movement, so nothing moves focus on a Tab keydown unless the
 * component's own handler runs and calls .focus() itself.
 */
describe("LocationModal dialog contract (MEH-2039)", () => {
  it("traps Tab inside the panel — wraps last→first and first→last", () => {
    setup();
    const panel = screen.getByRole("dialog");
    const focusables = panel.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    expect(focusables.length).toBeGreaterThan(1);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("locks body scroll while open and restores it on unmount", () => {
    document.body.style.overflow = "auto";
    const { unmount } = render(<LocationModal open onClose={() => {}} onSelectCity={() => {}} />);
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("names itself from the visible heading, not a parallel aria-label", () => {
    setup();
    const panel = screen.getByRole("dialog");
    expect(panel).toHaveAttribute("aria-labelledby", "location-modal-title");
    expect(panel).toHaveAttribute("aria-describedby", "location-modal-subtitle");
    // The name must resolve to real, rendered text — an aria-labelledby
    // pointing at nothing is worse than the aria-label it replaced.
    expect(document.getElementById("location-modal-title").textContent.trim()).not.toBe("");
    expect(panel).not.toHaveAttribute("aria-label");
  });

  it("moves initial focus to the close button, not the city field", () => {
    setup();
    // Deliberate: focusing the text input would raise the on-screen keyboard
    // the moment the modal opens on mobile.
    expect(document.activeElement).toBe(screen.getByLabelText("modals.location.close_aria"));
  });
});

// MEH-3271 (Sapir 18/11): the ✕ shows on the phone sheet too — it used to be
// `hidden sm:flex`, so the sheet had no visible close button.
describe("LocationModal visible close on the phone (MEH-3271)", () => {
  it("the ✕ is not hidden below sm, and the title reserves its space", () => {
    const { onClose } = setup();
    const close = screen.getByRole("button", { name: "modals.location.close_aria" });
    expect(close.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(close.className).toMatch(/(^|\s)flex(\s|$)/);
    expect(document.getElementById("location-modal-title").className).toMatch(/(^|\s)pe-10(\s|$)/);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("LocationModal focus on a parent re-render (15/12 review)", () => {
  it("a new inline onClose does not pull focus off the field in use; Escape calls the newest one", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<LocationModal open onClose={() => first()} onSelectCity={() => {}} />);
    const input = screen.getByRole("combobox");
    input.focus();
    expect(input).toHaveFocus();
    // The list and the map pass an inline onClose and re-render on every
    // fulfilment pick or finished fetch while the sheet stays open.
    rerender(<LocationModal open onClose={() => second()} onSelectCity={() => {}} />);
    expect(input).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("LocationModalLazy (post-deploy check of 1.5.52)", () => {
  it("draws nothing while closed, and the window once it is opened", async () => {
    const props = { onClose: () => {}, onSelectCity: () => {} };
    const { container, rerender } = render(<LocationModalLazy open={false} {...props} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<LocationModalLazy open {...props} />);
    expect(await screen.findByRole("combobox", {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

/**
 * Sapir 28/12: the city of the last visit is the FIRST button. It was drawn
 * under the four big cities and nothing noticed. Sapir 29/12: the big cities
 * show only while no city is known, and no «ביטול» that only closes.
 */
describe("LocationModal: what it offers when a city is known", () => {
  const L = "modals.location.";
  const view = (props) => {
    const spies = { onSelectCity: vi.fn(), onClose: vi.fn() };
    render(<LocationModal open {...spies} {...props} />);
    return spies;
  };
  const chips = () => ["tel_aviv", "jerusalem", "haifa", "beersheba"].filter((key) => screen.queryByRole("button", { name: `${L}popular_cities.${key}` }));
  const offer = () => screen.queryByRole("button", { name: `${L}use_saved_city` });
  const clear = () => screen.queryByRole("button", { name: `${L}clear_location` });

  it("first visit: the four big cities, no offer", () => {
    view({ savedCity: null });
    expect(chips()).toHaveLength(4);
    expect(offer()).toBeNull();
  });

  it("a city from an earlier visit: its button stands before the field, no big cities, one press picks it", () => {
    const { onSelectCity, onClose } = view({ savedCity: "חיפה" });
    expect(chips()).toEqual([]);
    expect(offer().compareDocumentPosition(screen.getByRole("combobox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(offer());
    expect(onSelectCity).toHaveBeenCalledExactlyOnceWith("חיפה");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(["תל אביב-יפו", "תל אביב"])("the saved city is the chosen one (saved as «%s»): not offered again, the field shows it", (savedCity) => {
    view({ savedCity, currentCity: "תל אביב-יפו" });
    expect(offer()).toBeNull();
    expect(chips()).toEqual([]);
    expect(screen.getByRole("combobox")).toHaveValue("תל אביב-יפו");
  });

  it("another city is chosen on this page: the saved one is still offered", () => {
    view({ savedCity: "חיפה", currentCity: "ירושלים" });
    expect(offer()).not.toBeNull();
    expect(chips()).toEqual([]);
  });

  it("a city from a link, nothing saved: no big cities", () => {
    view({ savedCity: null, currentCity: "ירושלים" });
    expect(chips()).toEqual([]);
    expect(offer()).toBeNull();
  });

  it("the last button is there only when it clears a place, at tap size", () => {
    view({ savedCity: null });
    expect(clear()).toBeNull();
    const onClearLocation = vi.fn();
    const { onClose } = view({ savedCity: "חיפה", currentCity: "חיפה", onClearLocation });
    expect(clear().className).toContain("min-h-touch");
    fireEvent.click(clear());
    expect(onClearLocation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
