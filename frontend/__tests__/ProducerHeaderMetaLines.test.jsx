import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { render, screen, within } from "@testing-library/react";

// MEH-2592 (30/10/2026, supersedes MEH-2403's two-line block): ONE facts line
// «rating · [glyph] category · city · מאז» (`producer-header-meta`) and ONE
// status line (the status alone, `producer-header-status-line`), then a tags
// row (`producer-header-tags`, the badges and the kosher chip; empty and hidden with nothing to tag).
// Cells for the facts line: (category+city) · (category only) ·
// (city only) · (neither, no reviews → the line is absent). At zero reviews
// the rating slot is EMPTY — no «אין ביקורות עדיין» pill (Sapir, 30/10). The
// status never sits inside the facts line.
// MEH-4467: the category rows carry their slug, so the shown name is the real
// he.json category_names.<slug> (lib/category-label.js asks t.has first).
vi.mock("next-intl", async () => {
  const he = (await import("@/messages/he.json")).default;
  const name = (key) => (key.startsWith("category_names.") ? he.category_names[key.slice(15)] : undefined);
  const t = (key, vars) => {
    if (key === "producer.detail.header.review_count") return `${vars?.count} ביקורות`;
    if (key === "producers.distance_approx") return `כ-${vars?.n} ק״מ`;
    return name(key) ?? key;
  };
  return {
    useTranslations: () => Object.assign(t, { has: (key) => name(key) !== undefined }),
    useLocale: () => "he",
  };
});
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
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

const baseProducer = {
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
const category = { id: 12, name: "חלב וגבינות", slug: "dairy" };

// MEH-4052: the status line renders only when it says something. Tests that
// need the line give the business an order window and freeze the clock inside
// it: Sunday 26/07/2026 11:00 Israel (08:00Z), window Sunday 09:00–13:00 → «פתוח
// להזמנות · עד 13:00» (2 h to close, so not closing_soon).
const OPEN_NOW = new Date("2026-07-26T08:00:00Z");
const windowed = { ...baseProducer, order_window: { sunday: [{ open: "09:00", close: "13:00" }] } };
function freezeInsideWindow() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(OPEN_NOW);
  });
  afterEach(() => vi.useRealTimers());
}

// MEH-4467: every fact draws its own dot before it, and the box around the line
// clips the first one of each row. N facts → N dots drawn, N−1 seen.
const factsWithDot = (meta) => {
  expect(meta.parentElement.className).toContain("overflow-x-clip");
  expect(meta.className).toContain("-ms-5");
  return [...meta.children].filter((fact) => fact.className.includes("before:content-['·']") && fact.className.includes("ps-5"));
};

