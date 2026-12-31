// Sapir 31/12 (ORTALIS, delivery to אופקים only): «כשיש רק משלוח לאופקים לא
// צריך להציג את כל זה». Under seven delivery towns the business page shows the
// town list open, with no city field, «המיקום שלי» or saved-city button.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key, vars) => (vars?.city ? `${key}:${vars.city}` : key),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import DeliveryBlock from "@/components/DeliveryBlock";
import { CHECKER_FROM_TOWNS, coverageCtaReachable, isDeliveryCheckerOnPage } from "@/lib/delivery-coverage";

const towns = (n) => Array.from({ length: n }, (_, i) => ({ id: i, city: `עיר ${i}` }));
const onPage = (areas, more = {}) => isDeliveryCheckerOnPage({ offersDelivery: true, nationwide: false, areas, ...more });
const block = (areas) =>
  render(
    <DeliveryBlock nationwide={false} excluded={[]} areas={areas} pickup={false} producer={{ id: 1, offers_delivery: true }} />,
  );

describe("isDeliveryCheckerOnPage", () => {
  it("one town up to six: no checker", () => {
    expect(onPage(towns(1))).toBe(false);
    expect(onPage(towns(CHECKER_FROM_TOWNS - 1))).toBe(false);
  });

  it("seven towns and more: the checker", () => {
    expect(onPage(towns(CHECKER_FROM_TOWNS))).toBe(true);
  });

  it("counts towns, not rows: one town on two days is one", () => {
    expect(onPage([...towns(CHECKER_FROM_TOWNS - 1), { id: 99, city: "עיר 0", delivery_day: "שני" }])).toBe(false);
  });

  it("nationwide with exclusions keeps it: there is no list to read", () => {
    expect(onPage([], { nationwide: true, excluded: ["אילת"] })).toBe(true);
  });

  it("the owner's coverage switch stays: a short list still opens the checker on demand", () => {
    const producer = { phone: "0501234567", offers_delivery: true, delivery_nationwide: false };
    expect(coverageCtaReachable({ ...producer, delivery_areas: towns(1) })).toBe(true);
  });
});

describe("DeliveryBlock with a short town list", () => {
  beforeEach(() => localStorage.clear());

  it("one town: the town on the page, no field, no location button, no saved-city button", () => {
    localStorage.setItem("user_city", "תל אביב-יפו");
    block([{ id: 1, city: "אופקים" }]);
    expect(screen.getByText("אופקים")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-checker")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByTestId("delivery-checker-locate")).toBeNull();
    expect(screen.queryByTestId("delivery-checker-saved-city")).toBeNull();
  });

  it("one town: «not in the list» opens the checker under the list, and closes it", () => {
    block([{ id: 1, city: "אופקים" }]);
    const ask = screen.getByTestId("delivery-ask-toggle");
    expect(ask).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(ask);
    expect(ask).toHaveAttribute("aria-expanded", "true");
    expect(within(screen.getByTestId("delivery-checker")).getByRole("combobox")).toBeInTheDocument();
    fireEvent.click(ask);
    expect(screen.queryByTestId("delivery-checker")).toBeNull();
  });

  it("seven towns: the checker as before, no «not in the list» link", () => {
    block(towns(CHECKER_FROM_TOWNS));
    expect(screen.getByTestId("delivery-checker")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-ask-toggle")).toBeNull();
  });
});
