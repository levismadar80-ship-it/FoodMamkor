import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";

// MEH-4050: ONE average at the top of the business page — the one backed by
// more reviews (Sapir 30/11). Google has more → its chip under the one-liner
// and our rating leaves the facts line; we have more → our rating, no chip.
vi.mock("next-intl", () => {
  const fn = (key, vars) => (key.endsWith("review_count") ? `${key}:${vars?.count}` : key);
  fn.rich = (key) => key;
  return { useTranslations: () => fn, useLocale: () => "he" };
});
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

// Stub the child components + Phosphor icons ProducerHeader composes.
vi.mock("@/components/BadgeRow", () => ({ default: () => <div data-testid="badge-row" /> }));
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
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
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

const GOOGLE = {
  status: 200,
  data: { rating: 4.5, user_rating_count: 610, google_maps_uri: "https://maps.google.com/?cid=42" },
};
const base = {
  id: "p1",
  name: "פתפותים",
  trust_tier: 1,
  plan: "basic",
  favorites_count: 0,
  availability_state: "accepting_orders",
  categories: [],
  city: "עמיעד",
};

function renderHeader(producer) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ProducerHeader producer={producer} primaryCategory={null} hasImages />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockImplementation((path) =>
    path.endsWith("/google-rating") ? Promise.resolve(GOOGLE) : Promise.resolve({ data: { reviews: [] } }),
  );
});

const googleCalls = () => apiMock.get.mock.calls.filter(([p]) => p.endsWith("/google-rating"));

describe("ProducerHeader Google chip (MEH-4050)", () => {
  it("0 own reviews + mapped: the Google chip, no own rating fact", async () => {
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 0, avg_rating: null });
    expect(await screen.findByTestId("google-rating-chip")).toBeTruthy();
    expect(screen.queryByTestId("trust-strip-rating")).toBeNull();
  });

  it("3 own vs 610 Google: only the Google chip at the top, above the facts line", async () => {
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 3, avg_rating: 4.9 });
    expect(await screen.findByTestId("google-rating-chip")).toBeTruthy();
    expect(screen.queryByTestId("trust-strip-rating")).toBeNull();
    // our 4.9 is not printed at the top — one rating only
    expect(screen.getByTestId("producer-header").textContent).not.toContain("4.9");
    // the chip comes before the facts line (layout 1)
    const chip = screen.getByTestId("google-rating-chip");
    const meta = screen.getByTestId("producer-header-meta");
    expect(chip.compareDocumentPosition(meta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("more own reviews than Google: our rating leads, no chip", async () => {
    apiMock.get.mockImplementation((path) =>
      path.endsWith("/google-rating")
        ? Promise.resolve({ ...GOOGLE, data: { ...GOOGLE.data, user_rating_count: 12 } })
        : Promise.resolve({ data: { reviews: [] } }),
    );
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 40, avg_rating: 4.9 });
    await waitFor(() => expect(googleCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("trust-strip-rating")).toBeTruthy();
    expect(screen.queryByTestId("google-rating-chip")).toBeNull();
  });

  it("own reviews + Google ineligible (204): our rating stays, no chip", async () => {
    apiMock.get.mockImplementation((path) =>
      path.endsWith("/google-rating") ? Promise.resolve({ status: 204, data: "" }) : Promise.resolve({ data: { reviews: [] } }),
    );
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 1, avg_rating: 5 });
    await waitFor(() => expect(googleCalls()).toHaveLength(1));
    expect(screen.getByTestId("trust-strip-rating")).toBeTruthy();
    expect(screen.queryByTestId("google-rating-chip")).toBeNull();
  });

  it("not mapped: no Google request at all", async () => {
    renderHeader({ ...base, google_place_id: null, reviews_count: 0, avg_rating: null });
    await new Promise((r) => setTimeout(r, 20));
    expect(googleCalls()).toHaveLength(0);
    expect(screen.queryByTestId("google-rating-chip")).toBeNull();
  });
});

// Load jumps (04/12): the rating arrives from the browser after the page is
// drawn. Until then the chip's line is held empty, so the answer fills a slot
// instead of pushing the facts line, the button and the rest of the page down.
describe("ProducerHeader holds the Google chip's line while it loads (04/12)", () => {
  it("mapped: an empty slot in the first frame, then the chip in its place", async () => {
    let answer;
    apiMock.get.mockImplementation((path) =>
      path.endsWith("/google-rating")
        ? new Promise((r) => { answer = r; })
        : Promise.resolve({ data: { reviews: [] } }),
    );
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 0, avg_rating: null });
    const slot = screen.getByTestId("google-rating-chip-slot");
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.textContent).toBe("");
    expect(screen.queryByTestId("google-rating-chip")).toBeNull();
    await waitFor(() => expect(answer).toBeTypeOf("function"));
    answer(GOOGLE);
    expect(await screen.findByTestId("google-rating-chip")).toBeTruthy();
    expect(screen.queryByTestId("google-rating-chip-slot")).toBeNull();
  });

  it("mapped but ineligible (204): the slot closes, nothing is left behind", async () => {
    apiMock.get.mockImplementation((path) =>
      path.endsWith("/google-rating") ? Promise.resolve({ status: 204, data: "" }) : Promise.resolve({ data: { reviews: [] } }),
    );
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 1, avg_rating: 5 });
    await waitFor(() => expect(screen.queryByTestId("google-rating-chip-slot")).toBeNull());
    expect(screen.queryByTestId("google-rating-chip")).toBeNull();
  });

  it("request fails: the slot closes too", async () => {
    apiMock.get.mockImplementation((path) =>
      path.endsWith("/google-rating") ? Promise.reject(new Error("boom")) : Promise.resolve({ data: { reviews: [] } }),
    );
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 0, avg_rating: null });
    await waitFor(() => expect(screen.queryByTestId("google-rating-chip-slot")).toBeNull());
  });

  it("our own count already at Google's minimum: no slot (Google might not lead)", () => {
    apiMock.get.mockImplementation(() => new Promise(() => {}));
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 10, avg_rating: 4.8 });
    expect(screen.queryByTestId("google-rating-chip-slot")).toBeNull();
    expect(screen.getByTestId("trust-strip-rating")).toBeTruthy();
  });

  it("mapped with own reviews: the facts line keeps its 28px when our rating leaves it", async () => {
    renderHeader({ ...base, google_place_id: "ChIJ", reviews_count: 3, avg_rating: 4.9 });
    expect(screen.getByTestId("producer-header-meta").className).toContain("min-h-7");
    expect(await screen.findByTestId("google-rating-chip")).toBeTruthy();
    expect(screen.getByTestId("producer-header-meta").className).toContain("min-h-7");
  });

  it("not mapped: no slot at all", () => {
    renderHeader({ ...base, google_place_id: null, reviews_count: 0, avg_rating: null });
    expect(screen.queryByTestId("google-rating-chip-slot")).toBeNull();
  });
});
