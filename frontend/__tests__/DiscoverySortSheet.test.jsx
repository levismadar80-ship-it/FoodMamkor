// The sheet keeps the orders it opened with (MEH-4467): on /map «rating» is
// known only when the businesses come, and a pill that joined an open panel
// pushed everything under it 52px down.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/he.json";
import DiscoverySort from "@/components/DiscoverySort";
import { ProductSortChoice } from "@/components/public/ProductPriceFilter";

const ui = (props) => (
  <NextIntlClientProvider locale="he" messages={messages}>
    <DiscoverySort testId="sort" distanceValue="nearest" value="daily" onChange={vi.fn()} {...props} />
  </NextIntlClientProvider>
);
const rating = () => screen.queryByRole("radio", { name: messages.producers.sort.top_rated });

describe("DiscoverySort in the sheet", () => {
  it("does not add «rating» while the sheet is open, and offers it at the next opening", () => {
    const first = render(ui({ inSheet: true, ratingEnabled: false }));
    first.rerender(ui({ inSheet: true, ratingEnabled: true }));
    expect(rating()).toBeNull();
    first.unmount();
    render(ui({ inSheet: true, ratingEnabled: true }));
    expect(rating()).toBeInTheDocument();
  });

  it("shows «rating» when it is the order in use", () => {
    const view = render(ui({ inSheet: true, ratingEnabled: false }));
    view.rerender(ui({ inSheet: true, ratingEnabled: true, value: "rating" }));
    expect(rating()).toBeInTheDocument();
  });

  it("beside the result count it joins the list as soon as it is known", () => {
    const view = render(ui({ ratingEnabled: false }));
    view.rerender(ui({ ratingEnabled: true }));
    expect(screen.getByRole("option", { name: messages.producers.sort.top_rated })).toBeInTheDocument();
  });
});

// Sapir 30/12/2026: «האם המיון והסינון נראה אחיד בכל הדפים». The words differ;
// the heading, the pills and the chosen one may not.
describe("«מיון» of a shop's products", () => {
  const look = (view) => {
    const [chosen, other] = screen.getAllByRole("radio");
    const classes = [screen.getByRole("heading", { level: 3 }), screen.getByRole("radiogroup"), chosen, other].map((el) => el.className);
    expect(chosen).toBeChecked();
    expect(other).not.toBeChecked();
    view.unmount();
    return classes;
  };

  it.each(["shop", "search"])("in a %s it looks like the one of the business lists", (from) => {
    const list = look(render(ui({ inSheet: true })));
    expect(list.join("")).not.toBe("");
    expect(look(render(
      <NextIntlClientProvider locale="he" messages={messages}>
        <ProductSortChoice from={from} value="default" onChange={vi.fn()} />
      </NextIntlClientProvider>,
    ))).toEqual(list);
  });
});
