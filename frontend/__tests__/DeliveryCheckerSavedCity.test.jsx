// MEH-3080: the city of an earlier visit is one tap away in the delivery
// checker. Offered, never checked by itself (MEH-3857).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => (vars?.city ? `${key}:${vars.city}` : key),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import DeliveryChecker from "@/components/DeliveryChecker";

const AREAS = [{ id: 1, city: "חיפה", min_order: 150, delivery_day: "חמישי" }];
const setup = () => render(<DeliveryChecker offersDelivery nationwide={false} excluded={[]} areas={AREAS} />);
const offer = () => screen.queryByTestId("delivery-checker-saved-city");
const result = () => screen.getByTestId("delivery-checker-result");

describe("DeliveryChecker: the saved city, one tap", () => {
  beforeEach(() => localStorage.clear());

  it("no saved city: no offer", () => {
    setup();
    expect(offer()).toBeNull();
  });

  it("offers the city without answering or filling the field", () => {
    localStorage.setItem("user_city", "חיפה");
    setup();
    expect(offer()).toHaveTextContent("חיפה?");
    expect(offer()).toHaveAccessibleName("use_saved_city:חיפה");
    expect(screen.getByRole("combobox")).toHaveValue("");
    expect(result()).toHaveAttribute("data-result", "none");
  });

  it("the saved city's button keeps a gap under it; an empty checker adds none", () => {
    const { unmount } = setup();
    expect(screen.getByTestId("delivery-checker").className).toBe("");
    unmount();
    localStorage.setItem("user_city", "חיפה");
    setup();
    expect(screen.getByTestId("delivery-checker").className).toContain("mb-4");
  });

  it("one tap answers yes, fills the field, and focus stays on the answer", () => {
    localStorage.setItem("user_city", "חיפה");
    setup();
    fireEvent.click(offer());
    expect(result()).toHaveAttribute("data-result", "yes");
    expect(screen.getByRole("combobox")).toHaveValue("חיפה");
    expect(offer()).toBeNull();
    expect(result()).toHaveFocus();
  });

  it("one tap answers no for a city it does not serve", () => {
    localStorage.setItem("user_city", "אילת");
    setup();
    fireEvent.click(offer());
    expect(result()).toHaveAttribute("data-result", "no");
  });

  it("a location answer that arrives after the tap does not replace it", async () => {
    localStorage.setItem("user_city", "חיפה");
    let located;
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition: (ok) => { located = ok; } },
    });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ address: { town: "עכו" } }) })));
    setup();
    fireEvent.click(screen.getByTestId("delivery-checker-locate"));
    fireEvent.click(offer());
    await act(async () => {
      located({ coords: { latitude: 32.92, longitude: 35.07 } });
      await new Promise((done) => { setTimeout(done, 0); });
    });
    expect(fetch).toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toHaveValue("חיפה");
    expect(result()).toHaveAttribute("data-result", "yes");
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
  });

  it("Tab from the open field to the offer closes the list that covered it", () => {
    localStorage.setItem("user_city", "חיפה");
    setup();
    act(() => screen.getByRole("combobox").focus());
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    act(() => offer().focus());
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("leaves while she types another city, and is back when the field is empty", () => {
    localStorage.setItem("user_city", "חיפה");
    setup();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "עכו" } });
    expect(offer()).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(offer()).not.toBeNull();
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the screen stored, nothing on screen
    expect(localStorage.getItem("user_city")).toBe("חיפה");
  });
});
