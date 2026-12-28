// MEH-4553: /admin/analytics «פניות לבתי העסק השבוע». States: 0 / 1 / many
// businesses, active / quiet / both, the quiet line closed / open, a failed fetch,
// and the page that waits for this answer before it draws.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminAnalyticsPage from "@/app/[locale]/admin/analytics/page";
import AdminLiquidity from "@/components/admin/AdminLiquidity";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const copy = he.admin.analytics;
const row = (over) => ({
  id: over.name, name: "x", city: "תל אביב-יפו", has_owner: true,
  views: 0, views_prev: 0, contacts: 0, contacts_prev: 0, ...over,
});
const totals = (rows) => ({
  businesses: rows.length,
  views: rows.reduce((s, r) => s + r.views, 0),
  contacts: rows.reduce((s, r) => s + r.contacts, 0),
  contacts_prev: rows.reduce((s, r) => s + r.contacts_prev, 0),
  no_contacts: rows.filter((r) => r.contacts === 0).length,
  no_owner: rows.filter((r) => !r.has_owner).length,
});
const inHebrew = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>);
const answer = (rows) => ({ window_days: 7, rows, totals: totals(rows) });
const show = (rows) => inHebrew(<AdminLiquidity data={answer(rows)} />);

describe("AdminLiquidity", () => {
  it("no businesses: the empty line, no table", () => {
    show([]);
    expect(screen.getByText(copy.liquidity_empty)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("one business: one row with this week and last week", () => {
    show([row({ name: "משק פנחס", views: 12, views_prev: 5, contacts: 3, contacts_prev: 1, has_owner: false })]);
    const rows = screen.getAllByTestId("liquidity-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("משק פנחס");
    // The bare number is for the desktop column, the words for a phone.
    expect(rows[0]).toHaveTextContent("12 צפיות שבוע קודם: 5");
    expect(rows[0]).toHaveTextContent("3 פניות שבוע קודם: 1");
    expect(rows[0]).not.toHaveTextContent("(");
    expect(within(rows[0]).getByText(copy.liquidity_owner_no)).toBeInTheDocument();
    expect(within(rows[0]).getByText(copy.liquidity_no_owner)).toBeInTheDocument();
    expect(screen.queryByTestId("liquidity-quiet")).toBeNull();
    expect(screen.getByTestId("liquidity-summary")).toHaveTextContent("3 פניות השבוע, 1 בשבוע שלפני · 0 בתי עסק בלי אף פנייה · בית עסק אחד בלי חשבון בעלים");
  });

  const openQuiet = () => {
    const quiet = screen.getByTestId("liquidity-quiet");
    quiet.open = true;
    fireEvent(quiet, new Event("toggle"));
  };

  it("many: most contacts first, views break a tie, the quiet ones in one closed line", () => {
    show([
      row({ name: "שקט", city: "נהריה" }),
      row({ name: "רק צפיות", views: 9 }),
      row({ name: "רק בשבוע שעבר", contacts_prev: 1 }),
      row({ name: "עמוס", contacts: 4, views: 5 }),
      row({ name: "עמוס ונצפה", contacts: 4, views: 50 }),
    ]);
    const rows = screen.getAllByTestId("liquidity-row");
    expect(rows.map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual([
      "עמוס ונצפה", "עמוס", "רק צפיות", "רק בשבוע שעבר",
    ]);
    // MEH-3531: stacking is the admin shell default; the table must not opt out.
    expect(screen.getByRole("table")).not.toHaveClass("table-keep");
    expect(screen.getByText("בית עסק אחד בלי צפיות ובלי פניות, השבוע ובשבוע הקודם")).toBeInTheDocument();
    expect(screen.queryByText("שקט")).toBeNull();
    openQuiet();
    expect(screen.getByTestId("liquidity-quiet-row")).toHaveTextContent("שקטנהריה");
  });

  it("all quiet: a sentence instead of the table, and 20 names a page inside", () => {
    show(Array.from({ length: 33 }, (_, i) => row({ name: `עסק ${i + 1}` })));
    expect(screen.getByText(copy.liquidity_none_active)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("33 בתי עסק בלי צפיות ובלי פניות, השבוע ובשבוע הקודם")).toBeInTheDocument();
    openQuiet();
    expect(screen.getAllByTestId("liquidity-quiet-row")).toHaveLength(20);
    fireEvent.click(screen.getByRole("button", { name: "עמוד 2" }));
    expect(screen.getAllByTestId("liquidity-quiet-row")).toHaveLength(13);
  });

  it("a failed fetch says so instead of loading forever", () => {
    inHebrew(<AdminLiquidity data={null} />);
    expect(screen.getByText(he.admin.common.error_loading)).toBeInTheDocument();
  });
});

describe("the analytics page around it", () => {
  /** The page's other calls (the rescue-bag pilot) get an empty answer. */
  const serve = (liquidity) =>
    api.get.mockImplementation((url) => (url === "/admin/analytics/liquidity" ? liquidity : Promise.resolve({ data: {} })));
  beforeEach(() => {
    api.get.mockReset();
  });

  it("draws nothing below the table before the table's answer is in", async () => {
    let land;
    serve(new Promise((resolve) => { land = resolve; }));
    inHebrew(<AdminAnalyticsPage />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/admin/analytics/liquidity"));
    expect(screen.queryByTestId("admin-site-orders")).toBeNull();
    await act(async () => land({ data: answer([row({ name: "משק פנחס", contacts: 3 })]) }));
    expect(screen.getByTestId("liquidity-row")).toBeInTheDocument();
    expect(screen.getByTestId("admin-site-orders")).toBeInTheDocument();
  });

  it("still opens when only the table's fetch failed", async () => {
    serve(Promise.reject(new Error("500")));
    inHebrew(<AdminAnalyticsPage />);
    expect(await screen.findByTestId("admin-site-orders")).toBeInTheDocument();
    expect(within(screen.getByTestId("admin-liquidity")).getByText(he.admin.common.error_loading)).toBeInTheDocument();
  });
});
