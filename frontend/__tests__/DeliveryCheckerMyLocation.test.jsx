/**
 * MEH-4017 — «המיקום שלי» in the «יש משלוח אליי?» checker (Sapir 29/11:
 * a location button AND typing). Real he.json, so every assertion is text a
 * visitor reads. Geolocation and Nominatim are stubbed per case.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import DeliveryChecker from "@/components/DeliveryChecker";

const AREAS = [{ id: 1, city: "חיפה" }];
const L = he.modals.location;

function stubGeo(impl) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: impl === null ? undefined : { getCurrentPosition: impl },
  });
}
const granted = (ok) => ok({ coords: { latitude: 32.8191, longitude: 34.9983 } });
const nominatim = (address) => {
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ address }) }));
};

function renderChecker() {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DeliveryChecker offersDelivery nationwide={false} excluded={[]} areas={AREAS} />
    </NextIntlClientProvider>,
  );
}
const button = () => screen.getByRole("button", { name: "המיקום שלי" });
const result = () => screen.getByTestId("delivery-checker-result");

afterEach(() => {
  stubGeo(null);
  delete global.fetch;
});

describe("DeliveryChecker «המיקום שלי» (MEH-4017)", () => {
  it("a located city fills the field and answers at once", async () => {
    stubGeo((ok) => granted(ok));
    nominatim({ city: "חיפה" });
    renderChecker();
    fireEvent.click(button());
    await waitFor(() => expect(result()).toHaveTextContent("כן, יש משלוח לחיפה"));
    expect(screen.getByRole("combobox")).toHaveValue("חיפה");
    // Nominatim gets the rounded point, never the raw fix (MEH-3219).
    expect(String(global.fetch.mock.calls[0][0])).not.toContain("34.9983");
  });

  // Sapir 31/12: «המיקום שלי» stood between the city and its answer.
  it("leaves while an answer is on show, with focus on the answer, and is back once the field is edited", async () => {
    stubGeo((ok) => granted(ok));
    nominatim({ city: "חיפה" });
    renderChecker();
    button().focus();
    fireEvent.click(button());
    await waitFor(() => expect(result()).toHaveAttribute("data-result", "yes"));
    expect(screen.queryByRole("button", { name: "המיקום שלי" })).toBeNull();
    expect(result()).toHaveFocus();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "" } });
    expect(button()).toBeInTheDocument();
  });

  it("a city outside the areas gets the honest no", async () => {
    stubGeo((ok) => granted(ok));
    nominatim({ town: "עכו" });
    renderChecker();
    fireEvent.click(button());
    await waitFor(() => expect(result()).toHaveTextContent("עדיין לא מגיעים לעכו"));
  });

  it("permission denied: says so, and the field still takes a typed city", async () => {
    stubGeo((_ok, fail) => fail({ code: 1 }));
    renderChecker();
    fireEvent.click(button());
    expect(await screen.findByText(L.geo_denied)).toBeInTheDocument();
    expect(screen.getByRole("combobox")).not.toBeDisabled();
  });

  it("no city from the reverse lookup: the generic failure, no verdict", async () => {
    stubGeo((ok) => granted(ok));
    nominatim({});
    renderChecker();
    fireEvent.click(button());
    expect(await screen.findByText(L.geo_failure)).toBeInTheDocument();
    expect(result()).toHaveAttribute("data-result", "none");
  });

  it("shows «בחיפוש…» while locating", async () => {
    stubGeo(() => {}); // never answers
    renderChecker();
    fireEvent.click(button());
    expect(await screen.findByText(L.geo_loading)).toBeInTheDocument();
  });

  it("a city typed after a located one replaces it", async () => {
    stubGeo((ok) => granted(ok));
    nominatim({ city: "חיפה" });
    renderChecker();
    fireEvent.click(button());
    await waitFor(() => expect(result()).toHaveTextContent("כן, יש משלוח לחיפה"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "עכו" } });
    expect(screen.getByRole("combobox")).toHaveValue("עכו");
    expect(result()).toHaveAttribute("data-result", "none");
  });

  it("a location answer that arrives after the visitor typed is dropped", async () => {
    let answer;
    stubGeo((ok) => { answer = ok; });
    nominatim({ city: "חיפה" });
    renderChecker();
    fireEvent.click(button());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "עכו" } });
    answer({ coords: { latitude: 32.8191, longitude: 34.9983 } });
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("combobox")).toHaveValue("עכו");
    expect(result()).toHaveAttribute("data-result", "none");
  });

  it("a typed city clears an earlier location error", async () => {
    stubGeo((_ok, fail) => fail({ code: 1 }));
    renderChecker();
    fireEvent.click(button());
    expect(await screen.findByText(L.geo_denied)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "עכו" } });
    expect(screen.queryByText(L.geo_denied)).toBeNull();
  });

  it("no geolocation in the browser: no button", () => {
    stubGeo(null);
    renderChecker();
    expect(screen.queryByRole("button", { name: "המיקום שלי" })).toBeNull();
  });
});
