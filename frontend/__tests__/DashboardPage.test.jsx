/**
 * MEH-4480: DashboardPage is the page template of the business dashboard.
 * Covers: each template's width, the header passed through (one h1, back
 * link, action), the page's own test id on the shell and the header's on the
 * header, and children rendered after the header.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/ui/BackLink", () => ({
  default: ({ href, label }) => <span data-testid="back" data-href={href}>{label}</span>,
}));

import DashboardPage, { TEMPLATE_WIDTH } from "@/components/ui/DashboardPage";

describe("DashboardPage (MEH-4480)", () => {
  it.each([
    ["list", "max-w-3xl"],
    ["form", "max-w-2xl"],
    ["settings", "max-w-3xl"],
    ["day", "max-w-3xl"],
    ["overview", "max-w-5xl"],
  ])("template %s is %s wide, with the shared padding", (template, width) => {
    render(<DashboardPage template={template} title="כותרת" data-testid="shell" />);
    const shell = screen.getByTestId("shell");
    expect(shell.className.split(" ")).toEqual(expect.arrayContaining([width, "mx-auto", "px-4", "py-10"]));
    expect(shell.getAttribute("data-template")).toBe(template);
    // Exactly one max-w class: the template's.
    expect(shell.className.split(" ").filter((c) => c.startsWith("max-w-"))).toEqual([width]);
  });

  it("an unknown template falls back to the list width", () => {
    render(<DashboardPage template={/** @type {any} */ ("wide")} title="כותרת" data-testid="shell" />);
    expect(screen.getByTestId("shell").className).toContain(TEMPLATE_WIDTH.list);
  });

  it("passes the header through: back link, one h1, action, description; children after it", () => {
    render(
      <DashboardPage
        template="list"
        back={{ href: "/producer/dashboard/tools", label: "חזרה לכלים" }}
        title="אירועים"
        description="שורת הסבר"
        action={<span data-testid="action">חדש</span>}
        headerTestId="hdr"
      >
        <p data-testid="body">גוף</p>
      </DashboardPage>,
    );
    expect(screen.getByTestId("back").getAttribute("data-href")).toBe("/producer/dashboard/tools");
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("אירועים");
    expect(screen.getByTestId("action")).toHaveTextContent("חדש");
    expect(screen.getByText("שורת הסבר")).toBeTruthy();
    const header = screen.getByTestId("hdr");
    expect(header.tagName).toBe("HEADER");
    expect(header.compareDocumentPosition(screen.getByTestId("body")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("without back, action or description renders only the h1 in the header", () => {
    render(<DashboardPage template="overview" title="תובנות" headerTestId="hdr" />);
    expect(screen.queryByTestId("back")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTestId("hdr").querySelectorAll("p")).toHaveLength(0);
  });
});
