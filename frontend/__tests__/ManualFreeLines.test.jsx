// MEH-4518 stage B — the owner adds to an order she took by phone a line
// that is not on her menu: a name, a quantity and the price she agreed.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), Link: ({ children, href, ...rest }) => <a href={String(href)} {...rest}>{children}</a> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/auth-context", () => {
  const auth = { user: null };
  return { useOptionalAuth: () => auth };
});

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import FreeLines from "@/components/dashboard/orders/FreeLines";
import { addFreeLine, clearFreeLines, freeItemsBody, readFreeLine, useFreeLines } from "@/lib/manual-free-lines";
import { PreviewModeProvider } from "@/lib/preview-mode";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345678",
  products: [
    {
      id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
      price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
    },
  ],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const tf = he.producer.detail.order_sheet.free_line;
const CAKE = { name: "עוגת יום הולדת", qty: 1, priceAgorot: 25000 };

function wrap(tree, manual = true) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <PreviewModeProvider ownerOrderMenu manualOrder={manual}>{tree}</PreviewModeProvider>
    </NextIntlClientProvider>,
  );
}

function Page() {
  return <FreeLines lines={useFreeLines()} hint />;
}

const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe("readFreeLine (the server's bounds)", () => {
  it("takes a name, a quantity and a price in shekels", () => {
    expect(readFreeLine({ name: "  עוגת   שוקולד ", qty: "2", price: "120.5" })).toEqual({ line: { name: "עוגת שוקולד", qty: 2, priceAgorot: 12050 } });
    expect(readFreeLine({ name: "פת", qty: "99", price: "" })).toEqual({ line: { name: "פת", qty: 99, priceAgorot: 0 } });
  });

  it("counts letters in any script, as the server does (MEH-4467)", () => {
    for (const name of ["Торт", "كعكة", "Tarte"]) {
      expect(readFreeLine({ name, qty: "1", price: "10" }).line?.name).toBe(name);
    }
    for (const name of ["12", "ــــ", "??"]) {
      expect(readFreeLine({ name, qty: "1", price: "10" }).line).toBeUndefined();
    }
  });

  it("names the field that is wrong", () => {
    expect(readFreeLine({ name: "א", qty: "1", price: "5" })).toEqual({ error: "name" });
    expect(readFreeLine({ name: "12", qty: "1", price: "5" })).toEqual({ error: "name" });
    expect(readFreeLine({ name: "עוגה", qty: "0", price: "5" })).toEqual({ error: "qty" });
    expect(readFreeLine({ name: "עוגה", qty: "100", price: "5" })).toEqual({ error: "qty" });
    expect(readFreeLine({ name: "עוגה", qty: "1.5", price: "5" })).toEqual({ error: "qty" });
    expect(readFreeLine({ name: "עוגה", qty: "1", price: "-1" })).toEqual({ error: "price" });
    expect(readFreeLine({ name: "עוגה", qty: "1", price: "abc" })).toEqual({ error: "price" });
  });

  it("puts no field in the body when there are no lines", () => {
    expect(freeItemsBody([])).toEqual({});
    expect(freeItemsBody([{ ...CAKE, id: "x" }])).toEqual({ free_items: [{ name: CAKE.name, qty: 1, unit_price_agorot: 25000 }] });
  });
});

