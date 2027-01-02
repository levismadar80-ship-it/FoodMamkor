/**
 * MEH-4038 — the business's private note, on an order card and on a customer row.
 *
 * The cells: no note × closed (the «הוספת …» button), a note × closed (the
 * text + «עריכה»), open with no note and open with a note (the field holds it),
 * save (the right URL and body; the card shows the saved note), cancel (the
 * saved note comes back, nothing is sent), a refused save (the field stays
 * open). Rendered with the real he.json.
 *
 * Discrimination: show the add button when a note exists → the «note × closed»
 * case goes red; send the draft untrimmed → the save body case goes red; leave
 * the draft on cancel → the cancel case goes red; PUT to the order route from
 * the customer row → the customer URL case goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrderCustomersCard from "@/components/dashboard/orders/OrderCustomersCard";

const T = he.dashboard.producer.orders.owner_note;
const ID = "0a000000-0000-4000-8000-00000000000a";
const NOTE = "אלרגיה לאגוזים";

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

function order(over = {}) {
  return {
    id: ID,
    producer_id: "7e57a6f0-0000-4000-8000-000000000007",
    status: "confirmed",
    fulfilment: "pickup",
    slot_start: "2026-11-20T07:00:00Z",
    slot_end: "2026-11-20T08:00:00Z",
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    delivery_city: null,
    customer_name: "דנה לוי",
    customer_phone: "972501234567",
    delivery_address: null,
    note: null,
    proposal: null,
    created_at: "2026-11-18T10:00:00Z",
    expires_at: null,
    age_declared: false,
    has_estimate: false,
    repeat: null,
    owner_note: null,
    ...over,
  };
}

function card(over = {}) {
  const onChanged = vi.fn();
  wrap(<OrderCard order={order(over)} onChanged={onChanged} />);
  return onChanged;
}

describe("OwnerNoteField on the order card", () => {
  beforeEach(() => {
    api.put.mockReset();
    showToast.success.mockReset();
  });

  it("no note × closed: only the add button", () => {
    card();
    // MEH-4518: on the card it is a cell of the footer bar, so it carries the
    // short title; the field's own «הוספת …» button is for the customer row.
    expect(screen.getByTestId("owner-note-add").textContent).toBe(T.order_title);
    expect(screen.getByTestId("owner-note-add").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("owner-note-shown")).toBeNull();
    expect(screen.queryByTestId("owner-note-input")).toBeNull();
  });

  it("note × closed: the note and «עריכה», no add button", () => {
    card({ owner_note: NOTE });
    expect(screen.getByTestId("owner-note-shown").textContent).toContain(T.order_title);
    expect(screen.getByTestId("owner-note-text").textContent).toContain(NOTE);
    expect(screen.getByTestId("owner-note-edit").textContent).toBe(he.admin.common.edit);
    expect(screen.queryByTestId("owner-note-add")).toBeNull();
  });

  it("open with no note: an empty labelled field, capped at 500", () => {
    card();
    fireEvent.click(screen.getByTestId("owner-note-add"));
    const input = screen.getByLabelText(T.order_label);
    expect(input.value).toBe("");
    expect(input.getAttribute("maxlength")).toBe("500");
    expect(input.getAttribute("placeholder")).toBe(T.placeholder);
    expect(screen.getByTestId("owner-note-save").textContent).toBe(he.dashboard.producer.orders.settings.save);
    expect(screen.getByTestId("owner-note-cancel").textContent).toBe(he.admin.common.cancel);
  });

  it("open with a note: the field holds it", () => {
    card({ owner_note: NOTE });
    fireEvent.click(screen.getByTestId("owner-note-edit"));
    expect(screen.getByLabelText(T.order_label).value).toBe(NOTE);
  });

  it("save PUTs the trimmed note and the card shows the saved note", async () => {
    api.put.mockResolvedValueOnce({ data: order({ owner_note: NOTE }) });
    const onChanged = card();
    fireEvent.click(screen.getByTestId("owner-note-add"));
    fireEvent.change(screen.getByLabelText(T.order_label), { target: { value: `  ${NOTE}  ` } });
    fireEvent.click(screen.getByTestId("owner-note-save"));
    await waitFor(() => expect(screen.queryByTestId("owner-note-open")).toBeNull());
    expect(api.put).toHaveBeenCalledWith(`/producers/me/product-orders/${ID}/owner-note`, { note: NOTE, seen: { note: null } });
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ owner_note: NOTE }));
    expect(showToast.success).toHaveBeenCalledWith(T.saved);
  });

  it("an emptied field clears the note (null, not an empty string)", async () => {
    api.put.mockResolvedValueOnce({ data: order({ owner_note: null }) });
    card({ owner_note: NOTE });
    fireEvent.click(screen.getByTestId("owner-note-edit"));
    fireEvent.change(screen.getByLabelText(T.order_label), { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("owner-note-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith(`/producers/me/product-orders/${ID}/owner-note`, { note: null, seen: { note: NOTE } }));
  });

  it("a colleague's note that arrives while she writes: the save still says what she opened", async () => {
    api.put.mockRejectedValueOnce({ response: { status: 409, data: { detail: { code: "edit_conflict", message: "x" } } } });
    const ui = (note) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderCard order={order({ owner_note: note })} onChanged={() => {}} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui(null));
    fireEvent.click(screen.getByTestId("owner-note-add"));
    fireEvent.change(screen.getByLabelText(T.order_label), { target: { value: "לארוז בנפרד" } });
    rerender(ui(NOTE)); // the board refreshed under the open box
    fireEvent.click(screen.getByTestId("owner-note-save"));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(`/producers/me/product-orders/${ID}/owner-note`, { note: "לארוז בנפרד", seen: { note: null } }),
    );
    // Refused: what she wrote is still there.
    expect(screen.getByLabelText(T.order_label).value).toBe("לארוז בנפרד");
  });

  it("cancel restores the saved note and sends nothing", () => {
    card({ owner_note: NOTE });
    fireEvent.click(screen.getByTestId("owner-note-edit"));
    fireEvent.change(screen.getByLabelText(T.order_label), { target: { value: "טיוטה" } });
    fireEvent.click(screen.getByTestId("owner-note-cancel"));
    expect(screen.getByTestId("owner-note-text").textContent).toContain(NOTE);
    fireEvent.click(screen.getByTestId("owner-note-edit"));
    expect(screen.getByLabelText(T.order_label).value).toBe(NOTE);
    expect(api.put).not.toHaveBeenCalled();
  });

  it("a refused save keeps the field open with the draft", async () => {
    api.put.mockRejectedValueOnce({ response: { status: 404, data: { detail: "ההזמנה לא נמצאה" } } });
    card();
    fireEvent.click(screen.getByTestId("owner-note-add"));
    fireEvent.change(screen.getByLabelText(T.order_label), { target: { value: NOTE } });
    fireEvent.click(screen.getByTestId("owner-note-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("owner-note-save").getAttribute("aria-busy")).not.toBe("true"));
    expect(screen.getByLabelText(T.order_label).value).toBe(NOTE);
    expect(showToast.success).not.toHaveBeenCalled();
  });
});

describe("OwnerNoteField on a customer row", () => {
  beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset();
  });

  const customer = (phone, note = null) => ({
    name: "דנה",
    phone,
    order_count: 1,
    last_order_at: "2026-11-19T08:00:00Z",
    note,
  });

  it("each row has its own note: one closed with text, one with the add button", async () => {
    api.get.mockResolvedValueOnce({ data: { customers: [customer("972500000001", NOTE), customer("972500000002")] } });
    wrap(<OrderCustomersCard />);
    const rows = await screen.findAllByTestId("orders-customers-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('[data-testid="owner-note-text"]').textContent).toContain(NOTE);
    expect(rows[1].querySelector('[data-testid="owner-note-add"]').textContent).toBe(T.customer_add);
  });

  it("save PUTs the customer route with the row's phone and shows the note", async () => {
    api.get.mockResolvedValueOnce({ data: { customers: [customer("972500000002")] } });
    api.put.mockResolvedValueOnce({ data: { phone: "972500000002", note: NOTE } });
    wrap(<OrderCustomersCard />);
    fireEvent.click(await screen.findByTestId("owner-note-add"));
    fireEvent.change(screen.getByLabelText(T.customer_label), { target: { value: NOTE } });
    fireEvent.click(screen.getByTestId("owner-note-save"));
    expect((await screen.findByTestId("owner-note-text")).textContent).toContain(NOTE);
    expect(api.put).toHaveBeenCalledWith("/producers/me/product-orders/customers/note", {
      phone: "972500000002",
      note: NOTE,
      seen: { note: null },
    });
  });
});
