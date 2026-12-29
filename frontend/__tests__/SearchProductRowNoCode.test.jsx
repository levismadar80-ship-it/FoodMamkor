// 28/12: the product card's code is downloaded with the search results. When
// that download fails, the row stays away (no heading over empty boxes) and the
// results page stops waiting, so the businesses are listed.
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import SearchProductRow, { useSearchProducts } from "@/components/SearchProductRow";

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn().mockResolvedValue({
      data: [
        {
          id: "33333333-3333-4333-8333-333333333333", name: "גבינה", image_url: null, price_min: "42.00", price_max: null,
          price_unit: "unit", producer_id: "11111111-1111-4111-8111-111111111111", producer_name: "חווה",
          producer_slug: "hava", producer_city: "מצפה רמון", can_add: true,
        },
      ],
    }),
  },
}));
// What optionalChunk answers after the download failed twice.
vi.mock("@/lib/optional-chunk", () => ({
  optionalChunk: () => async () => ({ default: () => null }),
}));

function Results() {
  const found = useSearchProducts("גבינה");
  return found.pending ? (
    <p>waiting</p>
  ) : (
    <>
      <p>{`businesses, ${found.cards.length} product`}</p>
      <SearchProductRow found={found} />
    </>
  );
}

it("no card code: the page goes on without the row", async () => {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <Results />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
  await screen.findByText("businesses, 1 product");
  expect(screen.queryByTestId("search-product-row")).toBeNull();
});