describe("FreeLines on the manual order page", () => {
  beforeEach(() => act(() => clearFreeLines()));

  it("none, closed: the hint and the button; open: the form, and Cancel closes it", () => {
    wrap(<Page />);
    expect(screen.getByTestId("free-lines")).toHaveAttribute("data-count", "0");
    expect(screen.getByText(tf.hint)).toBeInTheDocument();
    expect(screen.queryByTestId("free-line-form")).toBeNull();
    fireEvent.click(screen.getByTestId("free-line-open"));
    expect(screen.getByTestId("free-line-form")).toBeInTheDocument();
    expect(screen.queryByText(tf.hint)).toBeNull();
    fireEvent.click(screen.getByText(he.dashboard.producer.orders.staff_leave_cancel));
    expect(screen.queryByTestId("free-line-form")).toBeNull();
  });

  it("a wrong field says why and adds nothing", () => {
    wrap(<Page />);
    fireEvent.click(screen.getByTestId("free-line-open"));
    type("free-line-name", "א");
    fireEvent.click(screen.getByTestId("free-line-add"));
    expect(screen.getByText(tf.error_name)).toBeInTheDocument();
    expect(screen.queryAllByTestId("free-line")).toHaveLength(0);
  });

  it.each(["free-line-price", "free-line-name"])("Enter in %s adds nothing while the price cannot be read", (field) => {
    wrap(<Page />);
    fireEvent.click(screen.getByTestId("free-line-open"));
    type("free-line-name", "עוגת יום הולדת");
    const price = screen.getByTestId("free-line-price");
    Object.defineProperty(price, "validity", { value: { badInput: true } }); // «12-5»
    price.reportValidity = vi.fn();
    fireEvent.keyDown(screen.getByTestId(field), { key: "Enter" });
    expect(price.reportValidity).toHaveBeenCalledOnce();
    expect(screen.queryAllByTestId("free-line")).toHaveLength(0);
  });

  it("one line, then many (Enter adds too), each with its own remove", () => {
    wrap(<Page />);
    fireEvent.click(screen.getByTestId("free-line-open"));
    type("free-line-name", "עוגת יום הולדת");
    type("free-line-price", "250");
    fireEvent.click(screen.getByTestId("free-line-add"));
    // One, closed again.
    expect(screen.getAllByTestId("free-line")).toHaveLength(1);
    expect(screen.queryByTestId("free-line-form")).toBeNull();
    expect(screen.getByTestId("free-line")).toHaveTextContent("עוגת יום הולדת");
    // Many: the second by Enter in a field.
    fireEvent.click(screen.getByTestId("free-line-open"));
    type("free-line-name", "נרות");
    type("free-line-qty", "3");
    fireEvent.keyDown(screen.getByTestId("free-line-qty"), { key: "Enter" });
    const rows = screen.getAllByTestId("free-line");
    expect(rows).toHaveLength(2);
    expect(screen.getByTestId("free-lines")).toHaveAttribute("data-count", "2");
    fireEvent.click(within(rows[0]).getByTestId("free-line-remove"));
    expect(screen.getAllByTestId("free-line").map((r) => r.textContent)).toEqual([expect.stringContaining("נרות")]);
  });
});

describe("OrderSheet sends the free lines on the owner's routes", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    push.mockReset();
    forgetOrderDrafts();
    act(() => clearFreeLines());
  });

  it("an order of free lines only: quoted and sent with free_items, then cleared", async () => {
    vi.mocked(api.post).mockImplementation(async (path) => {
      if (path.endsWith("/quote")) return { data: { subtotal_agorot: 25000, delivery_fee_agorot: 0, total_agorot: 25000, has_estimate: false } };
      return { data: { id: "0b000000-0000-4000-8000-00000000000b", status_token: "t".repeat(40) } };
    });
    act(() => addFreeLine(CAKE));
    wrap(<OrderSheet producer={{ id: PRODUCER, name: "מאפייה" }} menu={MENU} picks={{}} onClose={() => {}} />);
    expect(screen.getAllByTestId("free-line")).toHaveLength(1);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/manual/quote", expect.objectContaining({ items: [], free_items: [{ name: CAKE.name, qty: 1, unit_price_agorot: 25000 }] })));
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).not.toBeDisabled());
    type("order-sheet-name", "יוסי");
    type("order-sheet-phone", "0501234567");
    await act(async () => {
      fireEvent.submit(screen.getByTestId("order-sheet-send").closest("form"));
    });
    const [path, body] = vi.mocked(api.post).mock.calls.at(-1);
    expect(path).toBe("/producers/me/product-orders/manual");
    expect(body.free_items).toEqual([{ name: CAKE.name, qty: 1, unit_price_agorot: 25000 }]);
    expect(screen.queryAllByTestId("free-line")).toHaveLength(0);
  });

  it("a buyer's sheet never shows or sends them (control)", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false } });
    act(() => addFreeLine(CAKE));
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER, name: "מאפייה" }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(screen.queryByTestId("free-lines")).toBeNull();
    for (const [, body] of vi.mocked(api.post).mock.calls) expect(body).not.toHaveProperty("free_items");
  });
});

describe("Removing the last menu line keeps the sheet while free lines remain", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: { subtotal_agorot: 0, delivery_fee_agorot: 0, total_agorot: 0, has_estimate: false } });
    forgetOrderDrafts();
    act(() => clearFreeLines());
  });
  // The bread is made on no day: the sheet offers to take it out (MEH-3618).
  const closed = { ...MENU, products: [{ ...MENU.products[0], available_weekdays: 0 }], slots: [{ ...MENU.slots[0], start: "2027-01-08T08:00:00Z", end: "2027-01-08T09:00:00Z" }] };
  const open = (onClose) => {
    const onChange = vi.fn();
    wrap(<OrderSheet producer={{ id: PRODUCER, name: "מאפייה" }} menu={closed} picks={{ [BREAD]: 1 }} onChange={onChange} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("order-sheet-day-conflict-remove"));
    expect(onChange).toHaveBeenCalledWith(BREAD, 0);
  };

  it("with a free line: the line goes, the sheet stays", () => {
    act(() => addFreeLine(CAKE));
    const onClose = vi.fn();
    open(onClose);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("with none: the sheet closes, as before (control)", () => {
    const onClose = vi.fn();
    open(onClose);
    expect(onClose).toHaveBeenCalled();
  });
});
