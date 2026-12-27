// MEH-4572 chunk E — «אזל המלאי» in the owner's decline dialog can also mark
// the order's dishes and add-ons sold out on the site.
// Cells: reason stock / other × choices 0 / 1 / many × owner / staff ×
// nothing ticked / some ticked.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import { DeclineDialog } from "@/components/dashboard/orders/OrderDialogs";
import { soldOutChoices } from "@/lib/product-orders";

const a = he.dashboard.producer.orders.actions;
const ORDER = {
  id: "ord-1",
  status: "pending",
  can_mark_sold_out: true,
  items: [
    { product_id: "p-sabich", name: "סביח", options: [{ id: "o-egg", group: "תוספות", name: "ביצה" }, { id: "o-amba", group: "רטבים", name: "עמבה" }] },
    { product_id: "p-sabich", name: "סביח", options: [{ id: "o-egg", group: "תוספות", name: "ביצה" }] },
    { product_id: "p-salad", name: "סלט", options: [] },
    { product_id: null, name: "מנה שנמחקה", options: [{ group: "ישן", name: "בלי מזהה" }] },
  ],
};

const wrap = (/** @type {any} */ order) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <DeclineDialog order={order} onClose={() => {}} onDone={() => {}} />
    </NextIntlClientProvider>,
  );

const submit = () => fireEvent.submit(screen.getByTestId("order-decline-dialog").closest("form") ?? screen.getByTestId("order-decline-dialog"));

describe("soldOutChoices", () => {
  it("lists each dish and add-on once, and leaves out what has no id", () => {
    expect(soldOutChoices(ORDER)).toEqual({
      dishes: [{ id: "p-sabich", name: "סביח" }, { id: "p-salad", name: "סלט" }],
      addOns: [{ id: "o-egg", name: "ביצה", group: "תוספות" }, { id: "o-amba", name: "עמבה", group: "רטבים" }],
    });
    expect(soldOutChoices({ items: [] })).toEqual({ dishes: [], addOns: [] });
  });
});

describe("DeclineDialog — «אזל המלאי»", () => {
  beforeEach(() => {
    api.post.mockReset();
    api.post.mockResolvedValue({ data: { ...ORDER, status: "declined" } });
  });

  it("offers the order's dishes and add-ons, none ticked, and sends only what was ticked", async () => {
    wrap(ORDER);
    const box = screen.getByTestId("decline-sold-out");
    expect(box).toHaveTextContent(a.sold_out_title);
    const ticks = box.querySelectorAll("input[type=checkbox]");
    expect(ticks).toHaveLength(4);
    ticks.forEach((t) => expect(t).not.toBeChecked());
    fireEvent.click(screen.getByLabelText("סביח"));
    fireEvent.click(screen.getByLabelText("ביצה (תוספת, תוספות)"));
    submit();
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toMatch(/\/decline$/);
    expect(body).toEqual({ note: a.reason_stock, sold_out_product_ids: ["p-sabich"], sold_out_option_ids: ["o-egg"] });
  });

  it("nothing ticked sends the note alone", async () => {
    wrap(ORDER);
    submit();
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toEqual({ note: a.reason_stock });
  });

  // MEH-3976: ready reasons, so a busy business does not have to type one.
  it.each(["reason_busy", "reason_closing"])("%s is sent in its own words, with nothing to type", async (key) => {
    wrap(ORDER);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: key } });
    expect(screen.queryByTestId("decline-sold-out")).toBeNull();
    expect(screen.queryByLabelText(a.reason_text)).toBeNull();
    submit();
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toEqual({ note: a[key] });
  });

  it("another reason hides the list and drops anything ticked", async () => {
    wrap(ORDER);
    fireEvent.click(screen.getByLabelText("סלט"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "reason_full" } });
    expect(screen.queryByTestId("decline-sold-out")).toBeNull();
    // back to «אזל המלאי»: the earlier tick is gone
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "reason_stock" } });
    expect(screen.getByLabelText("סלט")).not.toBeChecked();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "reason_full" } });
    submit();
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toEqual({ note: a.reason_full });
  });

  it("one dish: one box", () => {
    wrap({ ...ORDER, items: [ORDER.items[2]] });
    expect(screen.getByTestId("decline-sold-out").querySelectorAll("input")).toHaveLength(1);
  });

  it("staff, or nothing with an id: no list", () => {
    const { unmount } = wrap({ ...ORDER, can_mark_sold_out: false });
    expect(screen.queryByTestId("decline-sold-out")).toBeNull();
    unmount();
    wrap({ ...ORDER, items: [ORDER.items[3]] });
    expect(screen.queryByTestId("decline-sold-out")).toBeNull();
  });
});
