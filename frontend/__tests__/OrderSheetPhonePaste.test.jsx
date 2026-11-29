// MEH-4015 (review finding): the order sheet sends the phone as typed to
// /product-orders, whose schema caps it at 20 characters BEFORE it strips
// non-digits. A pasted number carries invisible direction marks, so the field
// drops them on input — the buyer sees the same digits, the server gets fewer
// characters.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import OrderSheetPhone from "@/components/public/OrderSheetPhone";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";

describe("OrderSheetPhone — pasted number (MEH-4015)", () => {
  it("drops the direction marks a WhatsApp / contacts copy carries", () => {
    const onChange = vi.fn();
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheetPhone producerId={PRODUCER} phone="" code="" onChange={onChange} />
      </NextIntlClientProvider>,
    );
    const field = screen.getByLabelText(he.producer.detail.order_sheet.phone, { exact: false });
    fireEvent.change(field, { target: { value: "‪+972 (50) 123-4567‬" } });
    expect(onChange).toHaveBeenLastCalledWith({ phone: "+972 (50) 123-4567", code: "" });
  });
});
