import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// MEH-4572 — «הגדרת תוספות למנות» under the owner's product list, and
// «תוספות לבחירה במנה» in the dish editor. 0 / 1 / many groups × closed / open.

vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal()),
  useTranslations: () => (key, values) => (key.endsWith("_options") ? "א, ב" : values ? `${key}:${JSON.stringify(values)}` : key),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));

import api from "@/lib/api";
import OptionGroupsPanel, { relinked, templateDraft } from "@/components/dashboard/options/OptionGroupsPanel";
import ProductOptionGroupsField, { orderedIds } from "@/components/dashboard/options/ProductOptionGroupsField";
import { MAX_GROUPS } from "@/lib/option-groups";

const G1 = "0b000000-0000-4000-8000-00000000000b";
const G2 = "0e000000-0000-4000-8000-00000000000e";
const O1 = "0c000000-0000-4000-8000-00000000000c";
const P1 = "0a000000-0000-4000-8000-00000000000a";
const P2 = "0f000000-0000-4000-8000-00000000000f";

/** @param {string} id @param {string} name @param {object} [over] */
const group = (id, name, over = {}) => ({
  id, name, min_select: 0, max_select: 1, max_per_option: 1, product_ids: [P1],
  options: [{ id: O1, name: "טחינה", price_agorot: 0, in_stock: true, is_default: false, size_prices: {} }], ...over,
});
const products = [{ id: P1, name: "שקשוקה", variants: [] }, { id: P2, name: "סביח", variants: [] }];

beforeEach(() => {
  for (const fn of [api.get, api.put, api.post, api.delete]) fn.mockReset();
});