describe("ProducerHeader facts line (MEH-2592)", () => {
  it("category + city: «category · city» with the category linking to its listing, the status outside", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    const link = within(meta).getByRole("link", { name: "חלב וגבינות" });
    expect(link).toHaveAttribute("href", "/producers?category=12");
    // Category first, city second — the Google/Yelp order, not the old city-first row.
    expect(meta.textContent.indexOf("חלב וגבינות")).toBeLessThan(meta.textContent.indexOf("יקנעם עילית"));
    expect(within(meta).queryByTestId("status-open")).toBeNull();
  });

  it("zero reviews: no pill, no anchor — the line opens with the category, one «·» before the city", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    expect(within(meta).queryByTestId("new-mark")).toBeNull();
    expect(within(meta).queryByTestId("trust-strip-rating")).toBeNull();
    expect(meta.textContent).not.toContain("producer.detail.header.new_mark");
    expect(meta.textContent.trim().startsWith("חלב וגבינות")).toBe(true);
    expect(factsWithDot(meta)).toHaveLength(2);
  });

  it("with reviews the #reviews anchor opens the line, separated from the category by one «·»", () => {
    render(
      <ProducerHeader
        producer={{ ...baseProducer, avg_rating: 4.8, reviews_count: 12 }}
        primaryCategory={category}
        hasImages
      />,
    );
    const meta = screen.getByTestId("producer-header-meta");
    const anchor = within(meta).getByTestId("trust-strip-rating");
    expect(anchor).toHaveAttribute("href", "#reviews");
    // rating · category · city → exactly two separators.
    expect(factsWithDot(meta)).toHaveLength(3);
    expect(meta.textContent.indexOf("4.8")).toBeLessThan(meta.textContent.indexOf("חלב וגבינות"));
  });

  it("the category carries its registry glyph in the category's own colour", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={{ id: 3, name: "לחמים ואפייה", slug: "bread" }} hasImages />);
    const link = screen.getByTestId("producer-header-category-link");
    const glyph = within(link).getByTestId("producer-header-category-glyph");
    // CATEGORY_STYLES.bread.color — the same colour as its map pin.
    expect(glyph.style.color).toBe("rgb(120, 90, 18)");
    expect(glyph).toHaveAttribute("aria-hidden", "true");
  });

  it("no line under the category or the rating (Sapir 28/12): the icon beside each is the cue, and the category's line comes on hover", () => {
    render(
      <ProducerHeader
        producer={{ ...baseProducer, avg_rating: 4.8, reviews_count: 12 }}
        primaryCategory={{ id: 3, name: "לחמים ואפייה", slug: "bread" }}
        hasImages
      />,
    );
    const link = screen.getByTestId("producer-header-category-link");
    const name = within(link).getByTestId("producer-header-category-name");
    const cls = (el) => (el.getAttribute("class") || "").split(/\s+/);
    expect(cls(name)).not.toContain("underline");
    expect(cls(name)).toContain("group-hover:underline");
    expect(within(link).getByTestId("producer-header-category-glyph")).toBeInTheDocument();
    expect(name).toHaveTextContent("לחמים ואפייה");
    const ratingCount = within(screen.getByTestId("trust-strip-rating")).getByText(/ביקורות|review_count/);
    expect(cls(ratingCount)).not.toContain("underline");
  });

  it("an unknown category gets a link but no glyph (no fallback Leaf)", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={{ id: 99, name: "קטגוריה חדשה" }} hasImages />);
    const link = screen.getByTestId("producer-header-category-link");
    expect(link).toHaveTextContent("קטגוריה חדשה");
    expect(within(link).queryByTestId("producer-header-category-glyph")).toBeNull();
  });

  it("«מאז {שנה}» closes the line, after the city, with the year dir=ltr", () => {
    render(<ProducerHeader producer={{ ...baseProducer, established_year: 1998 }} primaryCategory={category} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    const since = within(meta).getByTestId("established-year");
    expect(meta.textContent.indexOf("יקנעם עילית")).toBeLessThan(meta.textContent.indexOf(since.textContent));
    expect(within(since).getByText("1998")).toHaveAttribute("dir", "ltr");
  });

  it("category only (no reviews): the link alone, no separator", () => {
    render(<ProducerHeader producer={{ ...baseProducer, city: null }} primaryCategory={category} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    expect(within(meta).getByRole("link", { name: "חלב וגבינות" })).toHaveAttribute("href", "/producers?category=12");
    expect(factsWithDot(meta)).toHaveLength(1);
    expect(meta.textContent.trim()).toBe("חלב וגבינות");
  });

  it("city only (no reviews): just the city, no link, no separator", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={null} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    expect(meta.textContent.trim()).toBe("יקנעם עילית");
    expect(within(meta).queryByRole("link")).toBeNull();
  });

  it("neither city nor category nor reviews: the line is absent from the DOM (and, no window, no status line either — MEH-4052)", () => {
    render(<ProducerHeader producer={{ ...baseProducer, city: null }} primaryCategory={null} hasImages />);
    expect(screen.queryByTestId("producer-header-meta")).toBeNull();
    expect(screen.queryByTestId("producer-header-status-line")).toBeNull();
  });

  it("reviews but neither city nor category: the line is the rating anchor alone, no separator", () => {
    render(
      <ProducerHeader
        producer={{ ...baseProducer, city: null, avg_rating: 4.8, reviews_count: 12 }}
        primaryCategory={null}
        hasImages
      />,
    );
    const meta = screen.getByTestId("producer-header-meta");
    expect(within(meta).getByTestId("trust-strip-rating")).toBeInTheDocument();
    expect(factsWithDot(meta)).toHaveLength(1);
  });
});

