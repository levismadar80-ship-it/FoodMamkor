import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";

/**
 * Module:   ProducerCardFreeDeliveryTerms
 * Purpose:  The card states the business's own «free from» order total, the
 *           fact the «משלוח חינם» filter matches on (Sapir 26/12, MEH-4821), and
 *           its delivery minimum (Sapir 28/12).
 *           Kept out of ProducerCard.test.jsx, which is at its size limit.
 * Does NOT: cover an offer's threshold on its own (ProducerCard.test.jsx).
 */

vi.mock("next-intl", async () => {
  const { default: he } = await import("../messages/he.json");
  // The real Hebrew strings, with plain {name} values filled in.
  const read = (path) => path.split(".").reduce((node, key) => node?.[key], he);
  return {
    useTranslations: (scope) => Object.assign((key, values = {}) => {
      const text = read(scope ? `${scope}.${key}` : key);
      return typeof text === "string" ? text.replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all) : key;
    }, { has: () => false }),
    useLocale: () => "he",
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), delete: vi.fn(), get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/user-location", () => ({ useUserLocation: () => ({ coords: null }) }));
vi.mock("@/lib/cloudinary", async (o) => ({
  ...(await o()),
  optimizeCloudinary: (u) => u || null,
}));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(new Set()),
  isFavorited: () => false,
  setFavoritedLocal: () => {},
  subscribeFavorites: () => () => {},
}));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));
vi.mock("@phosphor-icons/react", async () => (await import("./helpers/phosphor-card-icons")).phosphorCardIcons);

const base = { id: 1, name: "משק לבדיקה", city: "חיפה", categories: [], images: [] };
const freeOffer = { offer_type: "free_delivery_above", threshold_value: 150, threshold_unit: "ils", starts_at: null, expires_at: null };

describe("ProducerCard — the business's own free-from total", () => {
  // Sapir 26/12: the «משלוח חינם» filter counts a business's own threshold,
  // so the card states it too (משק אבנעים: 35 ₪, free from 500 ₪).
  it("a nationwide shipper states its own free-from total", () => {
    render(<ProducerCard producer={{ ...base, delivers: true, delivery_nationwide: true, delivery_fee: 35, free_delivery_above: 500, active_offer: null }} />);
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent(/^משלוח לכל הארץ חינם מעל 500 ₪$/);
  });

  it("a delivery city with a total of its own keeps the business's total off the card", () => {
    render(<ProducerCard producer={{ ...base, delivers: true, delivery_nationwide: false, delivery_fee: 29, free_delivery_above: 250,
      delivery_areas: [{ city: "חיפה", delivery_fee: null, free_delivery_above: 400 }], active_offer: null }} />);
    expect(screen.queryByTestId("card-free-above")).not.toBeInTheDocument();
  });

  it("a local deliverer whose cities keep the business's terms states its total", () => {
    render(<ProducerCard producer={{ ...base, delivers: true, delivery_nationwide: false, delivery_fee: 29, free_delivery_above: 250,
      delivery_areas: [{ city: "קיסריה", delivery_fee: null, free_delivery_above: null }], active_offer: null }} />);
    expect(screen.getByTestId("card-free-above")).toHaveTextContent(/^חינם מעל 250 ₪$/);
  });

  // The server sends the lower of the two, the one an order is charged by.
  it("an offer with a higher total never replaces the lower one the business states", () => {
    render(<ProducerCard producer={{ ...base, delivers: true, delivery_nationwide: true, delivery_fee: 35, free_delivery_above: 100, active_offer: { ...freeOffer, threshold_value: 200 } }} />);
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent(/^משלוח לכל הארץ חינם מעל 100 ₪$/);
  });
});

describe("ProducerCard — the delivery minimum", () => {
  const line = (producer) => {
    render(<ProducerCard producer={{ ...base, delivers: true, active_offer: null, ...producer }} />);
    return screen.getByTestId("card-fulfillment");
  };

  it("stands after the fee", () => {
    line({ delivery_fee: 20, delivery_min_order: 150 });
    expect(screen.getByTestId("card-delivery-terms")).toHaveTextContent(/^משלוח: 20 ₪, מינימום 150 ₪$/);
  });

  it("stands after free delivery from a total", () => {
    line({ delivery_fee: 35, free_delivery_above: 500, delivery_min_order: 150 });
    expect(screen.getByTestId("card-delivery-terms")).toHaveTextContent(/^משלוח חינם מעל 500 ₪, מינימום 150 ₪$/);
  });

  // Sapir 28/12: two cards in a row on a phone have no room for it.
  it("leaves the service alone on a narrow card", () => {
    line({ delivery_fee: 20, delivery_min_order: 150 });
    expect(screen.getByTestId("card-delivery-short")).toHaveTextContent(/^משלוח$/);
  });

  it("belongs to delivery: a business without it states no minimum", () => {
    expect(line({ delivers: false, offers_pickup: true, delivery_min_order: 150 })).not.toHaveTextContent("מינימום");
  });
});
