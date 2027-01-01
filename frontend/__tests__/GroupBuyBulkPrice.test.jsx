// MEH-4446 «הנחת כמות»: the form fields and what they send, the line on the
// group's page, and the line total. Cells: form closed / open empty / open
// half-filled (both required) / removed; page line: none / joinable / closed
// group; line total: below the minimum / at it / bulk not lower than group.
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import he from "../messages/he.json";
import GroupBuyBulkPriceFields, { bulkPricePayload } from "@/components/group-buy/GroupBuyBulkPriceFields";
import GroupBuyBulkOffer from "@/components/group-buy/GroupBuyBulkOffer";
import GroupBuyLineTotal from "@/components/group-buy/GroupBuyLineTotal";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const form = he.group_buys.dashboard.form;

function Harness() {
  const [value, setValue] = useState(null);
  return (
    <>
      <GroupBuyBulkPriceFields value={value} onChange={setValue} />
      <output data-testid="payload">{JSON.stringify(bulkPricePayload(value))}</output>
    </>
  );
}

describe("bulkPricePayload", () => {
  it("closed, empty or half-filled sends neither half", () => {
    const none = { bulk_min_units: null, bulk_price_per_unit: null };
    expect(bulkPricePayload(null)).toEqual(none);
    expect(bulkPricePayload({ units: "", price: "" })).toEqual(none);
    expect(bulkPricePayload({ units: "10", price: "" })).toEqual(none);
  });
  it("both halves are sent as numbers", () => {
    expect(bulkPricePayload({ units: "10", price: "8.5" })).toEqual({ bulk_min_units: 10, bulk_price_per_unit: 8.5 });
  });
});

describe("GroupBuyBulkPriceFields (owner form)", () => {
  it("closed: one button, no fields", () => {
    wrap(<Harness />);
    expect(screen.getByTestId("gb-bulk-open").textContent).toContain(form.bulk_toggle);
    expect(screen.queryByTestId("gb-bulk")).toBeNull();
  });

  it("open: the help, both fields; a started pair makes both required; filled → sent", () => {
    wrap(<Harness />);
    fireEvent.click(screen.getByTestId("gb-bulk-open"));
    expect(screen.getByText(form.bulk_help)).toBeTruthy();
    const units = screen.getByLabelText(form.bulk_units_label);
    expect(screen.getByLabelText(form.tier_price_label)).toBeInTheDocument();
    expect(units.required).toBe(false);
    fireEvent.change(units, { target: { value: "10" } });
    // The label gains a required mark, so re-find the field by its test id.
    expect(screen.getByTestId("gb-bulk-price").required).toBe(true);
    fireEvent.change(screen.getByTestId("gb-bulk-price"), { target: { value: "9" } });
    expect(JSON.parse(screen.getByTestId("payload").textContent)).toEqual({ bulk_min_units: 10, bulk_price_per_unit: 9 });
  });

  it("remove closes it and sends nothing", () => {
    wrap(<Harness />);
    fireEvent.click(screen.getByTestId("gb-bulk-open"));
    fireEvent.change(screen.getByLabelText(form.bulk_units_label), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: form.bulk_remove }));
    expect(screen.queryByTestId("gb-bulk")).toBeNull();
    expect(JSON.parse(screen.getByTestId("payload").textContent).bulk_min_units).toBeNull();
  });
});

const gb = { unit: "ק\"ג", price_per_unit_group: "12.00", bulk_min_units: 10, bulk_price_per_unit: "9.00" };

describe("GroupBuyBulkOffer (group page)", () => {
  it("no quantity discount: nothing", () => {
    const { container } = wrap(<GroupBuyBulkOffer gb={{ ...gb, bulk_min_units: null, bulk_price_per_unit: null }} joinable />);
    expect(container.textContent).toBe("");
  });
  it("joinable: one line with the minimum, unit and price", () => {
    wrap(<GroupBuyBulkOffer gb={gb} joinable />);
    const line = screen.getByTestId("group-buy-bulk-offer").textContent;
    expect(line).toContain("מזמינים 10 \u2068ק\"ג\u2069 או יותר בהזמנה אחת?");
    expect(line).toContain(" 9\u00A0₪ ליחידה.");
  });
  it("a tier already at or below the discount: nothing (no empty promise)", () => {
    const { container } = wrap(<GroupBuyBulkOffer gb={{ ...gb, current_unit_price: "9.00" }} joinable />);
    expect(container.textContent).toBe("");
  });
  it("joining closed: nothing", () => {
    const { container } = wrap(<GroupBuyBulkOffer gb={gb} joinable={false} />);
    expect(container.textContent).toBe("");
  });
});

describe("GroupBuyLineTotal with a quantity discount", () => {
  const total = () => screen.getByTestId("group-buy-line-total").textContent;
  it("below the minimum: the group price", () => {
    wrap(<GroupBuyLineTotal gb={gb} quantity={9} />);
    expect(total()).toContain("108");
  });
  it("at the minimum: the discount on every unit", () => {
    wrap(<GroupBuyLineTotal gb={gb} quantity={10} />);
    expect(total()).toContain("90");
    expect(total()).not.toContain("120");
  });
  it("a discount not below the group price (a tier went lower) is ignored", () => {
    wrap(<GroupBuyLineTotal gb={{ ...gb, price_tiers: [{ min_units: 5, price: "8.00" }], current_unit_price: "8.00" }} quantity={10} />);
    expect(total()).toContain("80");
  });
});
