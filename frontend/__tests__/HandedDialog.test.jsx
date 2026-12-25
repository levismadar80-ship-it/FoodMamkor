/**
 * The owner's «נמסרה ללקוח» dialog asks for the code only where the buyer has one:
 * a parcel's order page shows no code (real-screens check 23/12).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HandedDialog } from "@/components/dashboard/orders/OrderDialogs";
import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const LABEL = "קוד מהלקוח, מופיע לו בעמוד ההזמנה (לא חובה)";

/** @param {string} fulfilment */
const open = (fulfilment) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <HandedDialog order={{ id: "o1", fulfilment }} onClose={() => {}} onDone={() => {}} />
    </NextIntlClientProvider>,
  );

afterEach(cleanup);

describe("HandedDialog", () => {
  it.each(["pickup", "delivery"])("asks for the code on a %s order, and its button says what happens", (way) => {
    open(way);
    expect(screen.getByLabelText(LABEL)).toBeTruthy();
    expect(screen.getByRole("button", { name: "נמסרה ללקוח" })).toBeTruthy();
  });

  it("asks for no code on a parcel", () => {
    open("shipping");
    expect(screen.queryByLabelText(LABEL)).toBeNull();
    expect(screen.getByRole("button", { name: "נמסרה ללקוח" })).toBeTruthy();
  });
});
