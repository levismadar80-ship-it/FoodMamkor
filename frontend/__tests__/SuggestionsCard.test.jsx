import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SuggestionsCard from "@/components/producer/SuggestionsCard";

// MEH-4614 — the card hides itself with nothing to suggest, links an edit
// suggestion to the edit page and runs the page's share for a share one.
vi.mock("next-intl", () => ({ useTranslations: (ns) => (k) => `${ns}.${k}` }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const w = (last_30d) => ({ last_7d: 0, last_30d, total: last_30d });

describe("SuggestionsCard", () => {
  it("renders nothing when no rule holds", () => {
    const { container } = render(<SuggestionsCard analytics={{ profile_views: w(2) }} />);
    expect(container.innerHTML).toBe("");
  });

  it("an edit suggestion links to the edit page", () => {
    render(<SuggestionsCard analytics={{ profile_views: w(40), whatsapp_clicks: w(0), contact_clicks: w(0) }} />);
    const item = screen.getByTestId("insights-suggestion-no_contacts");
    expect(item.querySelector("a").getAttribute("href")).toBe("/producer/dashboard/edit");
  });

  it("a share suggestion runs the page's share", () => {
    const onShare = vi.fn();
    render(
      <SuggestionsCard
        analytics={{ profile_views: w(15), whatsapp_clicks: w(1), traffic_sources: { last_30d: [] } }}
        onShare={onShare}
      />,
    );
    fireEvent.click(screen.getByTestId("insights-suggestion-share_link").querySelector("button"));
    expect(onShare).toHaveBeenCalledOnce();
  });
});
