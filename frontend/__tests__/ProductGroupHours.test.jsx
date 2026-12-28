/**
 * MEH-4572 chunk D — the owner sets a menu group's serving hours in
 * «סידור וקבוצות». Cells: no hours × closed («כל היום») · open × pick both ×
 * save (the whole list goes, hours on that group) · end before start
 * (error, save off) · hours set × closed (the range) · clear (null sent).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductOrganizer from "@/components/ProductOrganizer";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const O = he.settings.products.organize;
const prods = [{ id: "a", name: "שקשוקה", position: 0, group_id: "g1" }, { id: "b", name: "פסטה", position: 1, group_id: "g2" }];
const BREAKFAST = { start: "08:00", end: "12:00" };

async function open(groups) {
  api.get.mockResolvedValue({ data: groups });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductOrganizer products={prods} onProductsChange={vi.fn()} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByTestId("product-organizer-open"));
  return screen.findAllByTestId("product-group-row");
}

const pick = (row, testId, hh, mm = "00") => {
  fireEvent.change(within(row).getByTestId(`${testId}-hour`), { target: { value: hh } });
  fireEvent.change(within(row).getByTestId(`${testId}-minute`), { target: { value: mm } });
};

beforeEach(() => vi.clearAllMocks());

describe("group serving hours (MEH-4572)", () => {
  it("no hours: the closed line says «כל היום»; picking both and saving sends the list with that group's hours", async () => {
    api.put.mockResolvedValue({ data: [{ id: "g1", name: "בוקר", hours: BREAKFAST }, { id: "g2", name: "ערב" }] });
    const [row] = await open([{ id: "g1", name: "בוקר" }, { id: "g2", name: "ערב" }]);
    const line = within(row).getByTestId("product-group-hours-open");
    expect(line).toHaveTextContent(O.group_hours_none);
    fireEvent.click(line);
    expect(within(row).getByTestId("product-group-hours-save")).toBeDisabled();
    pick(row, "product-group-hours-from", "08");
    pick(row, "product-group-hours-to", "12");
    fireEvent.click(within(row).getByTestId("product-group-hours-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const [url, body] = api.put.mock.calls[0];
    expect(url).toBe("/producers/me/product-groups");
    expect(body.groups.find((g) => g.id === "g1").hours).toEqual(BREAKFAST);
    expect(body.groups.find((g) => g.id === "g2").hours).toBeUndefined();
    await waitFor(() => expect(within(screen.getAllByTestId("product-group-row")[0]).getByTestId("product-group-hours-open")).toHaveTextContent("08:00"));
  });

  it("an end before the start: an error, and save stays off", async () => {
    const [row] = await open([{ id: "g1", name: "בוקר" }]);
    fireEvent.click(within(row).getByTestId("product-group-hours-open"));
    pick(row, "product-group-hours-from", "12");
    pick(row, "product-group-hours-to", "08");
    expect(within(row).getByText(O.group_hours_bad)).toBeInTheDocument();
    expect(within(row).getByTestId("product-group-hours-save")).toBeDisabled();
  });

  it("hours set: the closed line names them, and «clear» sends null", async () => {
    api.put.mockResolvedValue({ data: [{ id: "g1", name: "בוקר" }] });
    const [row] = await open([{ id: "g1", name: "בוקר", hours: BREAKFAST }]);
    const line = within(row).getByTestId("product-group-hours-open");
    expect(line).toHaveTextContent("08:00");
    expect(line).toHaveTextContent("12:00");
    fireEvent.click(line);
    fireEvent.click(within(row).getByTestId("product-group-hours-clear"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].groups[0].hours).toBeNull();
  });

  it("many groups × closed: each line says its own hours; a rename sends no hours, so a stale tab never clears them", async () => {
    api.put.mockResolvedValue({ data: [{ id: "g1", name: "בוקר", hours: BREAKFAST }, { id: "g2", name: "ערב חדש" }] });
    const rows = await open([{ id: "g1", name: "בוקר", hours: BREAKFAST }, { id: "g2", name: "ערב", hours: null }]);
    expect(within(rows[0]).getByTestId("product-group-hours-open")).toHaveTextContent("08:00");
    expect(within(rows[1]).getByTestId("product-group-hours-open")).toHaveTextContent(O.group_hours_none);
    const name = within(rows[1]).getByTestId("product-group-name");
    fireEvent.change(name, { target: { value: "ערב חדש" } });
    fireEvent.blur(name);
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    for (const g of api.put.mock.calls[0][1].groups) expect(g).not.toHaveProperty("hours");
  });

  it("many groups × open: the pickers carry the group's name, and cancel closes and returns focus", async () => {
    const rows = await open([{ id: "g1", name: "בוקר" }, { id: "g2", name: "ערב" }]);
    const opener = within(rows[1]).getByTestId("product-group-hours-open");
    fireEvent.click(opener);
    expect(opener).toHaveAttribute("aria-expanded", "true");
    expect(within(rows[1]).getByRole("group", { name: `${O.group_hours_from} · ערב` })).toBeInTheDocument();
    expect(within(rows[0]).queryByTestId("product-group-hours")).toBeNull();
    fireEvent.click(within(rows[1]).getByRole("button", { name: O.group_hours_cancel }));
    expect(within(rows[1]).queryByTestId("product-group-hours")).toBeNull();
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(opener);
  });
});
