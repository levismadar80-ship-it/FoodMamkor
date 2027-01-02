/** MEH-4821: a missing fact must not become an offer, a price or a destination. */
import { beforeEach, expect, it, vi } from "vitest";
import api from "@/lib/api";
import {
  loadOrderMenu, pickedTotalAgorot, reachedPercent, rowEstimateAgorot, withDailyStock,
} from "@/lib/order-cart";
import { coverageCtaReachable, isDeliveryCheckerOnPage, isDeliveryCheckerUsable } from "@/lib/delivery-coverage";
import { productNumericPrice, productUnitLabel } from "@/lib/product-price";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());

it("a maximum alone never becomes a fixed price", () => {
  expect(productNumericPrice({ price_max: 25 })).toBeNull();
  expect(productNumericPrice({ price_min: null, price_max: 25 })).toBeNull();
  expect(productUnitLabel({ price_unit: "unknown" }, (unit) => unit)).toBeNull();
});

it("the best stock for each size is capped by the whole product", () => {
  const day = "2027-01-07";
  const menu = withDailyStock({
    products: [{ id: "bread", variants: [{ id: "small" }, { id: "large" }] }, { id: "milk" }],
    slots: [{ start: day + "T10:00:00+02:00" }],
    stock: [
      { day, product_id: "bread", left: 4 },
      { day, product_id: "bread", variant_id: "small", left: 0 },
      { day, product_id: "bread", variant_id: "large", left: 9 },
    ],
  });
  expect(menu.products[0].variants).toEqual([{ id: "small", left: 0 }, { id: "large", left: 4 }]);
  expect(menu.products[1].variants).toEqual([]);
});

it("an estimate for a single size does not apply when the buyer must choose", () => {
  const size = { price_agorot: 1200, price_is_estimate: true };
  expect(rowEstimateAgorot({ variants: [size] })).toBe(1200);
  expect(rowEstimateAgorot({ price_is_estimate: true, price_max_agorot: 2000, price_min_agorot: 1000, variants: [size, { ...size, price_agorot: 1700 }] })).toBeNull();
});

it("a removed add-on cannot earn a discount for a remaining line", () => {
  const product = { id: "bread", in_stock: true, price_min_agorot: 1000, price_max_agorot: 1000,
    multi_buy: { qty: 3, price_agorot: 2500 } };
  expect(pickedTotalAgorot({ bread: 4, "bread~~old": 2 }, [product])).toBe(3500);
  expect(reachedPercent(product, 4)).toBe(0);
});

it("menu errors are different from an owner switching off orders", async () => {
  const failed = vi.fn();
  api.get.mockRejectedValueOnce({ response: { status: 404 } });
  expect(await loadOrderMenu("one", failed)).toBeNull();
  expect(failed).not.toHaveBeenCalled();
  api.get.mockRejectedValueOnce(null);
  expect(await loadOrderMenu("one", failed)).toBeNull();
  expect(failed).toHaveBeenCalledTimes(1);
  api.get.mockResolvedValueOnce({ data: {} });
  expect(await loadOrderMenu("one", failed)).toBeNull();
  expect(failed).toHaveBeenCalledTimes(2);
});

it("a failed notification is not caught as another failed request", async () => {
  const problem = new Error("notification");
  const failed = vi.fn(() => { throw problem; });
  api.get.mockResolvedValueOnce({ data: {} });
  await expect(loadOrderMenu("one", failed)).rejects.toBe(problem);
  expect(failed).toHaveBeenCalledTimes(1);
});

it("an incomplete nationwide listing invents neither a zone nor an exclusion", () => {
  const towns = ["עכו", "חיפה", "נתניה", "תל אביב", "אשדוד", "הרצליה", "ירושלים"].map((city) => ({ city }));
  expect(isDeliveryCheckerOnPage({ offersDelivery: true, areas: towns })).toBe(true);
  expect(isDeliveryCheckerOnPage({ offersDelivery: true, areas: [...towns.slice(1), {}] })).toBe(false);
  expect(isDeliveryCheckerUsable({ offersDelivery: true })).toBe(false);
  expect(coverageCtaReachable({ offers_delivery: true, phone: "0501234567" })).toBe(false);
  const delivery = { offersDelivery: true, nationwide: true };
  expect(isDeliveryCheckerUsable(delivery)).toBe(false);
  expect(isDeliveryCheckerUsable({ ...delivery, areas: [null] })).toBe(false);
  expect(isDeliveryCheckerOnPage(delivery)).toBe(false);
  expect(isDeliveryCheckerOnPage({ offersDelivery: true, areas: [null, { city: "חיפה" }] })).toBe(false);
  expect(coverageCtaReachable(null)).toBe(false);
  expect(coverageCtaReachable({ offers_delivery: true, phone: "0501234567", delivery_nationwide: true })).toBe(false);
});
