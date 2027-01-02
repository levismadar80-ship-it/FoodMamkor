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
    const six = [...towns(CHECKER_FROM_TOWNS - 2), { city: "הרצליה" }];
    expect(onPage([...six, { city: "הרצלייה" }])).toBe(false);
    expect(onPage([...six, { city: "  " }])).toBe(false);
    expect(onPage([...six, { city: "חיפה" }])).toBe(true);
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

  it("one town: «not in the list» gives its place to the check, with focus in the field", () => {
    block([{ id: 1, city: "אופקים" }]);
    fireEvent.click(screen.getByTestId("delivery-ask"));
    expect(within(screen.getByTestId("delivery-checker")).getByRole("combobox")).toHaveFocus();
    expect(screen.queryByTestId("delivery-ask")).toBeNull();
  });

  it("seven towns: the checker as before, no «not in the list» link", () => {
    block(towns(CHECKER_FROM_TOWNS));
    expect(screen.getByTestId("delivery-checker")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.queryByTestId("delivery-ask")).toBeNull();
  });
});

// Sapir 31/12: «למה כתוב מגיע תוך 3 ימי עסקים אם הוא לא מגיע לאילת»
describe("the delivery price and time beside the city check's answer", () => {
  beforeEach(() => localStorage.clear());
  const terms = { delivery_days_min: 1, delivery_days_max: 3, delivery_min_order: 150, delivery_fee: 30 };
  const check = (city) => {
    const field = screen.getByRole("combobox");
    fireEvent.change(field, { target: { value: city } });
    fireEvent.keyDown(field, { key: "Enter" });
  };
  const shown = () => ["delivery-business-terms", "delivery-fee-line"].map((id) => !!screen.queryByTestId(id));

  it.each([
    ["seven towns", { areas: towns(CHECKER_FROM_TOWNS) }, "עיר 0"],
    ["one town, check opened from the link", { areas: towns(1) }, "עיר 0"],
    ["nationwide with exclusions", { areas: [], nationwide: true, excluded: ["אילת"] }, "חיפה"],
  ])("%s: gone on «no», back once the field is edited, there on «yes»", (_, props, covered) => {
    render(
      <DeliveryBlock nationwide={false} excluded={[]} pickup={false} producer={{ id: 1, offers_delivery: true, ...terms }} {...props} />,
    );
    const link = screen.queryByTestId("delivery-ask");
    if (link) fireEvent.click(link);
    expect(shown()).toEqual([true, true]);
    check("אילת");
    expect(screen.getByTestId("delivery-checker-result")).toHaveAttribute("data-result", "no");
    expect(shown()).toEqual([false, false]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "אי" } });
    expect(shown()).toEqual([true, true]);
    check(covered);
    expect(screen.getByTestId("delivery-checker-result").dataset.result).toMatch(/^yes/);
    expect(shown()).toEqual([true, true]);
  });
});
