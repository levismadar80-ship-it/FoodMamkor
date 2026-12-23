/**
 * Refs MEH-4467: a business hidden with «עסק בדיקה» (`noindex`) takes orders
 * from an admin only. The server-rendered page is anonymous, so the admin's
 * browser asks again; nobody else does, and no public business is read twice.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const apiGet = vi.fn();
vi.mock("@/lib/sentry-capture", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("@/lib/recently-viewed", () => ({ pushRecentlyViewed: vi.fn() }));
vi.mock("@/lib/contact-tracking", () => ({ trackProducerView: vi.fn() }));

const { useProducerData } = await import("@/app/[locale]/producer/[id]/hooks/useProducerData");

const HIDDEN = { id: "p1", name: "עסק בדיקה", noindex: true, takes_site_orders: false, locations: [] };
const PARAMS = { slug: "bdika" };
const OTHERS = { similar: [], nearby: [] };
const run = (initialProducer, isAdmin) =>
  renderHook((props) => useProducerData({ params: PARAMS, initialOtherBusinesses: OTHERS, ...props }), {
    initialProps: { initialProducer, isAdmin },
  });

describe("useProducerData — a hidden test business", () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { ...HIDDEN, takes_site_orders: true } });
  });

  it("opens ordering for an admin, also when the session is known only later", async () => {
    const { result, rerender } = run(HIDDEN, false);
    expect(apiGet).not.toHaveBeenCalled();
    rerender({ initialProducer: HIDDEN, isAdmin: true });
    await waitFor(() => expect(result.current.producer.takes_site_orders).toBe(true));
    expect(apiGet).toHaveBeenCalledWith("/producers/p1");
    expect(result.current.producer.name).toBe("עסק בדיקה");
  });

  it("reads nothing again for a customer, or for an admin on a public business", () => {
    const guest = run(HIDDEN, false);
    const publicPage = run({ ...HIDDEN, noindex: false }, true);
    expect(apiGet).not.toHaveBeenCalled();
    expect(guest.result.current.producer.takes_site_orders).toBe(false);
    expect(publicPage.result.current.producer.takes_site_orders).toBe(false);
  });
});
