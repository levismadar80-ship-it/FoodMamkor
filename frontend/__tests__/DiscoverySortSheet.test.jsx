// «מיון» stands beside the view switch on every list (Sapir 31/12/2026); a
// late answer about ratings joins the list of orders as soon as it is known.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/he.json";
import DiscoverySort from "@/components/DiscoverySort";

const ui = (props) => (
  <NextIntlClientProvider locale="he" messages={messages}>
    <DiscoverySort testId="sort" distanceValue="nearest" value="daily" onChange={vi.fn()} {...props} />
  </NextIntlClientProvider>
);

describe("DiscoverySort", () => {
  it("offers «rating» only when it is known to be worth it", () => {
    const view = render(ui({ ratingEnabled: false }));
    expect(screen.queryByRole("option", { name: messages.producers.sort.top_rated })).toBeNull();
    view.rerender(ui({ ratingEnabled: true }));
    expect(screen.getByRole("option", { name: messages.producers.sort.top_rated })).toBeInTheDocument();
  });
});
