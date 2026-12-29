import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

/**
 * The header does not repeat the hero's three circles (ImageGallery), and the
 * alerts panel it holds re-reads after a write of the bell.
 * The button's own behaviour: ProducerUpdatesButton.test.jsx.
 */

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: () => Promise.resolve({ data: { reviews: [] } }) },
}));
vi.mock("@/components/BadgeRow", () => ({ default: () => <div /> }));
vi.mock("@/components/KashrutBadgeStrip", () => ({ default: () => <div /> }));
vi.mock("@/components/FavoriteButton", () => ({ default: () => <button data-testid="fav" /> }));
vi.mock("@/components/ShareButton", () => ({ default: () => <button data-testid="share" /> }));
const panel = vi.hoisted(() => ({ mounts: 0 }));
vi.mock("@/components/AlertPrefsPanel", async () => {
  const { useEffect } = await import("react");
  return {
    default: function PanelStub() {
      useEffect(() => {
        panel.mounts += 1;
      }, []);
      return <div data-testid="alert-prefs-panel" />;
    },
  };
});
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  // MEH-2592: the header renders the category's registry glyph (whole Phosphor
  // family via lib/category-registry) — keep the real module, override the stubs.
  ...(await importOriginal()),
  Star: () => <span />,
  StarOfDavid: () => <span />,
}));

vi.mock("@/components/ProducerUpdatesButton", () => ({ default: () => <button data-testid="producer-updates-button" /> }));

const session = vi.hoisted(() => ({ user: null, favorited: false }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: session.user }) }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(),
  isFavorited: () => session.favorited,
  subscribeFavorites: () => () => {},
}));

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";

const producer = {
  id: "p-1",
  name: "חוות הדבש",
  reviews_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "תל אביב",
};

beforeEach(() => {
  panel.mounts = 0;
  session.user = null;
  session.favorited = false;
});

describe("MEH-4467 · the heart, the share and the bell stand once, on the hero", () => {
  it.each([true, false])("photo: %s — the header mounts none of them", (hasImages) => {
    render(<ProducerHeader producer={producer} primaryCategory={null} hasImages={hasImages} />);
    for (const id of ["producer-updates-button", "fav", "share"]) expect(screen.queryByTestId(id)).toBeNull();
  });
});

describe("MEH-2526 · an open panel never shows prefs older than the button's write", () => {
  it("a new panelKey from the page re-mounts (re-reads) the open AlertPrefsPanel", async () => {
    session.user = { id: "u1" };
    session.favorited = true;
    const props = {
      producer,
      primaryCategory: null,
      hasImages: true,
      alertsOpen: true,
      onCloseAlerts: () => {},
    };
    const { rerender } = render(<ProducerHeader {...props} panelKey={0} />);
    await screen.findByTestId("alert-prefs-panel");
    // MEH-4142: the stub counts in useEffect, which can run after the div is
    // in the DOM (React 19 under CI load), so wait for the count.
    await waitFor(() => expect(panel.mounts).toBe(1));

    // The page bumps panelKey after any bell write (the hero circle).
    // A stale mount would let the panel's Save PUT the pre-write values back.
    rerender(<ProducerHeader {...props} panelKey={1} />);

    await waitFor(() => expect(panel.mounts).toBe(2));
    expect(screen.getAllByTestId("alert-prefs-panel")).toHaveLength(1);
  });
});
