/**
 * 22/12/2026 (Sapir, decision card): /group-buys ends its list with
 * «פתחו קבוצת רכישה», the same line as «הוסיפו אירוע» on /events.
 * Owner → the dashboard group-buys screen; anyone else → the «how it works»
 * guide (/join/group-buys), a page, not the sign-up dialog; admin → nothing.
 *
 * Cells: 0 groups · 1 group · many groups (the line shows under each),
 * while loading or after a failed read (no line), the three roles, a market
 * organizer (no line) and a session that is still resolving.
 */
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import api from "@/lib/api";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
  useLocale: () => "he",
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => createElement("a", { href, ...rest }, children),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...rest }) => createElement("a", { href: typeof href === "string" ? href : "#", ...rest }, children),
}));
vi.mock("next/image", () => ({ default: (props) => createElement("img", { alt: "", ...props }) }));
vi.mock("@/components/CitySearch", () => ({ default: () => <div /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));

const authState = { user: null, loading: false };
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: authState.user, loading: authState.loading });
  return { useAuth, useOptionalAuth: useAuth };
});

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית רוח השדה",
  producer_image_url: null,
  title: "שק קמח כוסמין",
  product_name: "קמח כוסמין",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  city: "זכרון יעקב",
  fulfillment_note: null,
  min_participants: 5,
  max_participants: 20,
  commits_count: 2,
  price_per_unit_regular: "18.00",
  price_per_unit_group: "13.00",
  user_committed: false,
  user_commit: null,
};
const COUNTS = { open: 1, funded: 0, fulfilled: 0 };

beforeEach(() => {
  authState.user = null;
  authState.loading = false;
  api.get.mockImplementation(() => new Promise(() => {}));
});

function renderWith(items) {
  return render(<GroupBuysClient initialItems={items} initialCounts={COUNTS} />, { wrapper: FreshSwr });
}

describe("«פתחו קבוצת רכישה» at the end of /group-buys", () => {
  it.each([
    ["0 groups", []],
    ["1 group", [GB]],
    ["many groups", [GB, { ...GB, id: "gb-2" }, { ...GB, id: "gb-3" }]],
  ])("%s: a guest gets a link to the guide", (_label, items) => {
    renderWith(items);
    const cta = screen.getByTestId("group-buys-add-cta");
    expect(cta.tagName).toBe("A");
    expect(cta).toHaveAttribute("href", "/join/group-buys");
    expect(cta).toHaveTextContent("group_buys.list.add_cta");
    expect(screen.queryByTestId("host-gate")).toBeNull();
  });

  it("a customer gets the guide too", () => {
    authState.user = { role: "consumer" };
    renderWith([GB]);
    expect(screen.getByTestId("group-buys-add-cta")).toHaveAttribute("href", "/join/group-buys");
  });

  it("an owner goes straight to the dashboard screen", () => {
    authState.user = { role: "producer" };
    renderWith([GB]);
    expect(screen.getByTestId("group-buys-add-cta")).toHaveAttribute("href", "/producer/dashboard/group-buys");
  });

  it("an admin gets no line", () => {
    authState.user = { role: "admin" };
    renderWith([GB]);
    expect(screen.queryByTestId("group-buys-add-cta")).toBeNull();
  });

  it("a market organizer gets no line: the server refuses its group buy", () => {
    authState.user = { role: "producer", producer_kind: "organizer" };
    renderWith([GB]);
    expect(screen.queryByTestId("group-buys-add-cta")).toBeNull();
  });

  it("while the session resolves the line leads to the guide", () => {
    authState.loading = true;
    renderWith([GB]);
    expect(screen.getByTestId("group-buys-add-cta")).toHaveAttribute("href", "/join/group-buys");
  });

  it("not drawn after a failed read", async () => {
    api.get.mockRejectedValue(new Error("down"));
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    expect(await screen.findByTestId("group-buys-error")).toBeInTheDocument();
    expect(screen.queryByTestId("group-buys-add-footer")).toBeNull();
  });

  it("not drawn while the list loads", () => {
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    expect(screen.queryByTestId("group-buys-add-footer")).toBeNull();
  });
});
