/**
 * MEH-4518: the day sheet reads every accepted order (confirmed, ready), page
 * by page. Its callers mock loadAcceptedOrders, so this runs the real one
 * against a mocked api: the board's one-read change once left it calling a
 * helper that was gone, and nothing went red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

import api from "@/lib/api";
import { loadAcceptedOrders, PAGE_LIMIT } from "@/lib/product-orders";

const NOW = "2026-11-19T08:00:00Z";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n, status) => ({
  id: uuid(n),
  producer_id: uuid(999),
  status,
  fulfilment: "pickup",
  slot_start: NOW,
  slot_end: NOW,
  items: [{ name: "חלה", qty: 1, unit_price_agorot: 2000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 2000,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  delivery_city: null,
  customer_name: "דנה לוי",
  customer_phone: "972501234567",
  delivery_address: null,
  note: null,
  proposal: null,
  created_at: NOW,
  expires_at: NOW,
  age_declared: false,
  has_estimate: false,
});

beforeEach(() => {
  api.get.mockReset();
});

describe("loadAcceptedOrders", () => {
  it("reads confirmed and ready, every page of each", async () => {
    const confirmed = Array.from({ length: PAGE_LIMIT + 1 }, (_, i) => row(i, "confirmed"));
    api.get.mockImplementation(async (url, opts) => {
      if (url !== "/producers/me/product-orders") throw new Error(`unexpected read ${url}`);
      const { params } = opts;
      const all = params.status === "confirmed" ? confirmed : [row(500, "ready")];
      const page = all.slice(params.offset, params.offset + params.limit);
      return { data: { orders: page, total: all.length } };
    });

    const got = await loadAcceptedOrders();

    expect(got.map((o) => o.status).sort()).toEqual([...Array(PAGE_LIMIT + 1).fill("confirmed"), "ready"]);
    const statuses = api.get.mock.calls.map(([, { params }]) => `${params.status}@${params.offset}`);
    expect(statuses.sort()).toEqual(["confirmed@0", `confirmed@${PAGE_LIMIT}`, "ready@0"]);
  });

  // MEH-4467: read oldest first, 500 orders never closed hid every order ahead.
  it("past the page cap it keeps the orders ahead, soonest first", async () => {
    const soonestFirst = Array.from({ length: 501 }, (_, i) => row(i, "confirmed"));
    api.get.mockImplementation(async (_url, { params }) => {
      const all = params.status === "confirmed" ? [...soonestFirst] : [];
      if (params.newest === "true") all.reverse();
      return { data: { orders: all.slice(params.offset, params.offset + params.limit), total: all.length } };
    });

    const got = await loadAcceptedOrders();

    expect(got).toHaveLength(500);
    expect([got[0].id, got.at(-1).id]).toEqual([uuid(1), uuid(500)]);
  });
});
