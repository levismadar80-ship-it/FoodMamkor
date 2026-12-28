import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

// MEH-4145 — «מזמינים לפחות 3 ימים מראש» under the header status, with the real
// Hebrew plurals. Cells: not stated (no line) · a day · two days · a plain
// number · a week · two weeks · the cap.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- a test double, not a control on the site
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
vi.mock("@/components/FavoriteButton", () => ({ default: () => <span data-testid="fav-quiet" /> }));
vi.mock("@/components/ShareButton", () => ({ default: () => <span data-testid="share-quiet" /> }));

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";

const producer = {
  id: 7,
  name: "קונדיטוריה לדוגמה",
  avg_rating: 0,
  reviews_count: 0,
  trust_tier: 1,
  plan: "basic",
  favorites_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "יקנעם עילית",
};

const show = (order_lead_days, extra = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ProducerHeader producer={{ ...producer, order_lead_days }} {...extra} />
    </NextIntlClientProvider>,
  );
const line = () => screen.queryByTestId("producer-header-order-lead");

describe("ProducerHeader order lead days (MEH-4145)", () => {
  it.each([[null], [undefined]])("not stated (%s): no line", (days) => {
    show(days);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(producer.name);
    expect(line()).toBeNull();
  });

  it.each([
    [1, "מזמינים לפחות יום מראש"],
    [2, "מזמינים לפחות יומיים מראש"],
    [3, "מזמינים לפחות 3 ימים מראש"],
    [7, "מזמינים לפחות שבוע מראש"],
    [14, "מזמינים לפחות שבועיים מראש"],
    [30, "מזמינים לפחות 30 ימים מראש"],
  ])("%i days reads «%s»", (days, text) => {
    show(days);
    expect(line()).toHaveTextContent(text);
  });

  // The first free slot is already that many days ahead (Sapir 28/12: too many lines).
  it("with the clock line on the card: no second line about time", () => {
    show(3, { clockLine: true });
    expect(line()).toBeNull();
  });
});
