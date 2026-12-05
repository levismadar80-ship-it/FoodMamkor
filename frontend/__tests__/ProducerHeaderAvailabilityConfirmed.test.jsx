import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-2697 — «אושר ע״י בית העסק · …» under the header status. Cells: never
// confirmed (absent) · confirmed today (0) · 29 days ago (shown) · 30 days
// ago (absent: SHOW_FOR_DAYS in lib/availability-confirmed.js).
vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    if (key === "producer.detail.header.review_count") return `${vars?.count} ביקורות`;
    if (key === "producer.detail.header.availability_confirmed") return `confirmed:${vars?.days}`;
    return key;
  },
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
vi.mock("@/components/KashrutBadgeStrip", () => ({
  default: ({ className }) => <div data-testid="kashrut" className={className} />,
}));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  // The category glyph pulls the real Phosphor family through
  // lib/category-registry — keep it and override only the long-standing stubs.
  ...(await importOriginal()),
  MapPin: () => <span />,
  Heart: () => <span />,
  Star: () => <span data-testid="star" />,
  Truck: () => <span />,
  StarOfDavid: () => <span />,
  Bell: () => <span />,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(),
  isFavorited: () => false,
  subscribeFavorites: () => () => {},
}));
vi.mock("@/components/AlertPrefsPanel", () => ({ default: () => <div data-testid="alert-prefs-panel" /> }));
vi.mock("@/components/FavoriteButton", () => ({ default: () => <button data-testid="fav-quiet" /> }));
vi.mock("@/components/ShareButton", () => ({ default: () => <button data-testid="share-quiet" /> }));

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";

const NOW = new Date("2026-12-03T10:00:00Z");
const producer = {
  id: 7,
  name: "מחלבת רמת יותם",
  avg_rating: 0,
  reviews_count: 0,
  trust_tier: 1,
  plan: "basic",
  favorites_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "יקנעם עילית",
};
const daysAgo = (n) => new Date(NOW.getTime() - n * 24 * 3600 * 1000).toISOString();
const line = () => screen.queryByTestId("producer-header-availability-confirmed");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("ProducerHeader availability confirmation (MEH-2697)", () => {
  it("never confirmed: no line", () => {
    render(<ProducerHeader producer={{ ...producer, availability_confirmed_at: null }} />);
    expect(line()).toBeNull();
  });

  it("confirmed today: the line says 0 days", () => {
    render(<ProducerHeader producer={{ ...producer, availability_confirmed_at: daysAgo(0) }} />);
    expect(line()?.textContent).toBe("confirmed:0");
  });

  it("confirmed 29 days ago: still shown", () => {
    render(<ProducerHeader producer={{ ...producer, availability_confirmed_at: daysAgo(29) }} />);
    expect(line()?.textContent).toBe("confirmed:29");
  });

  it("confirmed 30 days ago: gone", () => {
    render(<ProducerHeader producer={{ ...producer, availability_confirmed_at: daysAgo(30) }} />);
    expect(line()).toBeNull();
  });
});
