// MEH-3962 — what one unit costs the owner (materials + her work) in the
// product form: ₪ in the field, agorot in the body, blank clears, a value
// that is not an amount is refused before anything is sent, and an edit opens
// on the stored cost.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { costFieldAgorot } from "@/components/dashboard/ProductCostFields";
import { openMoreDetails } from "./helpers/product-more";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;

function renderSection(products) {
  api.get.mockResolvedValue({ data: products });
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
}

async function openAddForm() {
  renderSection([]);
  fireEvent.click(await screen.findByText(P.empty.cta));
  openMoreDetails();
  fireEvent.change(document.getElementById("new-product-name"), { target: { value: "עוגת גבינה" } });
}

const type = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("costFieldAgorot", () => {
  it.each([
    ["", null], ["  ", null], ["18", 1800], ["12.5", 1250], ["12,50", 1250], ["1,250", 125000], ["0", 0],
  ])("%j → %j", (raw, want) => expect(costFieldAgorot(raw)).toBe(want));

  it.each(["-3", "abc", "10001", "12.345"])("%j is not an amount", (raw) => expect(costFieldAgorot(raw)).toBeNaN());
});

describe("ProductsSection — product cost (MEH-3962)", () => {
  it("an add sends both costs in agorot", async () => {
    api.post.mockResolvedValue({ data: { id: "p1", name: "עוגת גבינה" } });
    await openAddForm();
    type("new-product-cost-materials", "18.5");
    type("new-product-cost-labour", "25");
    fireEvent.click(screen.getByText(P.add_submit_cta));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const body = api.post.mock.calls[0][1];
    expect(body.cost_materials_agorot).toBe(1850);
    expect(body.cost_labour_agorot).toBe(2500);
  });

  it("an add with no cost sends null for both", async () => {
    api.post.mockResolvedValue({ data: { id: "p1", name: "עוגת גבינה" } });
    await openAddForm();
    fireEvent.click(screen.getByText(P.add_submit_cta));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const body = api.post.mock.calls[0][1];
    expect(body.cost_materials_agorot).toBeNull();
    expect(body.cost_labour_agorot).toBeNull();
  });

  it("a cost that is not an amount is refused, focused, and nothing is sent", async () => {
    await openAddForm();
    type("new-product-cost-labour", "abc");
    fireEvent.click(screen.getByText(P.add_submit_cta));
    expect(document.activeElement?.id).toBe("new-product-cost-labour");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("the details panel cannot be folded over a cost that is not an amount", async () => {
    await openAddForm();
    type("new-product-cost-materials", "abc");
    fireEvent.click(screen.getByTestId("product-more-details-toggle")); // try to fold it
    expect(document.getElementById("new-product-cost-materials")).not.toBeNull();
    fireEvent.click(screen.getByText(P.add_submit_cta));
    expect(document.activeElement?.id).toBe("new-product-cost-materials");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("an edit with a cost that is not an amount is refused and focused", async () => {
    renderSection([{ id: 7, name: "חלה", price_min: 28, price_max: null, image_url: null, cost_materials_agorot: 1250 }]);
    fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", "חלה") }));
    type("edit-product-7-cost-materials", "12..5");
    fireEvent.click(screen.getByText(P.save_edit_cta));
    expect(document.activeElement?.id).toBe("edit-product-7-cost-materials");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("an edit opens on the stored cost, and clearing it sends null", async () => {
    api.put.mockResolvedValue({ data: { id: 7, name: "חלה" } });
    renderSection([{ id: 7, name: "חלה", price_min: 28, price_max: null, image_url: null, cost_materials_agorot: 1250, cost_labour_agorot: 800 }]);
    fireEvent.click(await screen.findByRole("button", { name: P.card.edit_aria_template.replace("{name}", "חלה") }));
    // The saved cost opens «פרטים נוספים» by itself.
    expect(document.getElementById("edit-product-7-cost-materials").value).toBe("12.50");
    expect(document.getElementById("edit-product-7-cost-labour").value).toBe("8");
    type("edit-product-7-cost-labour", "");
    fireEvent.click(screen.getByText(P.save_edit_cta));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls[0][1];
    expect(body.cost_materials_agorot).toBe(1250);
    expect(body.cost_labour_agorot).toBeNull();
  });
});
