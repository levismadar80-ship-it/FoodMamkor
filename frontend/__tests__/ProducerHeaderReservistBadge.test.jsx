/**
 * MEH-4339 — «עסק של מילואימניקים» sits beside the business name (it moved
 * up from «אודות», MEH-2693). Every other badge stays out of the header
 * (MEH-1334), except the verified seal, which shows here only with photos.
 * Cells: not declared / declared alone / declared beside many badges, each
 * with and without photos.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    if (key === "producer.detail.header.review_count") return `${vars?.count} ביקורות`;
    return key;
  },
  // MEH-1334: ProducerHeader reads the locale for the vacation return date.
  useLocale: () => "he",
}));

// ReviewExcerpt (chunk 2) is a child of ProducerHeader — stub its api so the
// header test stays isolated to the trust-strip anchor (empty reviews → the
// excerpt renders nothing, leaving the anchor as the sole link).
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { get: () => Promise.resolve({ data: { reviews: [] } }) } }));

// Stub the child components + Phosphor icons ProducerHeader composes.
// The header decides WHICH badges sit beside the name by passing hideKeys;
// this stub renders exactly the keys the real BadgeRow would (allBadges minus
// hideKeys), so the cells read the header's decision, not a hard-coded list.
vi.mock("@/components/BadgeRow", async () => {
  const { allBadges } = await import("@/lib/badges");
  return {
    default: ({ producer, hideKeys = [] }) => (
      <div data-testid="badge-row">
        {allBadges(producer)
          .filter((b) => !hideKeys.includes(b.key))
          .map((b) => <span key={b.key} data-badge={b.key} />)}
      </div>
    ),
  };
});
vi.mock("@/components/CategoryTag", () => ({ default: () => <span data-testid="cat" /> }));
vi.mock("@/components/KashrutBadgeStrip", () => ({ default: () => <div data-testid="kashrut" /> }));
vi.mock("@/components/TrustBadge", () => ({ default: () => <div data-testid="trust" /> }));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  // MEH-2592: the header now renders the category's registry glyph, which
  // pulls the whole Phosphor family through lib/category-registry — keep the
  // real module and override only the stubs this file always stubbed.
  ...(await importOriginal()),
  MapPin: () => <span />,
  Heart: () => <span />,
  Star: () => <span data-testid="star" />,
  Truck: () => <span />,
  StarOfDavid: () => <span />,
  Bell: () => <span />,
}));
// MEH-1609: the header now reads auth + the favorites-cache to decide whether
// to offer the alerts re-entry control. This suite is about the trust strip,
// so it stays logged-out (control absent) — the control's own states are
// covered in ProducerHeaderAlertsReentry.test.jsx.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(),
  isFavorited: () => false,
  subscribeFavorites: () => () => {},
}));
vi.mock("@/components/AlertPrefsPanel", () => ({
  default: () => <div data-testid="alert-prefs-panel" />,
}));
// MEH-1334: the quiet-actions row children are separately tested — stub them
// so this suite stays focused on the header's own render logic.
vi.mock("@/components/FavoriteButton", () => ({
  default: () => <button data-testid="fav-quiet" />,
}));
vi.mock("@/components/ShareButton", () => ({
  default: () => <button data-testid="share-quiet" />,
}));

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";

const base = {
  name: "דבש הרמה",
  reviews_count: 0,
  plan: "basic",
  favorites_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "קצרין",
};
const many = {
  reservist_owned: true,
  verification_tier: "verified",
  grass_fed: true,
  vegetarian_scope: "all",
  has_gluten_free_products: true,
};

const shown = (container) =>
  [...container.querySelectorAll('[data-testid="badge-row"] [data-badge]')].map((el) => el.getAttribute("data-badge"));

describe("ProducerHeader reservist badge beside the name (MEH-4339)", () => {
  for (const hasImages of [true, false]) {
    const tag = hasImages ? "with photos" : "no photos";

    it(`${tag}: not declared → no reservist pill`, () => {
      const { container } = render(
        <ProducerHeader producer={{ ...base, grass_fed: true }} primaryCategory={null} hasImages={hasImages} />,
      );
      expect(shown(container)).not.toContain("reservist_owned");
    });

    it(`${tag}: declared alone → the one pill`, () => {
      const { container } = render(
        <ProducerHeader producer={{ ...base, reservist_owned: true }} primaryCategory={null} hasImages={hasImages} />,
      );
      expect(shown(container)).toEqual(["reservist_owned"]);
    });

    it(`${tag}: declared beside many badges → only the seal (photos) and the reservist pill`, () => {
      const { container } = render(
        <ProducerHeader producer={{ ...base, ...many }} primaryCategory={null} hasImages={hasImages} />,
      );
      expect(shown(container)).toEqual(hasImages ? ["verified", "reservist_owned"] : ["reservist_owned"]);
    });
  }

  it("the pill is on the line under the name, off the photo (Sapir 28/12)", () => {
    const { container } = render(
      <ProducerHeader producer={{ ...base, reservist_owned: true }} primaryCategory={null} hasImages />,
    );
    const h1 = container.querySelector("h1");
    const pill = container.querySelector('[data-badge="reservist_owned"]');
    expect(screen.getByTestId("producer-title")).not.toContainElement(pill);
    expect(h1.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
