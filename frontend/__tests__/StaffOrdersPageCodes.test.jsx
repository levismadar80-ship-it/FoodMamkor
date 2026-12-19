/**
 * MEH-4461 — the staff orders page: today's group buy and bag sit on «היום»
 * with their codes open and «נמסר», and no «לא הגיע» or link to the owner's
 * screens. The page half of StaffHandOverCodes.test.jsx (which renders the
 * board alone): it fails if the page stops passing `handOver`, or the card
 * stops passing `allowNoShow={false}`.
 * REUSES: __tests__/OrdersPageTabs.test.jsx (page mocks).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { role: "consumer", producer_id: null, staff_of: { producer_id: "p-1", name: "מאפיית הגבעה" } } }),
}));
vi.mock("@/lib/rescue", async (importOriginal) => ({ ...(await importOriginal()), rescueBagsEnabled: () => true }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import OrdersPage from "@/app/[locale]/producer/dashboard/orders/page";

const S = he.rescue.dashboard.status;
const nowIso = new Date().toISOString();
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" });
const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const GB = { id: uuid(1), title: "רכש קמח", product_name: "קמח מלא", units_total: 5, status: "funded", pickup_starts_at: nowIso, pickup_ends_at: nowIso, deadline: nowIso };
const PICKUPS = { can_mark: true, mark_state: "open", pickup_ended_at: nowIso, pickups: [{ id: uuid(2), pickup_code: "3071", quantity: 2, handed_at: null, no_show_at: null }] };
const RES = { id: uuid(3), offer_id: uuid(4), date: today, qty: 1, pickup_code: "4812", status: "reserved", created_at: nowIso, pickup_start: nowIso, pickup_end: nowIso };

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.get.mockImplementation((url) => {
    if (url === "/producers/me/product-orders/board") return Promise.resolve({ data: { orders: [], total: 0 } });
    if (url === "/producers/me/orders/prep") return Promise.resolve({ data: { days: [] } });
    if (url === "/producers/me/group-buys") return Promise.resolve({ data: [GB] });
    if (url === `/producers/me/group-buys/${GB.id}/pickups`) return Promise.resolve({ data: PICKUPS });
    if (url === "/producers/me/rescue/orders") return Promise.resolve({ data: [RES] });
    return Promise.resolve({ data: null });
  });
});

describe("MEH-4461 the staff orders page", () => {
  it("«היום» shows the group buy's and the bag's codes, open, with «נמסר» only", async () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
        <OrdersPage />
      </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByTestId("orders-tab-today"));
    const gbCard = screen.getByTestId("tool-card-group_buy");
    expect(await within(gbCard).findByText("3071")).toBeTruthy();
    expect(within(gbCard).getByTestId("group-buy-pickup-handed")).toBeTruthy();
    expect(within(gbCard).queryByTestId("group-buy-pickup-no-show")).toBeNull();
    const bagCard = screen.getByTestId("tool-card-bag");
    expect(within(bagCard).getByText("4812")).toBeTruthy();
    expect(within(bagCard).getByTestId("bag-code-handed")).toBeTruthy();
    expect(screen.queryByTestId("tool-card-link")).toBeNull();
    expect(screen.queryByText(S.no_show)).toBeNull();
    // Staff never read the owner's bag routes.
    expect(apiMock.get.mock.calls.map((c) => c[0])).not.toContain("/producers/me/rescue/offers");
  });
});
