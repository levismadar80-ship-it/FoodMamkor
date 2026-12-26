// MEH-4698 (Topaz 16/12): the quantity price (MEH-4439) outside the group's own page —
// on the business card in the listing / search results, and on the group-buy
// row of the business page. Cells: card no offer / offer / malformed offer
// (with and without a unit); row open / funded / joining closed / full / no room for the minimum /
// no price.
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
  it("an offer: one line with the product, the minimum, the unit and the price", () => {
    wrap(<Card offer={{ group_buy_id: "g", product_name: "קמח מלא", unit: "שק", min_units: 10, price_per_unit: "80.00" }} />);
    const line = screen.getByTestId("card-bulk-offer");
    expect(line.textContent).toContain("הנחת כמות על קמח מלא");
    expect(line.textContent).toContain("10 \u2068שק\u2069");
    expect(line.textContent).toContain("80");
  });
  it("no unit: the fallback unit", () => {
    wrap(<Card offer={{ group_buy_id: "g", unit: null, min_units: 5, price_per_unit: 9 }} />);
    const text = screen.getByTestId("card-bulk-offer").textContent;
    expect(text).toContain(`5 \u2068${he.producer.card.bulk_unit_fallback}\u2069`);
    expect(text.startsWith("הנחת כמות:")).toBe(true); // no product → no «על…»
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
    expect(screen.getByTestId("group-buy-bulk-offer").textContent).toContain("6 \u2068צנצנת\u2069");
  });
  it("joining closed: no line", () => {
    row({ ...GB, joins_closed: true });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
  it("funded (still takes joins, MEH-3289): the line shows", () => {
    row({ ...GB, status: "funded" });
    expect(screen.getByTestId("group-buy-bulk-offer")).toBeTruthy();
  });
  it("full of people: no line", () => {
    row({ ...GB, max_participants: 2 });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
  it("fewer units left than the minimum: no line", () => {
    row({ ...GB, units_left: 5 });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
  it("no quantity price: no line", () => {
    row({ ...GB, bulk_min_units: null, bulk_price_per_unit: null });
    expect(screen.queryByTestId("group-buy-bulk-offer")).toBeNull();
  });
});
