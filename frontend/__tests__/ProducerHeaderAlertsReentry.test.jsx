import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * MEH-1693 — the producer page's ONE AlertPrefsPanel mount, after the bell retired.
 *
 * MEH-1609 added an alerts_reentry bell to the actions row because the panel was
 * otherwise unreachable here: FavoriteButton suppresses its inline auto-open for
 * variant="quiet" AND variant="gallery" (MEH-1334 — "a block panel inside the
 * flex row breaks the layout"), which are the only two variants this page uses.
 * MEH-1693 removed the bell and lifted the open-state to ProducerDetail, so the
 * SAVE opens the panel instead — for the desktop quiet heart and the mobile hero
 * heart alike.
 *
 * What this suite pins is unchanged in spirit: HOW MANY panels mount and WHEN.
 * The header no longer owns the state, so `alertsOpen` arrives as a prop and the
 * close paths are asserted as callbacks. The panel's internals stay out of scope.
 */

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    if (key === "producer.detail.header.review_count") return `${vars?.count} ביקורות`;
    return key;
  },
  useLocale: () => "he",
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  default: { get: () => Promise.resolve({ data: { reviews: [] } }) },
}));

vi.mock("@/components/BadgeRow", () => ({ default: () => <div /> }));
vi.mock("@/components/CategoryTag", () => ({ default: () => <span /> }));
vi.mock("@/components/KashrutBadgeStrip", () => ({ default: () => <div /> }));
vi.mock("@/components/TrustBadge", () => ({ default: () => <div /> }));
// Expose onFavorited so a test can fire the save the way the real heart does.
vi.mock("@/components/FavoriteButton", () => ({
  default: ({ onFavorited }) => (
    <button data-testid="fav-quiet" onClick={() => onFavorited?.()} />
  ),
}));
vi.mock("@/components/ShareButton", () => ({
  default: () => <button data-testid="share-quiet" />,
}));
// Bell is deliberately NOT exported by this mock — if a future edit re-imports
// it, the component throws here rather than silently rendering a second entry
// point. MEH-2592: the mock now spreads the real module (the header renders
// the category's registry glyph, which needs the whole Phosphor family), so
// the guard is kept by overriding `Bell` to undefined explicitly — a bare
// spread would have let the real Bell through and voided the check.
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
  MapPin: () => <span />,
  Heart: () => <span />,
  Star: () => <span />,
  Truck: () => <span />,
  Clock: () => <span />, // MEH-3028
  StarOfDavid: () => <span />,
  Bell: undefined,
}));

// MEH-2526: the permanent updates button (its own suite:
// ProducerUpdatesButton.test.jsx) is stubbed so the icon map above stays the
// retired-bell guard for ProducerHeader's OWN imports.
vi.mock("@/components/ProducerUpdatesButton", () => ({
  default: () => <button data-testid="producer-updates-button" />,
}));

vi.mock("@/components/AlertPrefsPanel", () => ({
  default: ({ onClose }) => (
    <div data-testid="alert-prefs-panel">
      <button data-testid="panel-close" onClick={onClose} />
    </div>
  ),
}));

// Mutable auth + favorites doubles so each case can set its own state.
let mockUser = null;
let mockFavorited = false;
const favListeners = new Set();

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: mockUser }) }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(),
  isFavorited: () => mockFavorited,
  subscribeFavorites: (fn) => {
    favListeners.add(fn);
    return () => favListeners.delete(fn);
  },
}));

/** Flip the shared favorites-cache the way a heart elsewhere on the page would. */
function setFavoritedExternally(next) {
  mockFavorited = next;
  favListeners.forEach((fn) => fn());
}

import ProducerHeader from "@/app/[locale]/producer/[id]/components/ProducerHeader";
import { useState } from "react";
import { expectBackCloses, screenWidth, standOnPage } from "./helpers/phone-back";

const producer = {
  id: "p-1",
  name: "חוות הדבש של מירי",
  avg_rating: 4.8,
  reviews_count: 12,
  trust_tier: 1,
  plan: "basic",
  favorites_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "תל אביב",
};

