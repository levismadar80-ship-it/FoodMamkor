// MEH-4007: the product form is four fields — photo, name, price,
// description — and everything else sits behind «פרטים נוספים».
// Cells: (new / edit-empty / edit-with-values) × (closed / opened), plus the
// one case that must never stay closed (no weekday picked).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { hasMoreDetails } from "@/components/dashboard/ProductMoreFields";
import { discountChoice } from "./helpers/discount-choice";
import { shownText } from "./helpers/shown-text";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const F = P.form;
const toggle = () => screen.getByTestId("product-more-details-toggle");
const allergens = () => screen.queryByTestId("product-allergens-group");

function renderSection(products) {
  api.get.mockResolvedValue({ data: products });
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
}

async function openAdd() {
  renderSection([]);
  fireEvent.click(await screen.findByText(P.empty.cta));
}

async function openEdit(product) {
  renderSection([product]);
  fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", product.name) }));
}

const PLAIN = { id: 1, name: "עוגת שוקולד", price_min: 180, price_max: null, image_url: "" };

beforeEach(() => vi.clearAllMocks());

describe("MEH-4007 product form — «פרטים נוספים»", () => {
  it("new product: closed, with only photo, name, price and description showing", async () => {
    await openAdd();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(toggle()).toHaveTextContent(F.more_details_cta);
    expect(screen.getByText(F.more_details_hint)).toBeInTheDocument();
    expect(allergens()).toBeNull();
    expect(screen.queryByTestId("product-weekdays-field")).toBeNull();
    expect(document.getElementById("new-product-price-unit")).toBeNull();
    expect(document.getElementById("new-product-name")).not.toBeNull();
    expect(document.getElementById("new-product-description")).not.toBeNull();
  });

  it("new product: opening shows every extra field, closing hides them again", async () => {
    await openAdd();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("new-product-more-details")).not.toBeNull();
    expect(allergens()).not.toBeNull();
    expect(screen.getByTestId("product-weekdays-field")).toBeInTheDocument();
    expect(document.getElementById("new-product-price-unit")).not.toBeNull();
    fireEvent.click(toggle());
    expect(allergens()).toBeNull();
  });

  it("the photo comes before the name in the form", async () => {
    await openAdd();
    const photo = screen.getByText(F.image_label);
    const name = document.getElementById("new-product-name");
    expect(photo.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a product with nothing extra opens its edit form closed", async () => {
    await openEdit(PLAIN);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(allergens()).toBeNull();
  });

  it("a product with an allergen opens its edit form open, so a saved value is never hidden", async () => {
    await openEdit({ ...PLAIN, allergens: ["gluten"] });
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(allergens()).not.toBeNull();
  });

  it("a discount counts from the cost typed in the form, and waits for a changed price to be saved", async () => {
    await openEdit(PLAIN);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId("product-discount-open"));
    fireEvent.click(discountChoice("sale"));
    fireEvent.click(screen.getByTestId("discount-add-cost"));
    const cost = screen.getByTestId("product-cost-materials-input");
    expect(cost).toHaveFocus();
    fireEvent.change(cost, { target: { value: "100" } });
    fireEvent.change(screen.getByTestId("product-sale-price-input"), { target: { value: "150" } });
    expect((await screen.findByTestId("discount-left")).textContent).toMatch(/50.*80/);
    fireEvent.change(screen.getByDisplayValue("180"), { target: { value: "200" } });
    expect(screen.getByTestId("product-discount-note")).toHaveTextContent(P.discount.price_edited);
  });

  it("with no weekday picked the panel cannot be closed (the save is refused there)", async () => {
    await openAdd();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByTestId("product-weekday-5"));
    fireEvent.click(screen.getByTestId("product-weekday-5"));
    fireEvent.click(toggle());
    expect(screen.getByText(shownText(he.product_weekdays.none_picked))).toBeInTheDocument();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    // Picking a day now must not fold the panel away mid-edit.
    fireEvent.click(screen.getByTestId("product-weekday-5"));
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("product-weekdays-field")).toBeInTheDocument();
  });

  it("closed, the toggle points at no panel; open, at the panel that exists", async () => {
    await openAdd();
    expect(toggle().hasAttribute("aria-controls")).toBe(false);
    fireEvent.click(toggle());
    expect(document.getElementById(toggle().getAttribute("aria-controls"))).not.toBeNull();
  });

  it("the «price up to» example shows only once a «from» price is typed", async () => {
    await openAdd();
    const max = document.getElementById("new-product-price-max");
    expect(max.getAttribute("placeholder") || "").toBe("");
    fireEvent.change(document.getElementById("new-product-price-min"), { target: { value: "24" } });
    expect(max).toHaveAttribute("placeholder", F.price_max_placeholder);
  });
});

describe("hasMoreDetails", () => {
  it.each([
    ["nothing", {}, undefined, false],
    ["default unit", { price_unit: "unit" }, undefined, false],
    ["a diet tag", { is_vegan: true }, undefined, true],
    ["ingredients", { ingredients: "קמח" }, undefined, true],
    ["blank ingredients", { ingredients: "  " }, undefined, false],
    ["may contain", { may_contain: ["sesame"] }, undefined, true],
    ["no allergens", { no_allergens: true }, undefined, true],
    ["storage", { storage_info: "במקרר" }, undefined, true],
    ["another unit", { price_unit: "kg" }, undefined, true],
    ["some weekdays", { available_weekdays: 32 }, undefined, true],
    ["sizes", {}, [{ name: "גדול" }], true],
  ])("%s", (_n, form, variants, want) => {
    expect(hasMoreDetails(form, variants)).toBe(want);
  });
});
