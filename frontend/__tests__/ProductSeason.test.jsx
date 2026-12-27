// @ts-check
// A product sold only between two dates (26/12/2026): the order sheet's slots
// follow the same cases the server is tested on, the line under the product
// says when, and the owner's form sends the dates and refuses them backwards.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import cases from "../../tests/fixtures/product_season_cases.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine";
import { inSeason, limitingProduct, slotsForProducts } from "@/lib/product-weekdays";
import { openMoreDetails } from "./helpers/product-more";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const T = he.product_weekdays;
const SAVE = P.save_edit_cta;
const withIntl = (/** @type {any} */ node) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>{node}</NextIntlClientProvider>
);
const product = (/** @type {string | null} */ from, /** @type {string | null} */ until, id = "a") => ({ id, name: id, available_from: from, available_until: until });

describe("the rule, on the server's own cases", () => {
  it.each(cases.cases)("$name", (c) => {
    expect(inSeason(product(c.from, c.until), c.day)).toBe(c.open);
  });
});

describe("the slots of a cart", () => {
  const NOW = new Date("2027-01-08T10:00:00Z");
  // 22:30 UTC is already the next day in Israel.
  const slots = ["2027-01-09T08:00:00Z", "2027-01-09T22:30:00Z", "2027-01-11T08:00:00Z"].map((start) => ({ start }));

  it("0 dated products: every slot", () => {
    expect(slotsForProducts(slots, [product(null, null)], NOW)).toEqual(slots);
  });

  it("1 dated product: only its days, on the Israel calendar", () => {
    expect(slotsForProducts(slots, [product("2027-01-10", "2027-01-10")], NOW)).toEqual([slots[1]]);
  });

  it("many that never meet: no slot, and a product to name", () => {
    const early = product(null, "2027-01-09", "early");
    const late = product("2027-01-11", null, "late");
    expect(slotsForProducts(slots, [early, late], NOW)).toEqual([]);
    expect([early, late]).toContain(limitingProduct(slots, [early, late], NOW));
  });
});

describe("the line under a product", () => {
  it.each([
    [null, null, null],
    ["2027-01-10", null, "נמכר מ-10 בינואר"],
    [null, "2027-01-20", "נמכר עד 20 בינואר"],
    ["2027-01-10", "2027-01-20", "נמכר מ-10 עד 20 בינואר"],
    ["2026-12-28", "2027-01-20", "נמכר מ-28 בדצמבר עד 20 בינואר"],
  ])("%s to %s", (from, until, text) => {
    render(withIntl(<ProductWeekdaysLine product={product(from, until)} />));
    expect(screen.queryByTestId("product-weekdays-line")?.textContent ?? null).toBe(text);
  });
});

describe("the owner's list and form", () => {
  beforeEach(() => vi.clearAllMocks());
  const row = (/** @type {any} */ dates) => ({ id: "p1", name: "סופגנייה", price_min: 9, price_max: 9, available_from: null, available_until: null, ...dates });
  const open = async (/** @type {any} */ dates) => {
    vi.mocked(api.get).mockResolvedValue({ data: [row(dates)] });
    render(withIntl(<ProductsSection />));
    await screen.findByText("סופגנייה");
  };
  const edit = () => fireEvent.click(screen.getByLabelText(/עריכ|ערוך|ערכו/));

  it("says that a product whose last day passed is not shown, and only then", async () => {
    await open({ available_until: "2020-01-20" });
    expect(screen.getByTestId("product-season-over").textContent).toContain("20 בינואר");
  });

  it("says nothing while the season is on", async () => {
    await open({ available_until: "2099-01-20" });
    expect(screen.queryByTestId("product-season-over")).toBeNull();
  });

  it("opens on the saved dates and sends them back", async () => {
    vi.mocked(api.put).mockResolvedValue({ data: row({}) });
    await open({ available_from: "2027-01-10", available_until: "2027-01-20" });
    edit();
    expect(screen.getByTestId("product-season-from").dataset.value).toBe("2027-01-10");
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ available_from: "2027-01-10", available_until: "2027-01-20" });
  });

  it("does not send dates that are backwards, and says why", async () => {
    await open({ available_from: "2027-01-20", available_until: "2027-01-10" });
    edit();
    fireEvent.click(screen.getByRole("button", { name: SAVE }));
    expect(screen.getByText(he.error.api.product_season_order)).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("a new product has no dates", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: [] });
    vi.mocked(api.post).mockResolvedValue({ data: row({}) });
    render(withIntl(<ProductsSection />));
    fireEvent.click(await screen.findByText(P.empty.cta));
    openMoreDetails();
    fireEvent.change(screen.getByLabelText(new RegExp(P.form.name_label)), { target: { value: "חלה" } });
    fireEvent.click(screen.getByText(P.add_submit_cta));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({ available_from: null, available_until: null });
  });
});
