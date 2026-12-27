/**
 * MEH-2620 — the public /group-buys list says, under the status chips, what
 * the selected tab holds. «הגיעו ליעד» alone did not tell a first-time visitor
 * that those groups can no longer be joined (the commit endpoint refuses any
 * status but "open", group_buys.py:247).
 *
 * Cells: each of the three tabs selected → its own line, and only its own.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import { FreshSwr } from "./helpers/fresh-swr";

import he from "@/messages/he.json";
import en from "@/messages/en.json";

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

const hint = () => screen.getByTestId("group-buys-status-hint").textContent;

describe("the status hint in the hero disclosure", () => {
  it("explains the open tab by default", () => {
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    expect(hint()).toBe(`${NS}.status_hint_open`);
    expect(screen.getByTestId("group-buys-info")).not.toHaveAttribute("open");
  });

  it("puts the only help control in the hub's help line, right under the tabs", () => {
    render(<GroupBuysClient />);
    const help = screen.getByTestId("hub-help");
    const disclosure = screen.getByTestId("group-buys-info");
    expect(help).toContainElement(disclosure);
    // Not in the head: the tab row sits at the same height on all four tabs.
    expect(screen.getByTestId("hub-head")).not.toContainElement(disclosure);
    expect(screen.getByTestId("hub-head-subtitle")).toHaveTextContent(`${NS}.hero_subtitle`);
    const tabs = screen.getAllByRole("tab")[0];
    expect(tabs.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const summary = within(disclosure).getByTestId("group-buys-info-summary");
    expect(summary).toHaveTextContent("search.offer_scope.group_how_it_works");
    expect(summary).toContainElement(screen.getByTestId("group-buys-info-symbol"));
    expect(screen.getByTestId("group-buys-info-symbol")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByTestId("group-buys-info")).toHaveLength(1);
  });

  it("uses a question, not warning copy, in both supported languages", () => {
    expect(he.search.offer_scope.group_how_it_works).toBe("איך עובדת קבוצת רכישה?");
    expect(en.search.offer_scope.group_how_it_works).toBe("How does a group buy work?");
  });

  it.each([
    ["status_funded", "status_hint_funded"],
    ["status_fulfilled", "status_hint_fulfilled"],
    ["status_open", "status_hint_open"],
  ])("switches with the %s chip", (chip, line) => {
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    // Start from another tab so switching back to «open» is a real change.
    fireEvent.click(screen.getByText(`${NS}.${chip === "status_open" ? "status_funded" : "status_open"}`));
    fireEvent.click(screen.getByText(`${NS}.${chip}`));
    expect(hint()).toBe(`${NS}.${line}`);
  });
});
