/**
 * MEH-2326 — the admin builds a draft's catalogue before the owner claims it.
 *
 * Contract:
 *   - 0 / 1 / many products render (empty copy, rows with price).
 *   - Add posts name/description/price only — never a diet flag (Sapir, 26/10:
 *     the owner declares those) — and appends the row.
 *   - Delete is two-step and removes the row only on success.
 *   - The server's 409 (draft already claimed) is shown verbatim.
 *   - The edit page shows the panel for a draft, and (MEH-4286) for a live
 *     page with has_owner === false; never for an owned or unknown-owner page.
 *   - MEH-4286 rename: open/closed per row, 1 and many rows; PATCH name only;
 *     409 verbatim keeps the old name.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import DraftProductsPanel from "@/components/admin/DraftProductsPanel";
import EditProducerPage from "@/app/[locale]/admin/producers/[id]/edit/page";
import { shownText } from "./helpers/shown-text";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: "p-9" }),
}));

// One stable object: the edit page's fetch effect depends on `user`.
const adminAuth = { user: { role: "admin" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => adminAuth }));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));

const T = he.admin.producers.draft_products;
const P = he.settings.products;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

// MEH-1748: the panel parses the generated ProductOut (id is a UUID,
// price_unit is required).
const bread = { id: "b5e1c2d3-4f5a-4b6c-8d7e-9f0a1b2c3d4e", name: "לחם מחמצת", price_min: "32.00", price_max: null, price_unit: "יחידה" };
const cookies = { id: "c6f2d3e4-5a6b-4c7d-8e9f-0a1b2c3d4e5f", name: "עוגיות", price_min: "20.00", price_max: "30.00", price_unit: "יחידה" };

function fill({ name = "", price_min = "", price_max = "", description = "" }) {
  fireEvent.change(screen.getByLabelText(new RegExp(P.form.name_label)), {
    target: { value: name },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(P.form.description_label)), {
    target: { value: description },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(P.form.price_min_label)), {
    target: { value: price_min },
  });
  fireEvent.change(screen.getByLabelText(new RegExp(P.form.price_max_label)), {
    target: { value: price_max },
  });
}

beforeEach(() => vi.clearAllMocks());

describe("DraftProductsPanel — counts", () => {
  it("0 products: the empty line, no list", () => {
    wrap(<DraftProductsPanel producerId="d-1" />);
    expect(screen.getByTestId("draft-products-empty")).toHaveTextContent(T.empty);
    expect(screen.queryByTestId("draft-products-list")).not.toBeInTheDocument();
  });

  it("1 product: one row with its price, no empty line", () => {
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} />);
    const rows = screen.getAllByTestId("draft-product-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("לחם מחמצת");
    expect(rows[0]).toHaveTextContent("32");
    expect(screen.queryByTestId("draft-products-empty")).not.toBeInTheDocument();
  });

  it("many products: one row each", () => {
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread, cookies]} />);
    expect(screen.getAllByTestId("draft-product-row")).toHaveLength(2);
  });
});

describe("DraftProductsPanel — add", () => {
  it("posts name/description/price only and appends the row", async () => {
    api.post.mockResolvedValue({ data: { ...cookies } });
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} />);

    fill({ name: " עוגיות ", description: "קופסה", price_min: "20", price_max: "30" });
    fireEvent.click(screen.getByTestId("draft-product-add"));

    await waitFor(() => expect(screen.getAllByTestId("draft-product-row")).toHaveLength(2));
    const [url, body] = api.post.mock.calls[0];
    expect(url).toBe("/admin/producers/d-1/products");
    expect(body).toEqual({ name: "עוגיות", description: "קופסה", price_min: 20, price_max: 30 });
  });

  it("an invalid form posts nothing and says why", () => {
    wrap(<DraftProductsPanel producerId="d-1" />);
    // «עד» without «מ-» is the one incomplete price.
    fill({ name: "", price_min: "", price_max: "40" });
    fireEvent.click(screen.getByTestId("draft-product-add"));
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByText(P.errors.name_required)).toBeInTheDocument();
    expect(screen.getByText(shownText(P.errors.price_required))).toBeInTheDocument();
  });

  it("MEH-3973: a product with no price posts price_min null («מחיר בפנייה»)", async () => {
    api.post.mockResolvedValue({ data: { id: "00000000-0000-4000-8000-000000000003", name: "דבש", price_min: null, price_max: null, price_unit: "unit" } });
    wrap(<DraftProductsPanel producerId="d-1" />);
    fill({ name: "דבש", price_min: "" });
    fireEvent.click(screen.getByTestId("draft-product-add"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [, body] = api.post.mock.calls[0];
    expect(body.price_min).toBeNull();
    expect(body.price_max).toBeNull();
    expect(screen.queryByText(shownText(P.errors.price_required))).not.toBeInTheDocument();
  });

  it("shows the server's 409 verbatim and adds no row", async () => {
    // MEH-4467: the message stands above a tall form; on a phone it was off the screen.
    const reveal = vi.spyOn(Element.prototype, "scrollIntoView");
    const detail = "אפשר לערוך מוצרים מהאדמין רק בעמוד שעוד לא שויך לבעלת העסק";
    api.post.mockRejectedValue({ response: { status: 409, data: { detail } } });
    wrap(<DraftProductsPanel producerId="d-1" />);
    fill({ name: "לחם", price_min: "30" });
    fireEvent.click(screen.getByTestId("draft-product-add"));
    expect(await screen.findByTestId("draft-products-error")).toHaveTextContent(detail);
    expect(reveal.mock.contexts).toContain(screen.getByTestId("draft-products-error"));
    expect(screen.queryByTestId("draft-product-row")).not.toBeInTheDocument();
  });

  it("a response without an id is an error, never a row", async () => {
    api.post.mockResolvedValue({ data: { name: "לחם" } });
    wrap(<DraftProductsPanel producerId="d-1" />);
    fill({ name: "לחם", price_min: "30" });
    fireEvent.click(screen.getByTestId("draft-product-add"));
    expect(await screen.findByTestId("draft-products-error")).toHaveTextContent(
      P.errors.saved_not_shown,
    );
    expect(screen.queryByTestId("draft-product-row")).not.toBeInTheDocument();
  });
});

describe("DraftProductsPanel — delete", () => {
  it("is two-step and removes the row on success", async () => {
    api.delete.mockResolvedValue({ status: 204 });
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread, cookies]} />);

    const row = screen.getAllByTestId("draft-product-row")[0];
    fireEvent.click(within(row).getByTestId("draft-product-delete"));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByTestId("draft-product-confirm-delete"));

    await waitFor(() => expect(screen.getAllByTestId("draft-product-row")).toHaveLength(1));
    expect(api.delete).toHaveBeenCalledWith(`/admin/producers/d-1/products/${bread.id}`);
    expect(screen.getByTestId("draft-product-row")).toHaveTextContent("עוגיות");
  });

  it("a failed delete keeps the row and shows the server's detail", async () => {
    const detail = "בית העסק כבר שויך";
    api.delete.mockRejectedValue({ response: { status: 409, data: { detail } } });
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} />);
    fireEvent.click(screen.getByTestId("draft-product-delete"));
    fireEvent.click(screen.getByTestId("draft-product-confirm-delete"));
    expect(await screen.findByTestId("draft-products-error")).toHaveTextContent(detail);
    expect(screen.getAllByTestId("draft-product-row")).toHaveLength(1);
  });
});

describe("DraftProductsPanel — rename (MEH-4286)", () => {
  it("closed: one «שינוי שם» per row, no form (many rows)", () => {
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread, cookies]} live />);
    expect(screen.getAllByTestId("draft-product-rename")).toHaveLength(2);
    expect(screen.queryByTestId("draft-product-rename-form")).not.toBeInTheDocument();
    // Each button names its product for a screen reader, like «מחיקה» beside it.
    expect(screen.getByRole("button", { name: T.rename_aria.replace("{name}", cookies.name) })).toBeInTheDocument();
  });

  it("open on one row of many: only that row's form, then PATCH name only and the row shows it", async () => {
    api.patch.mockResolvedValue({ data: { ...cookies, name: "עוגיות אורגניות" } });
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread, cookies]} live />);
    const row = screen.getAllByTestId("draft-product-row")[1];
    fireEvent.click(within(row).getByTestId("draft-product-rename"));
    expect(screen.getAllByTestId("draft-product-rename-form")).toHaveLength(1);
    expect(screen.getAllByTestId("draft-product-rename")).toHaveLength(1);
    fireEvent.change(within(within(row).getByTestId("draft-product-rename-form")).getByLabelText(new RegExp(P.form.name_label)), {
      target: { value: " עוגיות אורגניות " },
    });
    fireEvent.click(within(row).getByTestId("draft-product-rename-save"));
    await waitFor(() =>
      expect(screen.queryByTestId("draft-product-rename-form")).not.toBeInTheDocument(),
    );
    expect(api.patch).toHaveBeenCalledWith(`/admin/producers/d-1/products/${cookies.id}`, {
      name: "עוגיות אורגניות",
    });
    expect(screen.getAllByTestId("draft-product-row")[1]).toHaveTextContent("עוגיות אורגניות");
  });

  it("1 row: an empty name sends nothing and says why", () => {
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} live />);
    fireEvent.click(screen.getByTestId("draft-product-rename"));
    fireEvent.change(within(screen.getByTestId("draft-product-rename-form")).getByLabelText(new RegExp(P.form.name_label)), { target: { value: "  " } });
    fireEvent.click(screen.getByTestId("draft-product-rename-save"));
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByTestId("draft-product-rename-error")).toHaveTextContent(P.errors.name_required);
  });

  it("a 409 is shown verbatim and the old name stays", async () => {
    const detail = "אפשר לערוך מוצרים מהאדמין רק בעמוד שעוד לא שויך לבעלת העסק";
    api.patch.mockRejectedValue({ response: { status: 409, data: { detail } } });
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} live />);
    fireEvent.click(screen.getByTestId("draft-product-rename"));
    fireEvent.change(within(screen.getByTestId("draft-product-rename-form")).getByLabelText(new RegExp(P.form.name_label)), { target: { value: "לחם אחר" } });
    fireEvent.click(screen.getByTestId("draft-product-rename-save"));
    expect(await screen.findByTestId("draft-product-rename-error")).toHaveTextContent(detail);
    fireEvent.click(screen.getByText(he.admin.common.cancel));
    expect(screen.getByTestId("draft-product-row")).toHaveTextContent("לחם מחמצת");
  });

  it("live: the live title, intro and empty line (0 products)", () => {
    wrap(<DraftProductsPanel producerId="d-1" live />);
    expect(screen.getByText(T.live_title)).toBeInTheDocument();
    expect(screen.getByText(T.live_intro)).toBeInTheDocument();
    expect(screen.getByTestId("draft-products-empty")).toHaveTextContent(T.live_empty);
  });
});

describe("edit page — the panel is for pages with no owner", () => {
  it.each([
    ["draft", undefined, true],
    ["approved", false, true],
    ["approved", true, false],
    // A response that did not hydrate has_owner keeps the read-only panel.
    ["approved", undefined, false],
    ["pending", false, false],
    ["inactive", false, true],
    ["inactive", true, false],
    ["rejected", false, false],
  ])("status %s, has_owner %s → panel shown: %s", async (status, hasOwner, shown) => {
    api.get.mockImplementation((url) =>
      Promise.resolve({
        data:
          url === "/admin/producers/p-9"
            ? { id: "p-9", name: "עסק", status, has_owner: hasOwner, products: [bread] }
            : [],
      }),
    );
    wrap(<EditProducerPage />);
    await screen.findByText(he.admin.producers.form.sections.basic);
    if (shown) {
      expect(screen.getByTestId("draft-products-panel")).toBeInTheDocument();
      expect(screen.getByTestId("draft-product-row")).toHaveTextContent("לחם מחמצת");
    } else {
      expect(screen.queryByTestId("draft-products-panel")).not.toBeInTheDocument();
    }
  });
});

describe("edit page: the products and what is typed stay true (MEH-4467)", () => {
  const F = he.admin.producers.form.fields;
  let page;
  /** Every other read answers an empty list; the business is read from `page`. */
  const stub = (more = {}) => {
    page = { id: "p-9", name: "עסק", status: "draft", has_owner: false, products: [bread], ...more };
    api.get.mockImplementation((url) =>
      Promise.resolve({ data: url === "/admin/producers/p-9" ? page : [] }),
    );
  };
  const inPanel = () => within(screen.getByTestId("draft-product-form"));
  const type = (label, value) =>
    fireEvent.change(inPanel().getByLabelText(new RegExp(label)), { target: { value } });

  it("a product added here is in the ordering list, a deleted one is not", async () => {
    const cake = { ...bread, id: "d7a3e4f5-6b7c-4d8e-8fa0-1b2c3d4e5f60", name: "עוגת גבינה" };
    stub({ products: [bread, cake] });
    api.post.mockResolvedValue({ data: { ...cookies } });
    api.delete.mockResolvedValue({ data: null });
    wrap(<EditProducerPage />);
    fireEvent.click(await screen.findByTestId("admin-edit-tab-products"));
    type(P.form.name_label, "עוגיות");
    type(P.form.price_min_label, "20");
    fireEvent.click(screen.getByTestId("draft-product-add"));
    await waitFor(() => expect(screen.getAllByTestId("draft-product-row")).toHaveLength(3));
    fireEvent.click(screen.getByTestId("product-organizer-open"));
    const organizer = screen.getByTestId("admin-product-organizer");
    await waitFor(() => expect(organizer).toHaveTextContent("עוגיות"));
    expect(organizer).toHaveTextContent("לחם מחמצת");

    const row = screen.getAllByTestId("draft-product-row").find((x) => x.textContent.includes("לחם מחמצת"));
    fireEvent.click(within(row).getByTestId("draft-product-delete"));
    fireEvent.click(within(row).getByTestId("draft-product-confirm-delete"));
    await waitFor(() => expect(organizer).not.toHaveTextContent("לחם מחמצת"));
    expect(organizer).toHaveTextContent("עוגיות");
  });

  it("approving imported products keeps what is typed in the details and in the add form", async () => {
    stub();
    const draft = { id: "11111111-1111-4111-8111-111111111111", name: "שזיף", price_unit: "unit", price_min: "18" };
    api.get.mockImplementation((url) => {
      if (url === "/admin/producers/p-9") return Promise.resolve({ data: page });
      if (url === "/admin/producers/p-9/product-drafts")
        return Promise.resolve({ data: page.products.length > 1 ? [] : [draft] });
      return Promise.resolve({ data: [] });
    });
    api.post.mockImplementation(() => {
      page = { ...page, products: [bread, cookies] };
      return Promise.resolve({ data: { approved: 1 } });
    });
    wrap(<EditProducerPage />);
    fireEvent.change(await screen.findByLabelText(new RegExp(F.contact_name)), { target: { value: "דנה" } });
    type(P.form.name_label, "דבש");
    fireEvent.click(screen.getByTestId("admin-edit-tab-tools"));
    const label = he.admin.producers.product_import.approve_all_cta.split("(")[0].trim();
    fireEvent.click(
      await within(screen.getByTestId("admin-product-import")).findByRole("button", { name: new RegExp(`^${label}`) }),
    );
    await waitFor(() => expect(screen.getAllByTestId("draft-product-row")).toHaveLength(2));
    expect(screen.getByLabelText(new RegExp(F.contact_name))).toHaveValue("דנה");
    expect(inPanel().getByLabelText(new RegExp(P.form.name_label))).toHaveValue("דבש");
  });

  it.each([
    ["typed and not saved: it stays", "דנה", "דנה"],
    ["nothing typed: the fresh details show", null, "רון"],
  ])("Back to the page, %s", async (_name, typed, shown) => {
    stub({ contact_name: "מיכל" });
    const tree = (mode) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <Activity mode={mode}><EditProducerPage /></Activity>
      </NextIntlClientProvider>
    );
    const { rerender } = render(tree("visible"));
    const field = await screen.findByLabelText(new RegExp(F.contact_name));
    if (typed) fireEvent.change(field, { target: { value: typed } });
    page = { ...page, contact_name: "רון", products: [bread, cookies] };
    rerender(tree("hidden"));
    rerender(tree("visible"));
    // The second read was shown: its new product is in the list.
    await waitFor(() => expect(screen.getAllByTestId("draft-product-row")).toHaveLength(2));
    expect(screen.getByLabelText(new RegExp(F.contact_name))).toHaveValue(shown);
  });
});
