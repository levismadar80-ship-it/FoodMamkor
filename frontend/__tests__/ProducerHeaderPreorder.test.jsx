import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-3961: on a business that takes orders on the site, the header said
// «ההזמנות סגורות עכשיו» while «להזמנה» was open and sent a request. The
// header now offers a pre-order in that state. Rendered for real, with the
// clock frozen on a Friday evening (Israel) outside a Sunday-only window.
vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => (vars?.day ? `${key}|${vars.day}|${vars.time}` : key),
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ default: { get: () => Promise.resolve({ data: { reviews: [] } }) } }));
vi.mock("@/components/BadgeRow", () => ({ default: () => <div data-testid="badge-row" /> }));
vi.mock("@/components/KashrutBadgeStrip", () => ({ default: () => <div data-testid="kashrut" /> }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(),
  isFavorited: () => false,
  subscribeFavorites: () => () => {},
}));
vi.mock("@/components/AlertPrefsPanel", () => ({ default: () => <div /> }));
vi.mock("@/components/FavoriteButton", () => ({ default: () => <button /> }));
vi.mock("@/components/ShareButton", () => ({ default: () => <button /> }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerSections", () => ({
  parseHasLocation: () => false,
}));

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";

// Friday 2026-11-27 18:00 UTC = 20:00 in Israel.
const FRIDAY_EVENING = new Date("2026-11-27T18:00:00Z");
const base = {
  id: 7,
  name: "מאפיית רוח השדה",
  avg_rating: 0,
  reviews_count: 0,
  trust_tier: 1,
  plan: "basic",
  favorites_count: 0,
  categories: [],
  city: "זכרון יעקב",
  order_window: { sunday: { open: "07:00", close: "14:00" } },
};

describe("ProducerHeader — order hours closed (MEH-3961)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FRIDAY_EVENING);
  });
  afterEach(() => vi.useRealTimers());

  it("offers a pre-order when the business takes orders on the site", async () => {
    render(<ProducerHeader producer={{ ...base, takes_site_orders: true, order_slot_open: true, products: [{ id: 1 }] }} />);
    const tag = await screen.findByTestId("status-preorder");
    expect(tag).toHaveTextContent("producer.detail.header.status.preorder|opening_hours.weekdays.sun|7:00");
    expect(screen.queryByTestId("status-orders-closed")).toBeNull();
  });

  it("still says orders are closed when the business does not take site orders", async () => {
    render(<ProducerHeader producer={{ ...base, takes_site_orders: false }} />);
    expect(await screen.findByTestId("status-orders-closed")).toHaveTextContent(
      "producer.detail.header.status.orders_closed",
    );
    expect(screen.queryByTestId("status-preorder")).toBeNull();
  });

  it("still says orders are closed when site orders are on but there is nothing to order", async () => {
    render(<ProducerHeader producer={{ ...base, takes_site_orders: true, order_slot_open: true, products: [] }} />);
    expect(await screen.findByTestId("status-orders-closed")).toBeInTheDocument();
  });

  // MEH-4261: the same answer as «להזמנה» — no open time, no pre-order line.
  it("still says orders are closed when there is no open pickup or delivery time", async () => {
    render(
      <ProducerHeader producer={{ ...base, takes_site_orders: true, order_slot_open: false, products: [{ id: 1 }] }} />,
    );
    expect(await screen.findByTestId("status-orders-closed")).toBeInTheDocument();
    expect(screen.queryByTestId("status-preorder")).toBeNull();
  });
});