describe("ProducerHeader status line + tags row (MEH-2592)", () => {
  freezeInsideWindow();

  it("the status renders alone on its own line, keeping its MEH-1546 id and tone", () => {
    render(<ProducerHeader producer={windowed} primaryCategory={category} hasImages />);
    const statusLine = screen.getByTestId("producer-header-status-line");
    const status = within(statusLine).getByTestId("status-open");
    expect(statusLine.className).toMatch(/text-primary/);
    expect(statusLine.textContent).toBe(status.textContent);
    expect(statusLine.textContent).toBe("producer.detail.header.status.orders_open");
  });

  it("no kosher data: only the badges in the tags row, and an empty row takes no room", () => {
    render(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    const row = screen.getByTestId("producer-header-tags");
    expect(within(row).getByTestId("badge-row")).toBe(row.lastElementChild);
    expect(row).toHaveClass("empty:hidden");
  });

  it("on a phone the logo stands on the photo's edge, so the name leaves it room only when there is one", () => {
    const { rerender } = render(<ProducerHeader producer={{ ...baseProducer, logo_url: "https://example.com/l.png" }} primaryCategory={category} hasImages />);
    expect(screen.getByTestId("producer-title")).toHaveClass("max-md:pt-8");
    rerender(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    expect(screen.getByTestId("producer-title")).not.toHaveClass("max-md:pt-8");
  });

  it("with kashrut badges: ONE outlined kosher chip in the tags row, above the status line (Sapir 28/12)", () => {
    render(
      <ProducerHeader
        producer={{ ...windowed, kashrut_badges: ["badatz", "mehadrin"] }}
        primaryCategory={category}
        hasImages
      />,
    );
    const row = screen.getByTestId("producer-header-tags");
    const kosher = within(row).getByTestId("kashrut");
    expect(row.children).toHaveLength(2);
    expect(kosher.className).toMatch(/\bborder-border\b/);
    expect(kosher.className).toMatch(/\brounded-full\b/);
    const statusLine = screen.getByTestId("producer-header-status-line");
    expect(statusLine.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(within(statusLine).queryByTestId("kashrut")).toBeNull();
  });

  it("the generic «כשר» fallback renders as the same chip in the tags row", () => {
    render(
      <ProducerHeader
        producer={{ ...baseProducer, kashrut_badges: [], kashrut_verified_at: "2026-01-01T00:00:00", kashrut_expires_at: null }}
        primaryCategory={category}
        hasImages
      />,
    );
    const row = screen.getByTestId("producer-header-tags");
    expect(within(row).getByText("producer.detail.header.attr.kosher")).toBeTruthy();
    expect(row.children).toHaveLength(2);
    expect(row.innerHTML).toMatch(/<p class="[^"]*\brounded-full\b/);
  });

  it("the gluten sentence stays plain text BELOW the status, never a tag", () => {
    render(
      <ProducerHeader producer={{ ...windowed, gluten_free_facility: "shared" }} primaryCategory={category} hasImages />,
    );
    const statusLine = screen.getByTestId("producer-header-status-line");
    const gluten = screen.getByTestId("gluten-facility-shared");
    expect(screen.getByTestId("producer-header-tags")).not.toContainElement(gluten);
    expect(statusLine.compareDocumentPosition(gluten) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// PR #3974: with products, the facility sentence moves to the products section.
describe("ProducerHeader gluten facility line — products present vs none", () => {
  it("no products: the header shows it", () => {
    render(<ProducerHeader producer={{ ...baseProducer, products: [], gluten_free_facility: "shared" }} primaryCategory={category} hasImages />);
    expect(screen.getByTestId("gluten-facility-shared")).toBeInTheDocument();
  });
  it("one product or more: the header does not", () => {
    render(
      <ProducerHeader
        producer={{ ...baseProducer, products: [{ id: 1, name: "לחם" }], gluten_free_facility: "shared" }}
        primaryCategory={category}
        hasImages
      />,
    );
    expect(screen.queryByTestId("gluten-facility-shared")).toBeNull();
  });
});

// MEH-2518: the generic «כשר» fallback (no badge codes) shares the strip's
// expiry gate. It used to read kashrut_verified_at only, so a lapsed
// certificate still said «כשר». Cells: (current) · (lapsed) · (legacy NULL expiry).
describe("ProducerHeader kosher fallback line — expiry gate (MEH-2518)", () => {
  const verified = { ...baseProducer, kashrut_badges: [], kashrut_verified_at: "2026-01-01T00:00:00" };
  const KOSHER = "producer.detail.header.attr.kosher";

  it("current certificate: the line renders", () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString();
    render(<ProducerHeader producer={{ ...verified, kashrut_expires_at: future }} primaryCategory={category} hasImages />);
    expect(screen.getByText(KOSHER)).toBeInTheDocument();
  });

  it("lapsed certificate: the line is absent", () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    render(<ProducerHeader producer={{ ...verified, kashrut_expires_at: past }} primaryCategory={category} hasImages />);
    expect(screen.queryByText(KOSHER)).toBeNull();
  });

  it("naive-UTC wire format (no Z) is read as UTC, not local time", () => {
    // The backend sends kashrut_expires_at without a zone. 2h ago in UTC,
    // spelled the way the API spells it: lapsed in every viewer timezone.
    const past = new Date(Date.now() - 2 * 3600000).toISOString().replace("Z", "");
    render(<ProducerHeader producer={{ ...verified, kashrut_expires_at: past }} primaryCategory={category} hasImages />);
    expect(screen.queryByText(KOSHER)).toBeNull();
  });

  it("legacy NULL expiry (MEH-1260): the line renders", () => {
    render(<ProducerHeader producer={{ ...verified, kashrut_expires_at: null }} primaryCategory={category} hasImages />);
    expect(screen.getByText(KOSHER)).toBeInTheDocument();
  });
});

// MEH-4821 (Sapir 1/1/2027): the status is a fact line like the others, with a
// clock and its tone as the text colour; the tinted tag (MEH-2596) is gone.
describe("ProducerHeader status line, its tone", () => {
  freezeInsideWindow();

  it("open until a time: primary text, no tinted tag", () => {
    render(<ProducerHeader producer={windowed} primaryCategory={category} hasImages />);
    const line = screen.getByTestId("producer-header-status-line");
    expect(line.outerHTML).not.toContain("color-mix");
    expect(line.className).toMatch(/\btext-primary\b/);
  });

  it("MEH-2759: full_this_week no longer greys the line — it reads as open", () => {
    render(
      <ProducerHeader
        producer={{ ...windowed, availability_state: "full_this_week" }}
        primaryCategory={category}
        hasImages
      />,
    );
    expect(screen.queryByTestId("status-closed")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-open")).toBeInTheDocument();
  });

  it("vacation: the line keeps gold-deep, no tinted tag", () => {
    render(<ProducerHeader producer={baseProducer} isVacation primaryCategory={category} hasImages />);
    const line = screen.getByTestId("producer-header-status-line");
    expect(within(line).getByTestId("status-vacation")).toBeInTheDocument();
    expect(line.outerHTML).not.toContain("color-mix");
    expect(line.className).toMatch(/\btext-gold-deep\b/);
  });
});

// MEH-3033 (Sapir chose א, 13/11): the distance is its own fact after the
// city — «עיר · כ-3 ק״מ» — the same label as the cards (producers.distance_approx, no
// «ממך», MEH-1307), measured to the NEAREST location row (producerPoints),
// and only when the visitor's location is already cached. Never asks.
describe("ProducerHeader distance fact (MEH-3033)", () => {
  const LOC_KEY = "user_location";
  // Haifa → the business's two rows: ~850 m (not primary) and ~20 km (primary).
  const near = { id: 1, kind: "branch", is_primary: false, lat: 32.8100, lng: 34.9950 };
  const far = { id: 2, kind: "branch", is_primary: true, lat: 32.6500, lng: 35.1000 };
  const withLocs = { ...baseProducer, locations: [far, near] };
  afterEach(() => localStorage.removeItem(LOC_KEY));

  it("no cached location: no distance, nothing asks for one", () => {
    const getCurrentPosition = vi.fn();
    const watchPosition = vi.fn();
    const prev = navigator.geolocation;
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition, watchPosition }, configurable: true });
    try {
      render(<ProducerHeader producer={withLocs} primaryCategory={category} hasImages />);
      expect(screen.queryByTestId("producer-header-distance")).toBeNull();
      expect(getCurrentPosition).not.toHaveBeenCalled();
      expect(watchPosition).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, "geolocation", { value: prev, configurable: true });
    }
  });

  it("delivery-only (has_physical_location false) with a pickup row: no distance", () => {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: 32.8040, lng: 34.9890 }));
    const pickup = { id: 3, kind: "pickup", is_primary: false, lat: 32.8100, lng: 34.9950 };
    render(<ProducerHeader producer={{ ...baseProducer, has_physical_location: false, locations: [pickup] }} primaryCategory={category} hasImages />);
    expect(screen.queryByTestId("producer-header-distance")).toBeNull();
  });

  it("server render with a cached location: no distance in the HTML (it appears after mount)", async () => {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: 32.8040, lng: 34.9890 }));
    const { renderToString } = await import("react-dom/server");
    const html = renderToString(<ProducerHeader producer={withLocs} primaryCategory={category} hasImages />);
    expect(html).not.toContain("producer-header-distance");
    expect(html).toContain("יקנעם עילית");
  });

  it("cached location: the distance follows the city, to the NEAREST row, with no «ממך»", () => {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: 32.8040, lng: 34.9890 }));
    render(<ProducerHeader producer={withLocs} primaryCategory={category} hasImages />);
    const meta = screen.getByTestId("producer-header-meta");
    const d = within(meta).getByTestId("producer-header-distance");
    // 850 m to the near (non-primary) row — not the ~20 km primary row.
    expect(d.textContent).toBe('כ-1 ק״מ'); // MEH-3219: ~850 m → minimum 1
    expect(d.textContent).not.toContain("ממך");
    expect(meta.textContent.indexOf("יקנעם עילית")).toBeLessThan(meta.textContent.indexOf(d.textContent));
  });

  it("cached location but no usable location row (delivery-only): no distance", () => {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: 32.8040, lng: 34.9890 }));
    render(<ProducerHeader producer={{ ...baseProducer, locations: [] }} primaryCategory={category} hasImages />);
    expect(screen.queryByTestId("producer-header-distance")).toBeNull();
  });

  it("the distance is its own fact, not inside the city span (MEH-1694 links the city)", () => {
    localStorage.setItem(LOC_KEY, JSON.stringify({ lat: 32.8040, lng: 34.9890 }));
    render(<ProducerHeader producer={withLocs} primaryCategory={category} hasImages />);
    const d = screen.getByTestId("producer-header-distance");
    expect(d.textContent).not.toContain("יקנעם");
    expect(d.getAttribute("dir")).toBe("rtl");
  });
});

