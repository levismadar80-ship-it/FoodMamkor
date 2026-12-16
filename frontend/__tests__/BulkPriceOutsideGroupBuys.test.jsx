// Topaz 16/12: the quantity price (MEH-4439) outside the group's own page —
// on the business card in the listing / search results, and on the group-buy
// row of the business page. Cells: card no offer / offer / malformed offer
// (with and without a unit); row open / joining closed / funded / no price.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import he from "../messages/he.json";
import CardBulkOffer from "@/components/CardBulkOffer";

vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: () => Promise.resolve({ data: [] }) } }));

import ProducerActivities from "@/app/[locale]/producer/[id]/components/ProducerActivities";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);

function Card({ offer }) {
  const t = useTranslations();
  return <CardBulkOffer offer={offer} t={t} />;
}

describe("CardBulkOffer (listing card)", () => {
  it("no offer: nothing", () => {
    const { container } = wrap(<Card offer={null} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("an offer: one line with the minimum, the unit and the price", () => {
    wrap(<Card offer={{ group_buy_id: "g", unit: "שק", min_units: 10, price_per_unit: "80.00" }} />);
    const line = screen.getByTestId("card-bulk-offer");
    expect(line.textContent).toContain("מחיר כמות");
    expect(line.textContent).toContain("10 שק");
    expect(line.textContent).toContain("80");
  });
  it("no unit: the fallback unit", () => {
    wrap(<Card offer={{ group_buy_id: "g", unit: null, min_units: 5, price_per_unit: 9 }} />);
    expect(screen.getByTestId("card-bulk-offer").textContent).toContain(`5 ${he.producer.card.bulk_unit_fallback}`);
  });
  it("a malformed offer promises nothing", () => {
    const { container } = wrap(<Card offer={{ group_buy_id: "g", min_units: 1, price_per_unit: "0" }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

const GB = {
  id: "gb1", title: "מארז דבש", product_name: "דבש", unit: "צנצנת", status: "open",
  commits_count: 2, min_participants: 10, deadline: "2099-01-01T00:00:00Z",
  price_per_unit_regular: "50", price_per_unit_group: "40", current_unit_price: "40",
  bulk_min_units: 6, bulk_price_per_unit: "32", joins_closed: false,
};
const row = (gb) => wrap(
  <ProducerActivities producerId="p-1" events={[]} experiences={[]} groupBuys={[gb]} />,
);

describe("group-buy row on the business page", () => {
  it("open with a quantity price: the line shows", () => {
    row(GB);
    expect(screen.getByTestId("group-buy-bulk-offer").textContent).toContain("6 צנצנת");
  });
  it("joining closed: no line", () => {
    row({ ...GB, joins_closed: true });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
  it("funded: no line", () => {
    row({ ...GB, status: "funded" });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
  it("no quantity price: no line", () => {
    row({ ...GB, bulk_min_units: null, bulk_price_per_unit: null });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
});
