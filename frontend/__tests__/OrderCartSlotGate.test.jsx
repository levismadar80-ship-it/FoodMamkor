/**
 * MEH-4261: the «הוספה» steppers read the same answer as «להזמנה». With site
 * orders on but no pickup or delivery time open, the page never reads the
 * menu, so no product row offers «הוספה»; with a time open, it does.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { menuRead } = vi.hoisted(() => ({ menuRead: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/order-cart", async (actual) => ({
  ...(await actual()),
  loadOrderMenu: (id) => menuRead(id),
}));
vi.mock("@/lib/preview-mode", async (actual) => ({ ...(await actual()), useOwnerOrderMenu: () => false }));

import { useOrderCart } from "@/lib/use-order-cart";

const SHOP = "1a000000-0000-4000-8000-000000000001";
const wrapper = ({ children }) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {children}
  </NextIntlClientProvider>
);
const hook = (slotOpen) =>
  renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: true, order_slot_open: slotOpen }), { wrapper });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  menuRead.mockReset();
  menuRead.mockResolvedValue({ producer_id: SHOP, products: [{ id: "p1", name: "חלה", in_stock: true, variants: [] }] });
});

describe("useOrderCart — an open time gates the menu (MEH-4261)", () => {
  it("no open time: the menu is never read and nothing can be added", async () => {
    const { result } = hook(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(menuRead).not.toHaveBeenCalled();
    expect(result.current.menu).toBeNull();
  });

  it("one open time: the menu is read and its products can be added", async () => {
    const { result } = hook(true);
    await waitFor(() => expect(result.current.menu).not.toBeNull());
    expect(menuRead).toHaveBeenCalledWith(SHOP);
  });
});
