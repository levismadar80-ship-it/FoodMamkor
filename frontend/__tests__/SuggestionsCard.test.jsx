import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import SuggestionsCard from "@/components/producer/SuggestionsCard";

// MEH-4614 — the card hides itself with nothing to suggest, links an edit
// suggestion to the edit page and runs the page's share for a share one.
const put = vi.fn();
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const show = (card) => render(<NextIntlClientProvider locale="he" messages={he}>{card}</NextIntlClientProvider>);
const w = (last_30d) => ({ last_7d: 0, last_30d, total: last_30d });

describe("SuggestionsCard", () => {
  it("renders nothing when no rule holds", () => {
    const { container } = show(<SuggestionsCard analytics={{ profile_views: w(2) }} />);
    expect(container.innerHTML).toBe("");
  });

  it("an edit suggestion links to the edit page", () => {
    show(<SuggestionsCard analytics={{ profile_views: w(40), whatsapp_clicks: w(0), contact_clicks: w(0) }} />);
    const item = screen.getByTestId("insights-suggestion-no_contacts");
    expect(item.querySelector("a").getAttribute("href")).toBe("/producer/dashboard/edit");
  });

  it("a share suggestion runs the page's share", () => {
    const onShare = vi.fn();
    show(
      <SuggestionsCard
        analytics={{ profile_views: w(15), whatsapp_clicks: w(1), traffic_sources: { last_30d: [] } }}
        onShare={onShare}
      />,
    );
    fireEvent.click(screen.getByTestId("insights-suggestion-share_link").querySelector("button:not([aria-haspopup])"));
    expect(onShare).toHaveBeenCalledOnce();
  });

  it("the ⋮ hides one under its number; «ביטול» brings it back, even when it was the last", async () => {
    show(<SuggestionsCard producer={{ id: "7", dismissed_hints: [] }} analytics={{ profile_views: w(40), whatsapp_clicks: w(0), contact_clicks: w(0) }} />);
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["insight:no_contacts:40"] } });
    fireEvent.click(within(screen.getByTestId("insights-hide-no_contacts")).getByRole("button"));
    fireEvent.click(screen.getByRole("menuitem", { name: he.dashboard.producer.questions.not_relevant }));
    const notice = await screen.findByTestId("insights-suggestion-hidden");
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "insight:no_contacts:40", dismissed: true });
    expect(screen.queryByTestId("insights-suggestion-no_contacts")).toBeNull();
    put.mockResolvedValueOnce({ data: { dismissed_hints: [] } });
    fireEvent.click(within(notice).getByRole("button"));
    expect(await screen.findByTestId("insights-suggestion-no_contacts")).toBeInTheDocument();
  });
});
