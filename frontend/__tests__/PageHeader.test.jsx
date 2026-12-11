/**
 * MEH-4469: PageHeader is the top of every business-dashboard page. These
 * cover its states: back link present / absent, action present / absent,
 * description present / absent, and that the title is the page's one h1 at
 * the "tool" size.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/ui/BackLink", () => ({
  default: ({ href, label }) => <a data-testid="back" href={href}>{label}</a>,
}));

import PageHeader from "@/components/ui/PageHeader";
import PageTitle from "@/components/ui/PageTitle";

describe("PageHeader (MEH-4469)", () => {
  it("renders back link, h1, description and the one action", () => {
    render(
      <PageHeader
        back={{ href: "/producer/dashboard/tools", label: "חזרה לכלים" }}
        title="סלי הפתעה"
        description="שורת הסבר"
        action={<button type="button">חדש</button>}
      />,
    );
    expect(screen.getByTestId("back").getAttribute("href")).toBe("/producer/dashboard/tools");
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("סלי הפתעה");
    expect(h1s[0].className).toContain("text-headline-md");
    expect(screen.getByText("שורת הסבר").tagName).toBe("P");
    expect(screen.getByRole("button", { name: "חדש" })).toBeInTheDocument();
  });

  it("without back, action or description renders only the title", () => {
    const { container } = render(<PageHeader title="תובנות" />);
    expect(screen.queryByTestId("back")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelectorAll("p")).toHaveLength(0);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("תובנות");
  });

  it("keeps the title row at touch height when the action is null (MEH-1655)", () => {
    render(<PageHeader title="אירועים" action={null} />);
    const row = screen.getByRole("heading", { level: 1 }).parentElement;
    expect(row.className).toContain("min-h-touch");
  });
});

describe("PageTitle kinds (MEH-4469)", () => {
  it.each([
    ["tool", "text-headline-md"],
    ["page", "text-headline-lg"],
    ["hero", "md:text-headline-display"],
  ])("kind=%s sizes the h1 with %s", (kind, cls) => {
    render(<PageTitle kind={kind}>כותרת</PageTitle>);
    expect(screen.getByRole("heading", { level: 1 }).className.split(" ")).toContain(cls);
  });

  it("hero is headline-lg on a phone, display from md", () => {
    render(<PageTitle kind="hero">כותרת</PageTitle>);
    const cls = screen.getByRole("heading", { level: 1 }).className.split(" ");
    expect(cls).toContain("text-headline-lg");
    expect(cls).not.toContain("text-headline-display");
  });

  it.each([
    [undefined, "text-text"],
    ["primary", "text-primary-dark"],
    ["onDark", "text-background"],
  ])("tone=%s inks the h1 %s, and only that", (tone, cls) => {
    render(<PageTitle tone={tone}>כותרת</PageTitle>);
    const list = screen.getByRole("heading", { level: 1 }).className.split(" ");
    expect(list).toContain(cls);
    const inks = list.filter((c) => ["text-text", "text-primary-dark", "text-background"].includes(c));
    expect(inks).toEqual([cls]);
  });
});