const renderHeader = (props = {}) =>
  render(
    <ProducerHeader producer={producer} primaryCategory={null} hasImages {...props} />
  );

describe("ProducerHeader — single AlertPrefsPanel mount (MEH-1693)", () => {
  beforeEach(() => {
    mockUser = null;
    mockFavorited = false;
    favListeners.clear();
  });

  it("the retired bell is gone — no control, no its testid, at any state", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    renderHeader({ alertsOpen: true });
    expect(await screen.findByTestId("fav-quiet")).toBeInTheDocument();
    expect(screen.queryByTestId("alerts-reentry")).not.toBeInTheDocument();
    // Assert on the i18n KEY, not the Hebrew string: the key is deleted from
    // both message twins, so the mocked useTranslations falls through to
    // echoing the key — which is what would render if the control came back
    // under a different testid. Keeping the literal here would also put Hebrew
    // copy in source, which the repo forbids outside messages/*.json.
    expect(
      screen.queryByText("producer.detail.header.alerts_reentry")
    ).not.toBeInTheDocument();
  });

  it("guest sees no panel even when the page asks for it", async () => {
    mockFavorited = true; // even if a stale cache says favorited
    renderHeader({ alertsOpen: true });
    expect(await screen.findByTestId("fav-quiet")).toBeInTheDocument();
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("logged in but NOT favorited — no panel even when alertsOpen", async () => {
    mockUser = { id: "u-1" };
    renderHeader({ alertsOpen: true });
    expect(await screen.findByTestId("fav-quiet")).toBeInTheDocument();
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("favorited + logged in + alertsOpen renders EXACTLY ONE panel", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    renderHeader({ alertsOpen: true });
    await waitFor(() =>
      expect(screen.getAllByTestId("alert-prefs-panel")).toHaveLength(1)
    );
  });

  // MEH-4467: the signed-out reset runs during render, not in the watch effect.
  // Signing out with the panel open must still drop `favorited`, which asks
  // the page to close the panel (a stale true would re-open it on sign-in).
  it("signing out drops the favorite and asks the page to close the panel", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    const onCloseAlerts = vi.fn();
    const { rerender } = renderHeader({ alertsOpen: true, onCloseAlerts });
    await waitFor(() => expect(screen.getAllByTestId("alert-prefs-panel")).toHaveLength(1));
    onCloseAlerts.mockClear(); // the first frame (favorited still false) already asked once
    mockUser = null;
    rerender(
      <ProducerHeader producer={producer} primaryCategory={null} hasImages alertsOpen onCloseAlerts={onCloseAlerts} />
    );
    await waitFor(() => expect(onCloseAlerts).toHaveBeenCalled());
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("alertsOpen=false keeps the panel closed — it is not self-opening", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    renderHeader({ alertsOpen: false });
    expect(await screen.findByTestId("fav-quiet")).toBeInTheDocument();
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("the quiet heart's save asks the PAGE to open — it does not open locally", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    const onOpenAlerts = vi.fn();
    renderHeader({ alertsOpen: false, onOpenAlerts });
    const heart = await screen.findByTestId("fav-quiet");

    fireEvent.click(heart);
    expect(onOpenAlerts).toHaveBeenCalledTimes(1);
    // Still closed: the header does not own the state, so nothing opens until
    // the page flips the prop. This is the lift, asserted.
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("the panel's own onClose delegates upward", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    const onCloseAlerts = vi.fn();
    renderHeader({ alertsOpen: true, onCloseAlerts });
    await screen.findByTestId("alert-prefs-panel");

    fireEvent.click(screen.getByTestId("panel-close"));
    expect(onCloseAlerts).toHaveBeenCalled();
  });

  it("un-saving while the panel is open asks the page to close it", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    const onCloseAlerts = vi.fn();
    renderHeader({ alertsOpen: true, onCloseAlerts });
    await screen.findByTestId("alert-prefs-panel");
    onCloseAlerts.mockClear();

    // A heart on ANY surface un-saves — the shared cache is the channel.
    setFavoritedExternally(false);
    await waitFor(() => expect(onCloseAlerts).toHaveBeenCalled());
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

});

/**
 * MEH-2770 — the panel floats instead of sitting in the page flow. Sapir picked
 * option א׳ (bell menu on desktop, sheet on mobile). What is pinned here:
 * the wrapper is out of flow on BOTH viewports (fixed below lg, absolute at
 * lg+), a scrim exists only while open, and the floating panel has the way
 * out an in-flow one never needed: Esc and an outside tap close it, a tap
 * inside does not.
 */
describe("ProducerHeader — floating AlertPrefsPanel (MEH-2770)", () => {
  beforeEach(() => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    favListeners.clear();
  });

  it("the wrapper is out of flow on mobile (fixed) and desktop (lg:absolute)", async () => {
    renderHeader({ alertsOpen: true });
    const wrap = await screen.findByTestId("alerts-reentry-panel");
    const cls = wrap.className.split(/\s+/);
    expect(cls).toContain("fixed");
    expect(cls).toContain("lg:absolute");
    expect(cls).toContain("lg:w-80");
    // the old in-flow spacer is gone
    expect(cls).not.toContain("mt-3");
  });

  it("scrim renders only while open (mobile only)", async () => {
    const { rerender } = renderHeader({ alertsOpen: true });
    const scrim = await screen.findByTestId("alerts-panel-scrim");
    expect(scrim.className.split(/\s+/)).toContain("lg:hidden");
    rerender(<ProducerHeader producer={producer} primaryCategory={null} hasImages alertsOpen={false} />);
    expect(screen.queryByTestId("alerts-panel-scrim")).not.toBeInTheDocument();
  });

  it("Escape closes the panel", async () => {
    const onCloseAlerts = vi.fn();
    renderHeader({ alertsOpen: true, onCloseAlerts });
    await screen.findByTestId("alert-prefs-panel");
    // MEH-1522: under React 19 a slow runner can find the panel before its
    // listener effect has run; flush passive effects before firing events.
    await act(async () => {});
    onCloseAlerts.mockClear();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseAlerts).toHaveBeenCalledTimes(1);
  });

  it("a tap outside closes; a tap inside does not", async () => {
    const onCloseAlerts = vi.fn();
    renderHeader({ alertsOpen: true, onCloseAlerts });
    const panel = await screen.findByTestId("alert-prefs-panel");
    // MEH-1522: under React 19 a slow runner can find the panel before its
    // listener effect has run; flush passive effects before firing events.
    await act(async () => {});
    onCloseAlerts.mockClear();

    fireEvent.mouseDown(panel);
    expect(onCloseAlerts).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.body);
    expect(onCloseAlerts).toHaveBeenCalledTimes(1);
  });

  it("closed panel listens to nothing — Esc and outside taps are inert", async () => {
    const onCloseAlerts = vi.fn();
    renderHeader({ alertsOpen: false, onCloseAlerts });
    await screen.findByTestId("fav-quiet");
    // MEH-1522: under React 19 a slow runner can find the panel before its
    // listener effect has run; flush passive effects before firing events.
    await act(async () => {});
    onCloseAlerts.mockClear();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.mouseDown(document.body);
    expect(onCloseAlerts).not.toHaveBeenCalled();
  });
});

describe("the phone's Back (MEH-4467)", () => {
  it("closes the alerts sheet and stays on the page", async () => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    screenWidth(375);
    standOnPage();
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <ProducerHeader producer={producer} primaryCategory={null} hasImages alertsOpen={open}
          onOpenAlerts={() => setOpen(true)} onCloseAlerts={() => setOpen(false)} />
      );
    }
    render(<Host />);
    fireEvent.click(await screen.findByTestId("fav-quiet"));
    await screen.findByTestId("alert-prefs-panel");
    await expectBackCloses(() => screen.queryByTestId("alert-prefs-panel") !== null);
  });
});
