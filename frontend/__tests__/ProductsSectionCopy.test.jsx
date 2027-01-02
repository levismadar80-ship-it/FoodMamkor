// MEH-4467 — «שכפול» in a product's ⋮: the add form opens with the product's
// details, the create names its source, and what was typed before is kept.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const COPY = he.dashboard.producer.manage_events.action_duplicate;
const CAKE = {
  id: "p1", name: "עוגת גבינה", description: "אפויה", price_min: "120.00", price_max: null, price_unit: "unit",
  allergens: ["milk"], is_vegetarian: true, packaging_supervisor: "בד״ץ", packaging_stamp_url: "https://x/s.jpg",
  packaging_stamp_status: "approved", available_from: "2020-01-01", available_until: "2020-02-01",
  variants: [{ id: "v1", name: "גדולה", price_agorot: 18000, in_stock: true }], option_groups: [],
};
const BREAD = { id: "p2", name: "לחם", price_min: "28", variants: [], option_groups: [] };

const nameField = () => /** @type {HTMLInputElement} */ (screen.queryByRole("textbox", { name: new RegExp(P.form.name_label) }));

async function openMenu(row) {
  api.get.mockResolvedValue({ data: [CAKE, BREAD, { ...BREAD, id: "p3", name: "חבוי", hidden_by_admin_at: "2026-01-01T00:00:00Z" }] });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
  await screen.findAllByTestId("product-row");
  menuOf(row);
}
function menuOf(row) {
  const el = screen.getAllByTestId("product-row")[row];
  fireEvent.click(within(el).getByRole("button", { name: /^אפשרויות עבור/ }));
}
const copyItem = () => screen.getByRole("menuitem", { name: COPY });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ProductsSection — «שכפול»", () => {
  it("opens the add form filled, says where from, and sends the source", async () => {
    api.post.mockResolvedValue({ data: { ...CAKE, id: "p9", name: "עוגת שוקולד" } });
    await openMenu(0);
    fireEvent.click(copyItem());
    expect(nameField().value).toBe("עוגת גבינה");
    const note = screen.getByTestId("duplicate-note");
    expect(within(note).getByText(/^העתקנו את הפרטים מ"עוגת גבינה"/)).toBeInTheDocument();
    expect(within(note).getByText(P.copied_options.replace("{name}", CAKE.name))).toBeInTheDocument();
    // Costs are per option, and the options are not in this form.
    expect(screen.queryByTestId("product-cost-fields")).toBeNull();
    expect(screen.queryByTestId("product-cost-by-option")).toBeNull();
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.change(nameField(), { target: { value: "עוגת שוקולד" } });
    fireEvent.click(screen.getByRole("button", { name: P.add_submit_cta }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [, body, config] = api.post.mock.calls[0];
    expect(config).toMatchObject({ params: { copy_of: "p1" } });
    expect(body).toMatchObject({
      name: "עוגת שוקולד", price_min: 120, allergens: ["milk"], is_vegetarian: true,
      // The first product's stamp and its season that ended stay behind.
      packaging_supervisor: null, packaging_stamp_url: null, available_from: null, available_until: null,
    });
    await waitFor(() => expect(nameField()).toBeNull());
  });

  it("the same name asks before it adds", async () => {
    await openMenu(0);
    fireEvent.click(copyItem());
    fireEvent.click(screen.getByRole("button", { name: P.add_submit_cta }));
    expect(await screen.findByText(P.duplicate_name_confirm.title)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("closing the copy brings back what was typed, and a plain add names no source", async () => {
    api.post.mockResolvedValue({ data: { ...BREAD, id: "p9", name: "פיתות" } });
    await openMenu(1);
    fireEvent.click(copyItem());
    expect(screen.queryByText(/האפשרויות והתוספות של/)).toBeNull();
    fireEvent.click(screen.getByLabelText(P.cancel_aria));
    expect(nameField()).toBeNull();

    fireEvent.click(screen.getByText(P.add_cta));
    expect(nameField().value).toBe("");
    fireEvent.change(nameField(), { target: { value: "פיתות" } });
    menuOf(0);
    fireEvent.click(copyItem());
    menuOf(1);
    fireEvent.click(copyItem()); // a second copy keeps the first draft
    expect(nameField().value).toBe("לחם");
    fireEvent.click(screen.getByLabelText(P.cancel_aria));
    fireEvent.click(screen.getByText(P.add_cta));
    expect(nameField().value).toBe("פיתות");
    fireEvent.click(screen.getByRole("button", { name: P.add_submit_cta }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][2]).not.toHaveProperty("params");
  });

  it("a photo that lands after «שכפול» goes to the first draft, not to the copy", async () => {
    await openMenu(1);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    fireEvent.click(screen.getByText(P.add_cta));
    let land;
    api.post.mockReturnValueOnce(new Promise((ok) => { land = ok; }));
    const picker = screen.getByLabelText(P.form.image_upload_cta);
    fireEvent.change(picker, { target: { files: [new File(["x"], "a.jpg", { type: "image/jpeg" })] } });
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    menuOf(1);
    fireEvent.click(copyItem());
    const url = "https://res.cloudinary.com/demo/image/upload/mehamakor/late.jpg";
    await act(async () => land({ data: { url } }));
    // The form has a photo when it offers to replace it.
    const shown = () => screen.queryByLabelText(P.form.image_replace) !== null;
    expect(shown()).toBe(false);
    fireEvent.click(screen.getByLabelText(P.cancel_aria));
    fireEvent.click(screen.getByText(P.add_cta));
    expect(shown()).toBe(true);
  });

  it("the copy stays open while it is sent, and a refusal leaves it as typed", async () => {
    await openMenu(1);
    fireEvent.click(copyItem());
    fireEvent.change(nameField(), { target: { value: "לחם כפרי" } });
    let refuse;
    api.post.mockReturnValueOnce(new Promise((_, no) => { refuse = no; }));
    fireEvent.click(screen.getByRole("button", { name: P.add_submit_cta }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    // Closed now, the answer would land on whatever form is open by then.
    fireEvent.click(screen.getByLabelText(P.cancel_aria));
    expect(nameField().value).toBe("לחם כפרי");
    menuOf(0);
    const again = copyItem();
    expect(again.disabled || again.getAttribute("aria-disabled") === "true").toBe(true);

    await act(async () => refuse({ response: { status: 409, data: { detail: "יש כבר מוצר בשם הזה" } } }));
    expect(screen.getByText("יש כבר מוצר בשם הזה")).toBeInTheDocument();
    expect(nameField().value).toBe("לחם כפרי");
    expect(screen.getByTestId("duplicate-note")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(P.cancel_aria));
    expect(nameField()).toBeNull();
  });

  it("another price unit: the note says the options stay behind", async () => {
    await openMenu(0);
    fireEvent.click(copyItem());
    const unit = () => screen.queryByLabelText(P.form.price_unit_label);
    if (!unit()) fireEvent.click(screen.getByTestId("product-more-details-toggle"));
    fireEvent.change(unit(), { target: { value: "kg" } });
    const note = screen.getByTestId("duplicate-note");
    expect(within(note).getByText(P.copied_other_unit.replace("{name}", CAKE.name))).toBeInTheDocument();
    expect(within(note).queryByText(P.copied_options.replace("{name}", CAKE.name))).toBeNull();
  });

  it("the product being copied cannot be deleted from under its copy", async () => {
    await openMenu(1);
    fireEvent.click(copyItem());
    menuOf(1);
    const del = screen.getByRole("menuitem", { name: P.delete_confirm.confirm });
    expect(del.disabled || del.getAttribute("aria-disabled") === "true").toBe(true);
  });

  it("a product the admin hid has no «שכפול»", async () => {
    await openMenu(2);
    expect(screen.queryByRole("menuitem", { name: COPY })).toBeNull();
  });
});