describe("OptionGroupsPanel", () => {
  it("closed: one link, no request until it opens", () => {
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    expect(screen.getByTestId("option-groups-open").getAttribute("aria-expanded")).toBe("false");
    expect(api.get).not.toHaveBeenCalled();
  });

  it("0 groups, open: the examples, and an example opens the editor filled in", async () => {
    api.get.mockResolvedValue({ data: [] });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    expect(await screen.findByTestId("option-groups-empty")).toBeTruthy();
    expect(screen.getAllByTestId("option-group-template")).toHaveLength(4);
    fireEvent.click(screen.getAllByTestId("option-group-template")[0]);
    const editor = screen.getByTestId("option-group-editor");
    expect(within(editor).getByTestId("option-group-name").value).toBe("template_extras_name");
    expect(within(editor).getAllByTestId("option-name").map((i) => i.value)).toEqual(["א", "ב"]);
  });

  it("1 group: rule and dish count; the switch marks the add-on sold out in every dish", async () => {
    api.get.mockResolvedValue({ data: [group(G1, "רטבים")] });
    api.put.mockResolvedValue({ data: group(G1, "רטבים", { options: [{ id: O1, name: "טחינה", price_agorot: 0, in_stock: false }] }) });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    const row = await screen.findByTestId("option-group-row");
    expect(row.textContent).toContain("rule_one_optional");
    expect(row.textContent).toContain('dish_count:{"count":1}');
    fireEvent.click(within(row).getByTestId("option-stock"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/producers/me/option-groups/${G1}/options/${O1}/stock`, { in_stock: false }));
    await waitFor(() => expect(within(row).getByTestId("option-stock").getAttribute("aria-checked")).toBe("false"));
  });

  it("many groups, then closed again", async () => {
    api.get.mockResolvedValue({ data: [group(G1, "רטבים"), group(G2, "לחם", { min_select: 1 })] });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    expect(await screen.findAllByTestId("option-group-row")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("option-groups-done"));
    expect(screen.queryByTestId("option-group-row")).toBeNull();
    expect(screen.getByTestId("option-groups-open")).toBeTruthy();
  });

  it("a new group: an empty name is stopped before any request", async () => {
    api.get.mockResolvedValue({ data: [] });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    fireEvent.click(await screen.findByTestId("option-group-new"));
    fireEvent.click(screen.getByTestId("option-group-save"));
    // In the bar that stays on screen, beside the button (MEH-4467).
    expect(await within(screen.getByTestId("option-group-footer")).findByText("need_names")).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("saving a group posts it, links the ticked dishes, and hands the dishes back relinked", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: group(G1, "רטבים", { product_ids: [] }) });
    api.put.mockResolvedValue({ data: group(G1, "רטבים", { product_ids: [P2] }) });
    const onProductsChange = vi.fn();
    render(<OptionGroupsPanel products={products} onProductsChange={onProductsChange} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    fireEvent.click(await screen.findByTestId("option-group-new"));
    fireEvent.change(screen.getByTestId("option-group-name"), { target: { value: "רטבים" } });
    fireEvent.change(screen.getByTestId("option-name"), { target: { value: "טחינה" } });
    fireEvent.click(screen.getAllByTestId("option-group-dish")[1]);
    fireEvent.click(screen.getByTestId("option-group-save"));
    await waitFor(() => expect(onProductsChange).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ name: "רטבים", options: [{ name: "טחינה", price_agorot: 0 }] });
    expect(api.put).toHaveBeenCalledWith(`/producers/me/option-groups/${G1}/products`, { product_ids: [P2] });
    const [next] = onProductsChange.mock.calls[0];
    expect(next.map((p) => (p.option_groups ?? []).map((g) => g.id))).toEqual([[], [G1]]);
    expect(await screen.findByTestId("option-group-row")).toBeTruthy();
  });

  it("a new group whose dish links fail: the retry updates it, never a second POST (rule-5a)", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: group(G1, "רטבים", { product_ids: [] }) });
    api.put.mockRejectedValueOnce(new Error("network"));
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    fireEvent.click(await screen.findByTestId("option-group-new"));
    fireEvent.change(screen.getByTestId("option-group-name"), { target: { value: "רטבים" } });
    fireEvent.change(screen.getByTestId("option-name"), { target: { value: "טחינה" } });
    fireEvent.click(screen.getByTestId("option-group-save"));
    expect(await screen.findByText("save_failed")).toBeTruthy();
    expect(screen.getByTestId("option-group-row")).toBeTruthy();
    api.put.mockResolvedValue({ data: group(G1, "רטבים", { product_ids: [] }) });
    fireEvent.click(screen.getByTestId("option-group-save"));
    await waitFor(() => expect(screen.queryByTestId("option-group-editor")).toBeNull());
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.put.mock.calls.map((c) => c[0])).toContain(`/producers/me/option-groups/${G1}`);
    expect(screen.getAllByTestId("option-group-row")).toHaveLength(1);
  });
});

describe("OptionGroupsPanel layout (MEH-4606)", () => {
  const three = [
    { id: O1, name: "ביצה", price_agorot: 0, in_stock: true },
    { id: "0d000000-0000-4000-8000-00000000000d", name: "גבינה צהובה", price_agorot: 0, in_stock: false },
    { id: "0d000000-0000-4000-8000-0000000000aa", name: "אבוקדו", price_agorot: 0, in_stock: true },
  ];

  it("the add-ons are one even grid: every tile is a grid cell with its switch at the end", async () => {
    api.get.mockResolvedValue({ data: [group(G1, "תוספות", { options: three })] });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    const grid = await screen.findByTestId("option-stock-grid");
    expect(grid.className.split(" ")).toEqual(expect.arrayContaining(["grid", "grid-cols-2", "sm:grid-cols-3"]));
    const tiles = within(grid).getAllByTestId("option-stock-tile");
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) {
      expect(tile.className).toContain("justify-between");
      expect(tile.lastElementChild?.getAttribute("role")).toBe("switch");
    }
  });

  it("a new group is added by the one add button, right above the row that closes the panel", async () => {
    api.get.mockResolvedValue({ data: [group(G1, "רטבים")] });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    const add = await screen.findByTestId("option-group-new");
    const done = screen.getByTestId("option-groups-done");
    expect(done.parentElement?.hasAttribute("data-action-row")).toBe(true);
    expect(add.nextElementSibling).toBe(done.parentElement);
    // components/ActionButton.jsx AddButton, as wide as the list above it
    for (const look of ["w-full", "border-dashed"]) expect(add.className.split(" ")).toContain(look);
    expect(done.className).toContain("rounded-full");
  });

  it("at the cap: no add action, the cap line outside the row, «done» alone in it", async () => {
    const many = Array.from({ length: MAX_GROUPS }, (_, i) =>
      group(`0b000000-0000-4000-8000-${String(i).padStart(12, "0")}`, `קבוצה ${i}`));
    api.get.mockResolvedValue({ data: many });
    render(<OptionGroupsPanel products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("option-groups-open"));
    const done = await screen.findByTestId("option-groups-done");
    expect(screen.queryByTestId("option-group-new")).toBeNull();
    const row = done.parentElement;
    expect(row?.hasAttribute("data-action-row")).toBe(true);
    expect(row?.children).toHaveLength(1);
    const cap = screen.getByText((text) => text.startsWith("groups_cap"));
    expect(row?.contains(cap)).toBe(false);
  });
});

describe("relinked / templateDraft", () => {
  it("keeps a dish's group in place, adds it at the end, or removes it", () => {
    const a = group(G1, "א");
    const b = group(G2, "ב");
    const dishes = [{ id: P1, name: "x", option_groups: [a, b] }, { id: P2, name: "y", option_groups: [] }];
    const moved = relinked(dishes, G1, { ...a, name: "א2", product_ids: [P1, P2] });
    expect(moved[0].option_groups.map((g) => g.name)).toEqual(["א2", "ב"]);
    expect(moved[1].option_groups.map((g) => g.name)).toEqual(["א2"]);
    expect(relinked(dishes, G1, null)[0].option_groups.map((g) => g.id)).toEqual([G2]);
  });

  it("an example becomes a draft with its rule and its add-ons", () => {
    const d = templateDraft((k) => (k.endsWith("_options") ? " פיתה , לאפה ," : k), "bread", "one_required");
    expect(d.rule).toBe("one_required");
    expect(d.rows.map((r) => r.name)).toEqual(["פיתה", "לאפה"]);
  });
});

describe("ProductOptionGroupsField", () => {
  it("0 groups in the business: says where to add them, no save button", async () => {
    api.get.mockResolvedValue({ data: [] });
    render(<ProductOptionGroupsField productId={P1} linked={[]} onSaved={() => {}} />);
    expect(await screen.findByTestId("product-option-groups-none")).toBeTruthy();
    expect(screen.queryByTestId("product-option-groups-save")).toBeNull();
  });

  it("many: ticks what the dish has, saves in the library's order", async () => {
    api.get.mockResolvedValue({ data: [group(G1, "רטבים"), group(G2, "לחם")] });
    api.put.mockResolvedValue({ data: [group(G1, "רטבים"), group(G2, "לחם")] });
    const onSaved = vi.fn();
    render(<ProductOptionGroupsField productId={P1} linked={[{ id: G2 }]} onSaved={onSaved} />);
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes.map((b) => b.checked)).toEqual([false, true]);
    fireEvent.click(boxes[0]);
    fireEvent.click(screen.getByTestId("product-option-groups-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith(`/products/${P1}/option-groups`, { group_ids: [G1, G2], seen: { group_ids: [G2] } });
  });

  it("orderedIds follows the library, not the click order", () => {
    expect(orderedIds([{ id: "a" }, { id: "b" }, { id: "c" }], new Set(["c", "a"]))).toEqual(["a", "c"]);
  });
});
