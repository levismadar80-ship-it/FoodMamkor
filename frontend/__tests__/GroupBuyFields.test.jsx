/**
 * MEH-2472 (audit MEH-2470 findings 3 + 6) — a group buy's product name is
 * shown to the public, and the detail page links to the business.
 * Cells: product_name present / absent; producer_id present / absent.
 * Harness: GroupBuyCommit422.test.jsx (detail) — the list mounts the real
 * GroupBuysClient with the api mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import api from "@/lib/api";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-2544: the page's business row is OwnerRow, which links via @/i18n/navigation.
vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({ useAuth: () => ({ user: null, loading: false }) }))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key, v) => `${key}${v ? ` ${Object.values(v).join(" ")}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "1 בינואר 2099", formatDate: () => "1 בינואר 2099" }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
// MEH-2859: /group-buys now renders the shared hub tab row. It is not this
// file's subject (and it owns a router + its own supply gates), so it is
// stubbed here; its behaviour is __tests__/ListingHubTabs.test.jsx.
vi.mock("@/components/ListingHubTabs", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "משק הגליל",
  title: "ארגז חורף",
  product_name: "ארגז ירקות אורגני",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  min_participants: 2,
  max_participants: 10,
  commits_count: 0,
  price_per_unit_regular: 100,
  price_per_unit_group: 80,
  user_committed: false,
  user_commit: null,
};

beforeEach(() => vi.clearAllMocks());

describe("MEH-2472 — group buy detail", () => {
  it("shows the product name and links the business name to its page", async () => {
    api.get.mockResolvedValue({ data: GB });
    render(<GroupBuyDetailClient id="gb-1" />);
    expect(await screen.findByTestId("group-buy-product-name")).toHaveTextContent("ארגז ירקות אורגני");
    const link = screen.getByTestId("group-buy-producer-link");
    expect(link.getAttribute("href")).toBe("/producer/p-1");
    expect(link.textContent).toContain("משק הגליל");
  });

  // Sapir 12/12 (staging review): «מאת …» sat after every section, by the
  // footer. It now comes with the title, before the details card. Red on the
  // old placement: there the row FOLLOWS group-buy-details in the DOM.
  it("the business row comes with the title, before the details card", async () => {
    api.get.mockResolvedValue({ data: GB });
    render(<GroupBuyDetailClient id="gb-1" />);
    const row = await screen.findByTestId("group-buy-producer-link");
    const title = screen.getByRole("heading", { level: 1, name: "ארגז חורף" });
    const details = screen.getByTestId("group-buy-details");
    expect(title.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no product name → no line; no producer_id → the name stays text", async () => {
    api.get.mockResolvedValue({ data: { ...GB, product_name: null, producer_id: null } });
    render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1, name: "ארגז חורף" }); // MEH-2857: the title is also the last breadcrumb crumb
    expect(screen.queryByTestId("group-buy-product-name")).not.toBeInTheDocument();
    expect(screen.queryByTestId("group-buy-producer-link")).not.toBeInTheDocument();
    expect(screen.getByText(/משק הגליל/)).toBeInTheDocument();
  });
});

describe("MEH-2472 — group buy card", () => {
  it("each card shows its product name; a card without one shows none", async () => {
    api.get.mockResolvedValue({
      data: [GB, { ...GB, id: "gb-2", title: "שמן זית", product_name: null }],
    });
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    const names = await screen.findAllByTestId("group-buy-product-name");
    expect(names).toHaveLength(1);
    expect(names[0]).toHaveTextContent("ארגז ירקות אורגני");
  });
});

// MEH-4451: a product name that only repeats the title is not shown twice.
describe("MEH-4451 — product name equal to the title", () => {
  it("detail: same words as the title → no product line", async () => {
    api.get.mockResolvedValue({ data: { ...GB, title: "ארגז אבוקדו, 5 ק\"ג", product_name: "ארגז  אבוקדו 5 ק״ג" } });
    render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByTestId("group-buy-product-name")).not.toBeInTheDocument();
  });

  it("card: the repeating one is hidden, a different one stays", async () => {
    api.get.mockResolvedValue({
      data: [GB, { ...GB, id: "gb-2", title: "שמן זית כתית", product_name: "שמן זית כתית" }],
    });
    render(<GroupBuysClient />);
    const names = await screen.findAllByTestId("group-buy-product-name");
    expect(names).toHaveLength(1);
    expect(names[0]).toHaveTextContent("ארגז ירקות אורגני");
  });
});
