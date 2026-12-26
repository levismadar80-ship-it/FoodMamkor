/**
 * MEH-3180: the receipts Mehamakor issued, on the business's billing page.
 * States: none · one · many · failed, then read again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import BillingReceipts from "@/components/producer/BillingReceipts";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get } }));

const receipt = (n, changes = {}) => ({
  id: `3f2504e0-4f89-41d3-9a0c-0305e82c33${String(n).padStart(2, "0")}`,
  kind: "receipt",
  number: String(1040 + n),
  issued_on: "2027-02-10",
  amount_agorot: 4900,
  month: "2027-01",
  document_url: `https://receipts.example.com/${1040 + n}`,
  ...changes,
});
const mount = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <BillingReceipts />
    </NextIntlClientProvider>,
  );
const show = (rows) => {
  get.mockResolvedValue({ data: rows });
  return mount();
};

beforeEach(() => get.mockReset());

describe("BillingReceipts", () => {
  it("shows nothing while no receipt was issued", async () => {
    const { container } = show([]);
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/me/billing/receipts"));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("shows one receipt with its month, sum and document", async () => {
    show([receipt(1)]);
    const row = await screen.findByTestId("billing-receipt");
    expect(row).toHaveTextContent("קבלה מספר 1041");
    expect(row).toHaveTextContent("ינואר 2027");
    expect(row).toHaveTextContent("49");
    const link = within(row).getByRole("link", { name: "צפייה והורדה, קבלה מספר 1041" });
    expect(link).toHaveAttribute("href", "https://receipts.example.com/1041");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("names a refund, and leaves out a month it is not about", async () => {
    show([receipt(2, { kind: "refund", month: null }), receipt(1)]);
    const [refund] = await screen.findAllByTestId("billing-receipt");
    expect(refund).toHaveTextContent("החזר כספי אליכם, מסמך 1042");
    expect(refund).not.toHaveTextContent("ינואר");
    expect(screen.getAllByTestId("billing-receipt")).toHaveLength(2);
  });

  it("says so when the list did not load, and reads it again", async () => {
    get.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ data: [receipt(1)] });
    mount();
    const error = await screen.findByTestId("billing-receipts-error");
    fireEvent.click(within(error).getByRole("button"));
    expect(await screen.findByTestId("billing-receipt")).toBeInTheDocument();
  });
});
