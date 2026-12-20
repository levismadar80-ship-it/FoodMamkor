// MEH-4553: /admin/analytics «פניות לבתי העסק השבוע». States: 0 / 1 / many
// businesses, and a failed fetch.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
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
const mount = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <AdminLiquidity />
    </NextIntlClientProvider>,
  );
const serve = (rows) => api.get.mockResolvedValue({ data: { window_days: 7, rows, totals: totals(rows) } });

describe("AdminLiquidity", () => {
  beforeEach(() => {
    api.get.mockReset();
  });

  it("no businesses: the empty line, no table", async () => {
    serve([]);
    mount();
    expect(await screen.findByText(copy.liquidity_empty)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(api.get).toHaveBeenCalledWith("/admin/analytics/liquidity");
  });

  it("one business: one row with this week and last week", async () => {
    serve([row({ name: "משק פנחס", views: 12, views_prev: 5, contacts: 3, contacts_prev: 1, has_owner: false })]);
    mount();
    const rows = await screen.findAllByTestId("liquidity-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("משק פנחס");
    expect(rows[0]).toHaveTextContent("12 שבוע קודם: 5");
    expect(rows[0]).toHaveTextContent("3 שבוע קודם: 1");
    expect(rows[0]).not.toHaveTextContent("(");
    expect(within(rows[0]).getByText(copy.liquidity_owner_no)).toBeInTheDocument();
    expect(screen.getByTestId("liquidity-summary")).toHaveTextContent("3 פניות השבוע, 1 בשבוע שלפני · 0 בתי עסק בלי אף פנייה · 1 בלי חשבון בעלים");
  });

  it("many businesses keep the server's order and the table stacks on a phone", async () => {
    serve([row({ name: "שקט" }), row({ name: "עמוס", contacts: 4 })]);
    mount();
    const rows = await screen.findAllByTestId("liquidity-row");
    expect(rows.map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["שקט", "עמוס"]);
    // MEH-3531: stacking is the admin shell default; the table must not opt out.
    expect(screen.getByRole("table")).not.toHaveClass("table-keep");
  });

  it("a failed fetch says so instead of loading forever", async () => {
    api.get.mockRejectedValue(new Error("500"));
    mount();
    expect(await screen.findByText(he.admin.common.error_loading)).toBeInTheDocument();
  });
});
