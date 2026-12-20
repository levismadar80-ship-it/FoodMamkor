// Baymard 20/12: a wrong phone number in the order sheet is said in words
// once she leaves the field, not only by a grey «שליחת קוד» button; the
// words go away the moment the number is right, and an empty field says
// nothing (the send button's own hint covers it).
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import OrderSheetPhone from "@/components/public/OrderSheetPhone";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const t = he.producer.detail.order_sheet;

function Harness() {
  const [form, setForm] = useState({ phone: "", code: "" });
  return (
    <OrderSheetPhone producerId={PRODUCER} phone={form.phone} code={form.code} onChange={(c) => setForm((f) => ({ ...f, ...c }))} />
  );
}

function renderPhone() {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Harness />
    </NextIntlClientProvider>,
  );
  return screen.getByTestId("order-sheet-phone");
}

describe("OrderSheetPhone — a wrong number says why (Baymard 20/12)", () => {
  it("says nothing while she first types, then names the problem when she leaves the field", () => {
    const field = renderPhone();
    fireEvent.change(field, { target: { value: "05012" } });
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
    fireEvent.blur(field);
    const message = screen.getByText(he.error.api.order_destination_bad_phone);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toBe(message.id);
    expect(screen.queryByTestId("order-sheet-phone-help")).toBeNull();
  });

  it("drops the message once the number is right, and the help line comes back", () => {
    const field = renderPhone();
    fireEvent.change(field, { target: { value: "05012" } });
    fireEvent.blur(field);
    fireEvent.change(field, { target: { value: "0501234567" } });
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBe(screen.getByTestId("order-sheet-phone-help").id);
  });

  it.each(["0501234567", "+972501234567"])("allows a guest to ask for a code with %s", (phone) => {
    const field = renderPhone();
    fireEvent.change(field, { target: { value: phone } });
    fireEvent.blur(field);
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
    expect(screen.getByTestId("order-sheet-send-code")).not.toBeDisabled();
  });

  it("an empty field left behind gets no message", () => {
    const field = renderPhone();
    fireEvent.blur(field);
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
  });
});
