// MEH-4015 (review finding): the order sheet sends the phone as typed to
// /product-orders, whose schema caps it at 20 characters BEFORE it strips
// non-digits. A pasted number carries invisible direction marks, so the field
// drops them on input — the buyer sees the same digits, the server gets fewer
// characters.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { startHumanCheck } = vi.hoisted(() => ({ startHumanCheck: vi.fn() }));
vi.mock("@/lib/human-check", async (original) => ({ ...(await original()), startHumanCheck }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import OrderSheetPhone from "@/components/public/OrderSheetPhone";
import { PreviewModeProvider } from "@/lib/preview-mode";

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

describe("OrderSheetPhone — the robot check starts while the number is typed", () => {
  // It is there so the token is ready by «send code». Where no code is sent, no check runs.
  it.each([
    ["a customer who will need a code", {}, false, true],
    ["a customer whose phone is verified", { verified: true }, false, false],
    ["the owner's preview", {}, true, false],
  ])("%s", async (_, props, preview, starts) => {
    startHumanCheck.mockClear();
    const onChange = vi.fn();
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <PreviewModeProvider active={preview}>
          <OrderSheetPhone producerId={PRODUCER} phone="" code="" onChange={onChange} {...props} />
        </PreviewModeProvider>
      </NextIntlClientProvider>,
    );
    await userEvent.setup().type(screen.getByRole("textbox", { name: new RegExp(he.producer.detail.order_sheet.phone) }), "0");
    expect(onChange).toHaveBeenCalledWith({ phone: "0", code: "" });
    expect(startHumanCheck.mock.calls).toEqual(starts ? [["order_phone_code"]] : []);
  });
});