// MEH-4052 (Sapir 30/11): the always-open default «מקבל הזמנות» is gone — the
// line renders only for vacation, closed, or open-until-a-time. Cells:
// (no window, no vacation) · (no window, vacation) · (window, after mount) ·
// (window, server render: the line is in the HTML) · (no window, server render).
describe("ProducerHeader status line only when meaningful (MEH-4052)", () => {
  freezeInsideWindow();

  it("no order window, not on vacation: no status line at all", () => {
    const { container } = render(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    expect(screen.queryByTestId("producer-header-status-line")).toBeNull();
    expect(container.textContent).not.toContain("producer.detail.header.status.");
  });

  it("no order window, on vacation: the vacation line still renders", () => {
    render(<ProducerHeader producer={baseProducer} isVacation primaryCategory={category} hasImages />);
    const line = screen.getByTestId("producer-header-status-line");
    expect(within(line).getByTestId("status-vacation")).toBeInTheDocument();
  });

  it("order window: after mount the line renders", () => {
    render(<ProducerHeader producer={windowed} primaryCategory={category} hasImages />);
    expect(screen.getByTestId("producer-header-status-line")).toBeInTheDocument();
  });

  // MEH-4452 follow-up: the status is decided from the render moment
  // (useNow), so the server HTML already carries the line — nothing arrives
  // after the paint, and no reserved slot is needed.
  it("order window, server render: the status line is already in the HTML", () => {
    const html = renderToString(<ProducerHeader producer={windowed} primaryCategory={category} hasImages />);
    expect(html).toContain('data-testid="producer-header-status-line"');
    expect(html).toContain("producer.detail.header.status.");
    expect(html).not.toContain("producer-header-status-reserve");
  });

  it("no order window, server render: nothing reserved", () => {
    const html = renderToString(<ProducerHeader producer={baseProducer} primaryCategory={category} hasImages />);
    expect(html).not.toContain("producer-header-status-line");
  });
});
