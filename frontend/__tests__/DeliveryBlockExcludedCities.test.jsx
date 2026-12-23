/**
 * MEH-4016 — the public delivery block on a phone:
 *   1. a nationwide business with a long «למעט» list shows six cities and a
 *      «הצגת עוד N ערים» toggle instead of every name (Ariel Power: 74);
 *   2. a pickup row does not print the city twice when the owner's label
 *      already names it (Shira's Cakes: «באר שבע · איסוף בתיאום מראש · באר שבע»).
 * Real he.json through the real ICU formatter, as DeliveryBlockShowAllPlural
 * does, so every assertion is text a customer reads.
 * REUSES: frontend/__tests__/DeliveryBlockShowAllPlural.test.jsx (harness).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/components/DeliveryChecker", () => ({ default: () => null }));
vi.mock("@phosphor-icons/react", () => {
  const Stub = () => <span />;
  return {
    Truck: Stub, Clock: Stub, Package: Stub, PersonSimpleWalk: Stub, Crosshair: Stub, WhatsappLogo: Stub, CaretDown: Stub,
    CaretUp: Stub, NavigationArrow: Stub, ChatCircle: Stub,
  };
});

import DeliveryBlock from "@/components/DeliveryBlock";
import { labelNamesCity } from "@/lib/address-line";

const producer = { id: 1, name: "חוות", phone: "0501234567" };
const cityNames = (n) => Array.from({ length: n }, (_, i) => `עיר${i + 1}`);

function renderBlock(props) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <DeliveryBlock pickup={false} areas={[]} producer={producer} {...props} />
    </NextIntlClientProvider>,
  );
}
const badgeText = () => screen.getByTestId("nationwide-except").querySelector("span").textContent;

describe("nationwide «למעט» list (MEH-4016)", () => {
  it("one excluded city: the whole badge, no toggle", () => {
    renderBlock({ nationwide: true, excluded: ["עתלית"] });
    expect(badgeText()).toBe("משלוחים לכל הארץ (למעט עתלית)");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("eight excluded cities: still the whole badge, no toggle", () => {
    renderBlock({ nationwide: true, excluded: cityNames(8) });
    expect(badgeText()).toBe(`משלוחים לכל הארץ (למעט ${cityNames(8).join(", ")})`);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("nine excluded cities (the first collapsed count): six names and «הצגת עוד 3 ערים»", () => {
    renderBlock({ nationwide: true, excluded: cityNames(9) });
    expect(badgeText()).toBe(`משלוחים לכל הארץ (למעט ${cityNames(6).join(", ")}…)`);
    expect(screen.getByRole("button", { name: "הצגת עוד 3 ערים" })).toBeInTheDocument();
  });

  // 1 × open and 8 × open are not cells: below nine there is no toggle to open.
  it("74 excluded cities: six names, then «הצגת עוד 68 ערים», which opens and closes the rest", () => {
    renderBlock({ nationwide: true, excluded: cityNames(74) });
    expect(badgeText()).toBe(`משלוחים לכל הארץ (למעט ${cityNames(6).join(", ")}…)`);
    const toggle = screen.getByRole("button", { name: "הצגת עוד 68 ערים" });
    fireEvent.click(toggle);
    expect(badgeText()).toBe(`משלוחים לכל הארץ (למעט ${cityNames(74).join(", ")})`);
    fireEvent.click(screen.getByRole("button", { name: he.group_buys.delivery.show_less }));
    expect(badgeText()).toContain("…");
  });

  it("no exclusions: the plain nationwide badge", () => {
    renderBlock({ nationwide: true, excluded: [] });
    expect(screen.getByText("משלוחים לכל הארץ")).toBeInTheDocument();
    expect(screen.queryByTestId("nationwide-except")).toBeNull();
  });
});

describe("pickup row city (MEH-4016)", () => {
  const withPickup = (loc) =>
    renderBlock({ nationwide: false, pickup: true, producer: { ...producer, locations: [{ kind: "pickup", lat: 31.2, lng: 34.8, ...loc }] } });

  it("label that already names the city: the city is not repeated", () => {
    withPickup({ label: "באר שבע · איסוף בתיאום מראש", city: "באר שבע" });
    expect(screen.getByText("באר שבע · איסוף בתיאום מראש")).toBeInTheDocument();
    expect(screen.queryByTestId("pickup-city")).toBeNull();
  });

  it("label without the city: the city still follows it", () => {
    withPickup({ label: "דוכן השוק", city: "חיפה" });
    expect(screen.getByTestId("pickup-city").textContent).toBe(" · חיפה");
  });

  it("a label that contains the city only as part of a longer name keeps the city", () => {
    withPickup({ label: "יהוד-מונוסון · נקודת איסוף", city: "יהוד" });
    expect(screen.getByTestId("pickup-city").textContent).toBe(" · יהוד");
  });

  it("no label: the city is the heading, once", () => {
    withPickup({ label: null, city: "חיפה" });
    expect(screen.getByText("חיפה")).toBeInTheDocument();
    expect(screen.queryByTestId("pickup-city")).toBeNull();
  });
});

describe("labelNamesCity (MEH-4016)", () => {
  it.each([
    ["באר שבע · איסוף בתיאום מראש", "באר שבע", true],
    ["דוכן חיפה", "חיפה", true],
    ["חיפה - נמל", "חיפה", true],
    ["יהוד-מונוסון", "יהוד", false],
    ["עכוז", "עכו", false],
    ["דוכן השוק", "חיפה", false],
    ["קריית  שמונה · שוק", "קריית שמונה", true],
  ])("%s / %s → %s", (label, city, expected) => {
    expect(labelNamesCity(label, city)).toBe(expected);
  });
});
