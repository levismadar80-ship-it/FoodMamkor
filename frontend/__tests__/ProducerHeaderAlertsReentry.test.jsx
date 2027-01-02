import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * MEH-1693 — the producer page's ONE AlertPrefsPanel mount, after the bell retired.
 *
 * MEH-1609 added an alerts_reentry bell to the actions row because the panel was
 * otherwise unreachable here: FavoriteButton suppresses its inline auto-open for
 * variant="quiet" AND variant="gallery" (MEH-1334 — "a block panel inside the
 * flex row breaks the layout"), which are the only two variants this page uses.
 * MEH-1693 removed the bell and lifted the open-state to ProducerDetail, so the
 * SAVE opens the panel instead. The heart itself is on the photo (ImageGallery)
 * at every width since 28/12/2026.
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
    expect(await screen.findByTestId("producer-header")).toBeInTheDocument();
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
    expect(await screen.findByTestId("producer-header")).toBeInTheDocument();
    expect(screen.queryByTestId("alert-prefs-panel")).not.toBeInTheDocument();
  });

  it("logged in but NOT favorited — no panel even when alertsOpen", async () => {
    mockUser = { id: "u-1" };
    renderHeader({ alertsOpen: true });
    expect(await screen.findByTestId("producer-header")).toBeInTheDocument();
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
    expect(await screen.findByTestId("producer-header")).toBeInTheDocument();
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
 * MEH-2770, MEH-4821 — the panel never sits in the page flow. On a phone it is
 * the site's one bottom sheet, over a dimmed page; from lg a panel under the
 * bell. Both have the way out an in-flow one never needed: Esc and a press
 * outside close it, a press inside does not.
 */
const atWidth = (wide) =>
  vi.spyOn(window, "matchMedia").mockImplementation((query) => /** @type {any} */ ({
    matches: /min-width: 1024px/.test(query) && wide,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));

describe("ProducerHeader — floating AlertPrefsPanel (MEH-2770)", () => {
  beforeEach(() => {
    mockUser = { id: "u-1" };
    mockFavorited = true;
    favListeners.clear();
    atWidth(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it("from lg it hangs under the bell, out of the flow, with no scrim", async () => {
    renderHeader({ alertsOpen: true });
    const wrap = await screen.findByTestId("alerts-reentry-panel");
    expect(wrap).toHaveClass("absolute", "w-80");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("on a phone it is the site's sheet, only while open, and a press on the dimmed page closes it", async () => {
    atWidth(false);
    const onCloseAlerts = vi.fn();
    const { rerender } = renderHeader({ alertsOpen: true, onCloseAlerts });
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveAttribute("data-testid", "alerts-reentry-panel");
    expect(screen.getByTestId("dialog-sheet-handle")).toBeInTheDocument();
    onCloseAlerts.mockClear();
    fireEvent.click(screen.getByTestId("alert-prefs-panel"));
    expect(onCloseAlerts).not.toHaveBeenCalled();
    fireEvent.click(sheet.parentElement);
    expect(onCloseAlerts).toHaveBeenCalledTimes(1);
    rerender(<ProducerHeader producer={producer} primaryCategory={null} hasImages alertsOpen={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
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
    await screen.findByTestId("producer-header");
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
        <>
          {/* The heart is on the photo, a sibling of the header (Sapir 28/12). */}
          <button data-testid="fav" onClick={() => setOpen(true)} />
          <ProducerHeader producer={producer} primaryCategory={null} hasImages alertsOpen={open}
            onCloseAlerts={() => setOpen(false)} />
        </>
      );
    }
    render(<Host />);
    fireEvent.click(await screen.findByTestId("fav"));
    await screen.findByTestId("alert-prefs-panel");
    await expectBackCloses(() => screen.queryByTestId("alert-prefs-panel") !== null);
  });
});
