/**
 * MEH-4467: «כלים» at 390. A tool is a row (icon, name, line, forward arrow)
 * that links to it, and the guides fold under their four group names, all
 * closed, each opening to its rows.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Star } from "@phosphor-icons/react";
import he from "../messages/he.json";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));

import OwnerGuidesCard from "@/components/producer/OwnerGuidesCard";
import { ToolRow } from "@/components/producer/ToolGroupCard";

const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);
const G = he.dashboard.producer.guides.groups;

describe("tools as rows (MEH-4467)", () => {
  it("a tool row links to the tool and carries its icon, name and line", () => {
    wrap(<ToolRow href="/producer/dashboard/reviews" testId="row" Icon={Star} title="ביקורות" sub="צפייה בביקורות" />);
    const row = screen.getByTestId("row");
    expect(row.getAttribute("href")).toBe("/producer/dashboard/reviews");
    expect(row.querySelectorAll("svg[data-tool-icon]")).toHaveLength(1);
    expect(row.textContent).toContain("ביקורות");
    expect(row.textContent).toContain("צפייה בביקורות");
  });

  it("the guide groups start closed, each named, and one opens to its rows", () => {
    wrap(<OwnerGuidesCard />);
    const groups = ["your_page", "new_customers", "orders_payment", "more_ways"].map((k) => screen.getByTestId(`owner-guides-group-${k}`));
    for (const g of groups) {
      expect(g.tagName).toBe("DETAILS");
      expect(g.hasAttribute("open")).toBe(false);
    }
    expect(within(groups[0]).getByText(G.your_page).closest("summary")).toBeTruthy();
    fireEvent.click(within(groups[0]).getByText(G.your_page));
    expect(groups[0].hasAttribute("open")).toBe(true);
    expect(within(groups[0]).getByTestId("owner-guide-business_story")).toBeTruthy();
  });
});
