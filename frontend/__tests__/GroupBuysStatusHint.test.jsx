/**
 * MEH-2620 — the public /group-buys list says, above the cards, what the
 * selected status holds. «הגיעו ליעד» alone did not tell a first-time visitor
 * that those groups can no longer be joined (the commit endpoint refuses any
 * status but "open", group_buys.py:247).
 *
 * Cells: each of the three statuses selected → its own line; «open» has none
 * (27/12/2026: the question list explains it, linked as on /rescue).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import { FreshSwr } from "./helpers/fresh-swr";

const NS = "group_buys.list";
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: (props) => <img alt="" {...props} /> }));
// The list ends with «פתחו קבוצת רכישה» (HostAddCta), which reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/components/CitySearch", () => ({ default: () => <div /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

const hint = () => screen.queryByTestId("group-buys-status-hint")?.textContent ?? null;

describe("the help line and the status line", () => {
  it("shows the same «שאלות נפוצות» link as /rescue at the end of the subtitle", () => {
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    const link = screen.getByTestId("hub-faq-link-list");
    expect(screen.getByTestId("hub-head-subtitle")).toContainElement(link);
    expect(link).toHaveAttribute("href", expect.stringContaining("/group-buys#"));
    // Above the tabs, so nothing stands between them and the filters (Sapir 28/12).
    expect(link.compareDocumentPosition(screen.getAllByRole("tablist")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["status_funded", `${NS}.status_hint_funded`],
    ["status_fulfilled", `${NS}.status_hint_fulfilled`],
    // The open groups are explained by the first question under the list.
    ["status_open", null],
  ])("the line above the list follows the %s chip", (chip, line) => {
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    // Start from another tab so switching back to «open» is a real change.
    fireEvent.click(screen.getByText(`${NS}.${chip === "status_open" ? "status_funded" : "status_open"}`));
    fireEvent.click(screen.getByText(`${NS}.${chip}`));
    expect(hint()).toBe(line);
  });
});
