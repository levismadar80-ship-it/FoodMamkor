// slk item 2 stage C: the tiers block on a group's page, the form rows, and
// what the form sends. Cells: 0 tiers / tiers with none reached / one reached
// with a next tier / last reached (no next) / frozen final price; form closed
// / open with 1 row / 3 rows (no add button).
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import he from "../messages/he.json";
import GroupBuyPriceTiers from "@/components/group-buy/GroupBuyPriceTiers";
import GroupBuyPriceTiersFields, { priceTiersPayload } from "@/components/group-buy/GroupBuyPriceTiersFields";
import GroupBuyLineTotal from "@/components/group-buy/GroupBuyLineTotal";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

const base = {
  unit: "ק\"ג",
  price_per_unit_group: "12.00",
  price_tiers: [
    { min_units: 30, price: "10.00" },
    { min_units: 60, price: "9.00" },
  ],
  final_price_per_unit: null,
  current_unit_price: "12.00",
  next_tier: { units_needed: 6, price: "10.00" },
};

describe("GroupBuyPriceTiers (public page)", () => {
  it("no tiers: renders nothing", () => {
    const { container } = wrap(<GroupBuyPriceTiers gb={{ ...base, price_tiers: null }} />);
    expect(container.textContent).toBe("");
  });

  it("no tier reached: every row muted, the next tier says how many units are left", () => {
    wrap(<GroupBuyPriceTiers gb={base} />);
    expect(screen.getAllByTestId("group-buy-tier")).toHaveLength(2);
    expect(screen.queryByText((_, el) => el?.getAttribute("data-reached") === "true")).toBeNull();
    expect(screen.getByTestId("group-buy-next-tier").textContent).toContain("עוד 6 ק\"ג בקבוצה");
    expect(screen.getByText(he.group_buys.detail.tiers_final_note)).toBeTruthy();
  });

  it("first tier reached: that row is marked, the next one is announced", () => {
    wrap(<GroupBuyPriceTiers gb={{ ...base, current_unit_price: "10.00", next_tier: { units_needed: 4, price: "9.00" } }} />);
    const rows = screen.getAllByTestId("group-buy-tier");
    expect(rows[0].getAttribute("data-reached")).toBe("true");
    expect(rows[1].getAttribute("data-reached")).toBeNull();
    expect(screen.getByTestId("group-buy-next-tier").textContent).toContain("עוד 4");
  });

  it("last tier reached: no next-tier line", () => {
    wrap(<GroupBuyPriceTiers gb={{ ...base, current_unit_price: "9.00", next_tier: null }} />);
    expect(screen.queryByTestId("group-buy-next-tier")).toBeNull();
  });

  it("a closed group (showNext false): no next-tier line", () => {
    wrap(<GroupBuyPriceTiers gb={base} showNext={false} />);
    expect(screen.queryByTestId("group-buy-next-tier")).toBeNull();
  });

  it("closed with tiers: no next-tier line and no final-price note", () => {
    wrap(<GroupBuyPriceTiers gb={{ ...base, current_unit_price: "9.00", next_tier: null }} showNext={false} />);
    expect(screen.getAllByTestId("group-buy-tier")).toHaveLength(2);
    expect(screen.queryByTestId("group-buy-next-tier")).toBeNull();
    expect(screen.queryByText(he.group_buys.detail.tiers_final_note)).toBeNull();
  });

  it("frozen: only the final price", () => {
    wrap(<GroupBuyPriceTiers gb={{ ...base, final_price_per_unit: "9.00" }} />);
    expect(screen.queryByTestId("group-buy-tiers")).toBeNull();
    expect(screen.getByTestId("group-buy-final-price").textContent).toContain("המחיר הסופי");
  });
});

describe("GroupBuyLineTotal with tiers", () => {
  it("uses the price reached so far, not the first group price", () => {
    wrap(<GroupBuyLineTotal gb={{ ...base, current_unit_price: "10.00" }} quantity={2} />);
    expect(screen.getByTestId("group-buy-line-total").textContent).toMatch(/20/);
  });
  it("without tiers keeps the group price", () => {
    wrap(<GroupBuyLineTotal gb={{ ...base, price_tiers: null, current_unit_price: "10.00" }} quantity={2} />);
    expect(screen.getByTestId("group-buy-line-total").textContent).toMatch(/24/);
  });
});

function Harness() {
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  return (
    <>
      <GroupBuyPriceTiersFields rows={rows} onChange={setRows} open={open} onOpen={() => setOpen(true)} />
      <output data-testid="payload">{JSON.stringify(priceTiersPayload(rows))}</output>
    </>
  );
}

describe("GroupBuyPriceTiersFields (dashboard form)", () => {
  it("closed: one button, no rows; opening adds one empty row", () => {
    wrap(<Harness />);
    expect(screen.queryAllByTestId("gb-tier-row")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("gb-tiers-open"));
    expect(screen.getAllByTestId("gb-tier-row")).toHaveLength(1);
    expect(screen.getByTestId("payload").textContent).toBe("null");
  });

  it("filled rows are sent as numbers; at 3 rows the add button goes", () => {
    wrap(<Harness />);
    fireEvent.click(screen.getByTestId("gb-tiers-open"));
    fireEvent.click(screen.getByTestId("gb-tier-add"));
    fireEvent.click(screen.getByTestId("gb-tier-add"));
    expect(screen.getAllByTestId("gb-tier-row")).toHaveLength(3);
    expect(screen.queryByTestId("gb-tier-add")).toBeNull();
    const units = screen.getAllByLabelText(he.group_buys.dashboard.form.tier_units_label);
    const prices = screen.getAllByLabelText(he.group_buys.dashboard.form.tier_price_label);
    fireEvent.change(units[0], { target: { value: "30" } });
    fireEvent.change(prices[0], { target: { value: "10" } });
    fireEvent.change(units[1], { target: { value: "60" } });
    // the half-filled row makes its price required, so the form cannot drop it silently
    expect(prices[1].required).toBe(true);
    expect(prices[2].required).toBe(false);
    expect(JSON.parse(screen.getByTestId("payload").textContent)).toEqual([{ min_units: 30, price: 10 }]);
    fireEvent.click(screen.getAllByTestId("gb-tier-remove")[0]);
    expect(screen.getAllByTestId("gb-tier-row")).toHaveLength(2);
    expect(screen.getByTestId("payload").textContent).toBe("null");
  });
});
