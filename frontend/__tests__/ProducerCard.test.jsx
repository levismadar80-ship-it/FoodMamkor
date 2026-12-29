import { heBadgeCopy } from "./helpers/he-badge-copy";
import heMessages from "../messages/he.json";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";
import { slimCardList } from "@/lib/delivery-fee";
// MEH-1847: the overflow explanation lines are asserted against the config
// itself, never against copied literals — a paraphrase in the component would
// satisfy a hardcoded string but not an equality with the source.
import { BADGE_CONFIG } from "@/lib/badges";

// MEH-473: ProducerCard now reads useTranslations() from next-intl
// (Wave 3 i18n cutover). Mocked here following the Header.test.jsx
// pattern established in MEH-471 — map only the keys ProducerCard
// renders, plus ICU interpolation/plural for review/favorites counts.
vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  // `has`: categoryLabel asks for a translated category name; the test keeps the given one.
  useTranslations: () => Object.assign((key, values = {}) => {
    const flat = {
      "producer.card.favorites.saved_login_prompt": "שמרתי — התחברי לראות את כל המועדפים שלך",
      "producers.distance_approx": `כ-${values.n} ק״מ`,
      "producer.card.favorites.login_cta": "התחברי",
      "error.generic": "משהו השתבש, נסו שוב",
      generic: "משהו השתבש, נסו שוב", // the same key, read through useTranslations("error")
      "producer.card.favorites.remove": "הסר ממועדפים",
      "producer.card.favorites.add": "הוסף למועדפים",
      "producer.card.favorites.aria": "שמירה",
      "producer.card.badges.delivery_only": "משלוחים בלבד",
      // MEH-4222: the shared «איך מקבלים» line (map.producer_card.fulfillment,
      // read through its own namespace — this mock ignores namespaces).
      "fulfillment.delivery": "משלוח",
      "fulfillment.delivery_only": "משלוח",
      "fulfillment.delivery_nationwide": "משלוח לכל הארץ",
      "fulfillment.pickup": "איסוף עצמי",
      "fulfillment.pickup_only": "איסוף עצמי",
      "fulfillment.on_site": "חנות",
      "fulfillment.arranged": "בתיאום מראש",
      "fulfillment.partner_stores": "נמכר בחנויות",
      "filter_axes.site_orders.label": "הזמנה במהמקור",
      "producers.card_order_channel.website": heMessages.producers.card_order_channel.website,
      // MEH-4698: the quantity price line.
      "producer.card.bulk_offer": `הנחת כמות על ${values.product}: מ-${values.units} ${values.unit} בהזמנה אחת, ${values.price} ליחידה`,
      // MEH-1547: +N overflow disclosure aria.
      "producer.card.badges.overflow_aria": `הצגת עוד ${values.count} תגיות`,
      // MEH-76 chunk 4 — S12 tier badge keys consumed by BadgeRow.
      verified_label: "מאומת",
      declared_label: "מוצהר",
      aria_verified: "בית עסק מאומת. {tooltip}",
      aria_verified_plain: "בית עסק מאומת",
      aria_declared: "בית עסק מוצהר",
    };
    if (flat[key]) return flat[key];
    // MEH-3080: the business page header's review count, reused on the card.
    if (key === "producer.detail.header.review_count") {
      return values.count === 1 ? "ביקורת אחת" : values.count === 2 ? "שתי ביקורות" : `${values.count} ביקורות`;
    }
    // MEH-1678: mirrors the real he.json shape ("משלוח: {amount}") so the
    // component's AMOUNT_SENTINEL split behaves identically under test —
    // interpolating the sentinel here, not returning a pre-split literal.
    if (key === "group_buys.delivery.fee") return `משלוח: ${values.amount}`;
    if (key === "group_buys.delivery.fee_free") return "משלוח חינם";
    if (key === "group_buys.delivery.fee_from") return `משלוח מ-${values.amount}`;
    // MEH-2676: card delivery row folds a free-delivery threshold in.
    if (key === "producer.offer.card_free_above") return `חינם מעל ${values.amount}`;
    if (key === "producer.offer.card_delivery_sr") return "משלוח";
    if (key === "producer.offer.unit_amount.kg") return `${values.count} ק״ג`;
    return key;
  }, { has: () => false }),
  // MEH-1301: ProducerCard reads useLocale() to pick the distance unit
  // ('ק״מ' on the Hebrew card). The experience-card test set the precedent
  // for this mock shape before MEH-2248 deleted it.
  useLocale: () => "he",
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  // MEH-1211: forward onError so the load-failure fallback can be exercised.
  // MEH-2233: forward loading / fetchPriority as data attributes, so the
  // above-the-fold eager path is observable without React's attribute rules.
  default: ({ src, alt, onError, loading, fetchPriority }) => (
    <img src={src} alt={alt} onError={onError} data-loading={loading} data-fetchpriority={fetchPriority} />
  ),
}));

vi.mock("@/lib/cloudinary", async (importOriginal) => ({
  ...(await importOriginal()), // keep real IMAGE_RATIOS
  optimizeCloudinary: (url) => url || null,
}));

// MEH-729: ProducerCard reads useRouter() (components/ProducerCard.jsx:175)
// since the v4 redesign (PR #890). jsdom has no Next app-router context, so
// mock next/navigation to satisfy the invariant.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

// ---- Heart / auth wiring: mock-all-the-things so each test can set state ----
const { authState, apiMock, toastSpy, favCache } = vi.hoisted(() => ({
  authState: { user: null },
  apiMock: {
    post: vi.fn(),
    delete: vi.fn(),
  },
  toastSpy: vi.fn(),
  favCache: { ids: new Set() },
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => authState,
}));

vi.mock("@/lib/api", () => ({
  default: apiMock,
}));

// MEH-685: methods-only object; spy prefixes the semantic type.
vi.mock("@/lib/toast", () => ({
  showToast: {
    success: (...args) => toastSpy("success", ...args),
    error: (...args) => toastSpy("error", ...args),
    info: (...args) => toastSpy("info", ...args),
  },
}));


vi.mock("@/components/LoginPromptModal", async () => {
  const { default: Pressable } = await import("@/components/ui/Pressable");
  return {
    default: ({ onClose }) => <div role="dialog" aria-label="התחברות"><Pressable onClick={onClose}>סגירה</Pressable></div>,
  };
});

vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(favCache.ids),
  isFavorited: (id) => favCache.ids.has(id),
  setFavoritedLocal: (id, value) => {
    if (value) favCache.ids.add(id);
    else favCache.ids.delete(id);
  },
  subscribeFavorites: () => () => {},
}));

// MEH-1334: BadgeRow (a real child) now imports the locale-aware Link for its
// hero popover — mock the wrapper so the import chain stays jsdom-safe.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

// Phosphor icons — render as identifiable spans
vi.mock("@phosphor-icons/react", async () => (await import("./helpers/phosphor-card-icons")).phosphorCardIcons);

const fullProducer = {
  id: "producer-1",
  name: "חוות השקמה",
  slug: "havat-hashikma",
  city: "רחובות",
  images: ["https://example.com/photo.jpg"],
  verification_tier: "verified",
  availability_state: "available_today",
  reviews_count: 12,
  avg_rating: 4.5,
  short_description: "גבינות עיזים וכבשים מחלב טרי",
  top_product_name: "גבינת עיזים מיושנת",
  organic_certified: true,
  grass_fed: true,
  kosher: "חלבי",
  price_range: "₪40-80",
  primary_contact_method: "whatsapp",
  categories: [{ id: 1, name: "חלב וגבינות", emoji: "🥛" }],
};

const minimalProducer = {
  id: "producer-2",
  name: "חנות פשוטה",
  city: "תל אביב",
  images: [],
  verification_tier: null,
  availability_state: "accepting_orders",
  reviews_count: 0,
  avg_rating: null,
  short_description: null,
  top_product_name: null,
  organic_certified: false,
  grass_fed: false,
  kosher: null,
  price_range: null,
  categories: [],
};

beforeEach(() => {
  authState.user = null;
  apiMock.post.mockReset().mockResolvedValue({ data: {} });
  apiMock.delete.mockReset().mockResolvedValue({ data: {} });
  toastSpy.mockClear();
  favCache.ids = new Set();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("ProducerCard — Phase B anatomy", () => {
  it("uses the same tall slot for a photo and a no-photo card on every width", () => {
    const { rerender } = render(<ProducerCard producer={fullProducer} />);
    expect(screen.getByTestId("producer-card-media")).toHaveClass("aspect-[25/27]", "sm:aspect-square");
    rerender(<ProducerCard producer={minimalProducer} />);
    expect(screen.getByTestId("producer-card-media")).toHaveClass("aspect-[25/27]", "sm:aspect-square");
    expect(screen.getByTestId("card-no-photo")).toBeVisible();
  });

  // 25/12 (was MEH-2440's name plate): no photo → the category's icon. The name
  // is said once, in the title, not a second time on the empty photo.
  it("no photo: the category's icon stands in, and the name is written once", () => {
    render(<ProducerCard producer={{ ...minimalProducer, categories: [{ name: "לחמים", slug: "bread" }] }} />);
    expect(screen.getByTestId("card-no-photo")).toContainElement(screen.getByTestId("card-category-glyph"));
    expect(screen.getAllByText("חנות פשוטה")).toHaveLength(1);
    expect(screen.queryByText("מהמקור")).not.toBeInTheDocument();
  });

  it("no photo and an unknown category: no stand-in icon", () => {
    render(<ProducerCard producer={{ ...minimalProducer, categories: [{ name: "חדש", slug: "no-such-category" }] }} />);
    expect(screen.getByTestId("card-no-photo")).toBeVisible();
    expect(screen.queryByTestId("card-category-glyph")).toBeNull();
  });

  // MEH-3894 (Sapir 26/11): no photo but a logo → the logo, no seed and no icon.
  it("no photo + a logo: the logo stands alone", () => {
    render(<ProducerCard producer={{ ...minimalProducer, categories: [{ name: "לחמים", slug: "bread" }], logo_url: "https://res.cloudinary.com/x/logo.png" }} />);
    expect(screen.getByTestId("card-logo").querySelector("img").getAttribute("src")).toContain("logo.png");
    expect(screen.queryByTestId("card-category-glyph")).toBeNull();
    expect(document.querySelector("[data-seed-color]")).toBeNull();
  });

  it("a logo that fails to load gives the seed back, not a broken image", () => {
    const made = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(v) {
          made.push(this);
        }
      },
    );
    try {
      render(<ProducerCard producer={{ ...minimalProducer, logo_url: "https://res.cloudinary.com/x/dead-logo.png" }} />);
      expect(screen.getByTestId("card-logo")).toBeInTheDocument();
      act(() => made.forEach((i) => i.onerror?.()));
      expect(screen.queryByTestId("card-logo")).toBeNull();
      expect(document.querySelector("[data-seed-color]")).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a photo wins over the logo", () => {
    render(<ProducerCard producer={{ ...fullProducer, logo_url: "https://res.cloudinary.com/x/logo.png" }} />);
    expect(screen.queryByTestId("card-logo")).toBeNull();
  });

  // MEH-2833 (seed layer, board 7): the plate gains one seed in the business's
  // own colour, 70 wide, rotated −36°.
  // MEH-2844: the seed sits in the START-top corner, opposite the heart.
  it("the no-photo tile carries one seed in the business's fixed colour", async () => {
    const { seedColorFor } = await import("@/lib/brand-seeds");
    render(<ProducerCard producer={minimalProducer} />);
    const plate = screen.getByTestId("card-no-photo");
    const seed = plate.querySelector(":scope > svg[data-seed-color]");
    expect(seed.getAttribute("data-seed-color")).toBe(seedColorFor(minimalProducer.id).fill);
    expect(seed.getAttribute("width")).toBe("70");
    expect(seed.querySelector("g").getAttribute("transform")).toMatch(/^rotate\(-36 /);
  });

  // MEH-2844 (Sapir 08/11): the heart stays at top-end; the seed moves to the
  // opposite top corner, same size, so it is never under the heart.
  // MEH-2844 (Sapir 08/11): the controls win. A caller that puts its own
  // control in the top-start corner (/favorites' «עדכונים» bell) leaves no
  // free corner, so the no-photo tile shows no seed.
  it("no seed when the caller holds the start corner too (startCornerControl)", () => {
    render(<ProducerCard producer={minimalProducer} startCornerControl />);
    const plate = screen.getByTestId("card-no-photo");
    expect(plate.querySelector("svg[data-seed-color]")).toBeNull();
    // the heart is still there, at top-end
    expect(screen.getAllByRole("button").some((b) => /end-2/.test(b.className))).toBe(true);
  });

  it("default (no start-corner control): the seed is drawn", () => {
    render(<ProducerCard producer={minimalProducer} />);
    const plate = screen.getByTestId("card-no-photo");
    expect(plate.querySelector(":scope > svg[data-seed-color]")).not.toBeNull();
  });

  it("the seed sits in the top-START corner, opposite the heart (same size)", () => {
    render(<ProducerCard producer={minimalProducer} />);
    const plate = screen.getByTestId("card-no-photo");
    const seed = plate.querySelector(":scope > svg[data-seed-color]");
    const seedCls = seed.getAttribute("class").split(/\s+/);
    expect(seedCls).toEqual(expect.arrayContaining(["-start-[30px]", "-top-[60px]", "sm:-top-[46px]"]));
    expect(seedCls.filter((c) => /(^|:)-?end-/.test(c))).toEqual([]);
    // mirrored in RTL so the round end stays in the corner
    expect(seedCls).toContain("rtl:-scale-x-100");
    expect(seed.getAttribute("width")).toBe("70");
    // the heart is where it was: the opposite (end) corner
    const heart = screen.getAllByRole("button").find((b) => /top-2/.test(b.className) && /end-2/.test(b.className));
    expect(heart).toBeTruthy();
    expect(heart.className.split(/\s+/).filter((c) => /(^|:)start-/.test(c))).toEqual([]);
  });

  // MEH-1211: a present-but-dead image URL must fall back to the canonical
  // no-photo placeholder instead of the browser broken-glyph + alt overflow.
  it("renders fallback when the image errors (present-but-dead URL)", () => {
    render(<ProducerCard producer={fullProducer} />);
    // Image is present at first paint — no stand-in yet.
    expect(screen.queryByTestId("card-no-photo")).not.toBeInTheDocument();
    const img = screen.getByAltText("חוות השקמה");
    fireEvent.error(img);
    // After the load failure the no-photo tile shows.
    expect(screen.getByTestId("card-no-photo")).toBeVisible();
    expect(screen.queryByAltText("חוות השקמה")).not.toBeInTheDocument();
  });

  it("never renders the premium image overlay", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByText("פרמיום")).not.toBeInTheDocument();
  });

  it("never renders the 'זמין היום' pill overlay (folded into dot)", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByText("זמין היום")).not.toBeInTheDocument();
  });

  it("never renders the legacy contact-icon row", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByLabelText("שלח הודעה בוואטסאפ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("התקשר לבית העסק")).not.toBeInTheDocument();
  });

  it("never renders the inline text CTA", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByText("מידע נוסף")).not.toBeInTheDocument();
    expect(screen.queryByText(/גלי עוד/)).not.toBeInTheDocument();
  });

  // MEH-1142: the decorative primary-contact-method hint was removed from the
  // card footer (it read as a broken button; live contact CTAs live on
  // /producer). The footer now renders price only.
  it("never renders the decorative primary-method hint", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByTestId("primary-method-hint")).not.toBeInTheDocument();
  });

  it("keeps the hint absent regardless of primary_contact_method", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, primary_contact_method: "phone" }} />,
    );
    expect(screen.queryByTestId("primary-method-hint")).not.toBeInTheDocument();
  });

  // MEH-1210: price removed from discovery cards ("מגזין, לא marketplace").
  // Prices stay at product level inside /producer — never on the card.
  it("does NOT render the price label on the card", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByText("₪40-80")).not.toBeInTheDocument();
    expect(screen.queryByText(/₪/)).not.toBeInTheDocument();
  });

  // Sapir 26/12: the quantity price for a business buyer stays on the group-buy row only.
  it("a bulk offer adds no price to the card", () => {
    const bulk_offer = { group_buy_id: "g", product_name: "קמח", unit: "שק", min_units: 10, price_per_unit: "80.00" };
    render(<ProducerCard producer={{ ...fullProducer, bulk_offer }} />);
    expect(screen.getByTestId("producer-card").textContent).not.toMatch(/₪|80/);
  });

  it("renders no price even when price_range is set", () => {
    render(<ProducerCard producer={{ ...fullProducer, price_range: "₪40-80" }} />);
    expect(screen.queryByText(/₪/)).not.toBeInTheDocument();
  });

  it("shows the rating after the town, on its line, when reviews_count >= 3", () => {
    render(<ProducerCard producer={fullProducer} />);
    const rating = screen.getByTestId("card-rating");
    // Before the town it would push the town down on rated cards only.
    expect(screen.getByTestId("card-context").lastElementChild).toBe(rating);
    expect(screen.getByTestId("card-place").compareDocumentPosition(rating) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A sign before the town on a phone only: wider, the category opens the line.
    expect(within(screen.getByTestId("card-place").parentElement).getByTestId("icon-pin")).toHaveClass("sm:hidden");
    expect(rating).toHaveAttribute("dir", "ltr");
    // MEH-990: leading ★ glyph is now a Phosphor Star icon (no text node).
    expect(rating.querySelector('[data-testid="icon-star"]')).toBeInTheDocument();
    // MEH-1243 (🔒 §7): unified Google format ★ X.X (N).
    expect(rating.textContent.replace(/\s+/g, " ").trim()).toBe("4.5 (12)");
  });

  it("hides rating entirely when reviews_count < 3", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, reviews_count: 2, avg_rating: 5 }} />,
    );
    expect(screen.queryByTestId("card-rating")).not.toBeInTheDocument();
  });

  // Sapir 26/12: a count with no average helps no one choose; the business page has it.
  it.each([1, 2])("%i review(s): no count, stars or average", (n) => {
    render(<ProducerCard producer={{ ...fullProducer, reviews_count: n, avg_rating: 5 }} />);
    expect(screen.getByTestId("card-context").textContent).not.toMatch(/ביקור|5\.0/);
    expect(screen.queryByTestId("card-rating")).not.toBeInTheDocument();
  });

  it("0 reviews: no count or reserved row; 3+: stars, no count line", () => {
    const { unmount } = render(
      <ProducerCard producer={{ ...fullProducer, reviews_count: 0, avg_rating: 0 }} />,
    );
    expect(screen.queryByTestId("card-review-count")).not.toBeInTheDocument();
    expect(screen.queryByTestId("card-rating-slot")).not.toBeInTheDocument();
    unmount();
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.getByTestId("card-rating")).toBeInTheDocument();
    expect(screen.queryByTestId("card-review-count")).not.toBeInTheDocument();
    expect(screen.queryByTestId("card-rating-slot")).not.toBeInTheDocument();
  });

  // MEH-1864: the zero-review case stated explicitly. The `< 3` case above
  // covers it arithmetically, but "a card with no reviews renders no rating
  // block at all — no stars, no 0, no filler" is the acceptance criterion, so
  // it gets its own named assertion rather than being inferred.
  it("renders no rating block at all when reviews_count is 0", () => {
    const { container } = render(
      <ProducerCard producer={{ ...fullProducer, reviews_count: 0, avg_rating: 0 }} />,
    );
    expect(screen.queryByTestId("card-rating")).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-testid="icon-star"]')).toHaveLength(0);
    expect(container.textContent).not.toMatch(/0\.0/);
  });

  it("hides rating when avg_rating is null even if reviews_count is high", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, reviews_count: 10, avg_rating: null }} />,
    );
    expect(screen.queryByTestId("card-rating")).not.toBeInTheDocument();
  });

  // MEH-2751: the card draws no availability dot in any state — it carried
  // no word and visitors could not tell what it meant (Sapir, 6/11).
  it.each(["available_today", "full_this_week", "on_vacation", "accepting_orders"])(
    "renders no availability dot when availability_state=%s",
    (state) => {
      render(<ProducerCard producer={{ ...fullProducer, availability_state: state }} />);
      expect(screen.queryByTestId("availability-dot")).not.toBeInTheDocument();
      // Also without a testid: the two lines that used to carry the dot hold
      // no round marker at all.
      for (const id of ["location-line", "card-place"]) {
        expect(screen.getByTestId(id).querySelector(".rounded-full")).toBeNull();
      }
    },
  );

  it("always shows the city", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.getByText(/רחובות/)).toBeInTheDocument();
  });

  it("puts the name first, then the city and category, in the shared card", () => {
    render(<ProducerCard producer={fullProducer} />);
    const place = screen.getByTestId("card-place");
    expect(place.textContent).toBe("רחובות");
    const heading = screen.getByRole("heading", { level: 3, name: "חוות השקמה" });
    expect(heading.compareDocumentPosition(place) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const line = screen.getByTestId("location-line");
    expect(line.textContent).toContain("חלב וגבינות");
    expect(line.textContent).not.toContain("רחובות");
    // One row holds both; from sm the category gives way first.
    const row = screen.getByTestId("card-context");
    expect(row).toContainElement(line);
    expect(row).toContainElement(place);
    expect(place.parentElement).toHaveClass("sm:shrink-0");
    expect(line).toHaveClass("max-sm:hidden");
  });

  it("keeps the distance in the line under the name when there is no city", () => {
    window.localStorage.setItem(
      "user_location",
      JSON.stringify({ lat: 32.0853, lng: 34.7818 }),
    );
    render(
      <ProducerCard
        producer={{
          ...fullProducer,
          city: null,
          lat: 31.7683,
          lng: 35.2137,
          locations: [{ id: "loc-0", kind: "branch", is_primary: true, lat: 31.7683, lng: 35.2137 }],
        }}
      />,
    );
    expect(screen.getByTestId("card-context")).toContainElement(screen.getByTestId("distance-pill"));
  });

  it("renders no place line when the business has no city", () => {
    render(<ProducerCard producer={{ ...fullProducer, city: null }} />);
    expect(screen.queryByTestId("card-place")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-line").textContent).toContain("חלב וגבינות");
  });

  // MEH-2440 (claude[bot] review on #3694): city, no category, no distance —
  // the line under the name would be empty, so it is skipped, and the
  // place line holds just the city.
  it("skips the empty line under the name", () => {
    render(<ProducerCard producer={{ ...fullProducer, categories: [] }} />);
    expect(screen.queryByTestId("location-line")).not.toBeInTheDocument();
    expect(screen.getByTestId("card-place").textContent).toBe("רחובות");
  });

  it("no city, no category, no distance: no empty lines", () => {
    render(<ProducerCard producer={{ ...fullProducer, city: null, categories: [] }} />);
    expect(screen.queryByTestId("card-place")).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-line")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "חוות השקמה" })).toBeInTheDocument();
  });

  it("does NOT render distance when user has no geolocation", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, lat: 32.0853, lng: 34.7818 }} />,
    );
    expect(screen.queryByTestId("distance-pill")).not.toBeInTheDocument();
  });

  it("renders distance inline in the location line when coords exist on both sides", () => {
    window.localStorage.setItem(
      "user_location",
      JSON.stringify({ lat: 32.0853, lng: 34.7818 }),
    );
    render(
      <ProducerCard
        producer={{
          ...fullProducer,
          lat: 31.7683,
          lng: 35.2137,
          // MEH-1938 chunk 5a: the row is the source; the columns are inert.
          locations: [{ id: "loc-0", kind: "branch", is_primary: true, lat: 31.7683, lng: 35.2137 }],
        }}
      />,
    );
    const distance = screen.getByTestId("distance-pill");
    // After the town, on its line, and outside it: a long town is cut with «…»
    // and a distance is never cut (Sapir 28/12).
    expect(screen.getByTestId("card-context")).toContainElement(distance);
    expect(screen.getByTestId("card-place")).not.toContainElement(distance);
    expect(screen.getByTestId("card-place").compareDocumentPosition(distance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // MEH-1301: Hebrew locale unit; >=10 km integer. MEH-1307: no "ממך" tail.
    expect(distance.textContent).toMatch(/ק״מ$/);
    expect(distance.textContent).not.toContain("ממך");
    expect(distance.textContent).not.toContain("km");
    // dir="ltr" removed - Latin digits self-isolate inside the RTL span.
    expect(distance).not.toHaveAttribute("dir");
  });

  // MEH-1938 chunk 3 — the discriminating case: distance now reads through
  // producerPoints(), so a producer whose only coordinates live in a
  // producer_locations row (no Producer.lat/lng) still shows a distance.
  // This would render nothing against the pre-chunk-3 direct p.lat/p.lng read.
  it("renders distance from a locations[] row when Producer.lat/lng are both null", () => {
    window.localStorage.setItem(
      "user_location",
      JSON.stringify({ lat: 32.0853, lng: 34.7818 }),
    );
    render(
      <ProducerCard
        producer={{
          ...fullProducer,
          lat: null,
          lng: null,
          locations: [{ id: "loc-1", kind: "branch", is_primary: true, lat: 31.7683, lng: 35.2137 }],
        }}
      />,
    );
    const distance = screen.getByTestId("distance-pill");
    expect(distance.textContent).toMatch(/ק״מ$/);
  });

  it("prefers short_description over top_product_name", () => {
    render(<ProducerCard producer={fullProducer} />);
    const desc = screen.getByTestId("card-description");
    expect(desc.textContent).toMatch(/גבינות עיזים/);
  });

  it("says what the business makes under the name, then the place, at every width", () => {
    render(<ProducerCard producer={fullProducer} />);
    const desc = screen.getByTestId("card-description");
    const place = screen.getByTestId("card-place");
    expect(desc).toHaveTextContent(fullProducer.short_description);
    expect(desc.className).not.toMatch(/(^|\s)(max-sm:)?hidden(\s|$)/);
    expect(desc.compareDocumentPosition(place) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The category joins the place line only where there is room for it.
    expect(screen.getByTestId("location-line")).toHaveClass("max-sm:hidden");
  });

  it.each(["חוות השקמה", "חלב וגבינות", "חלב וגבינות · רחובות!"])(
    "shows the category instead of a description that only repeats the card: %s",
    (short_description) => {
      render(<ProducerCard producer={{ ...fullProducer, short_description }} />);
      expect(screen.queryByTestId("card-description")).not.toBeInTheDocument();
      expect(screen.getByTestId("location-line")).toHaveTextContent("חלב וגבינות");
      expect(screen.getByTestId("location-line")).not.toHaveClass("max-sm:hidden");
      expect(screen.getByTestId("card-place")).toHaveTextContent(fullProducer.city);
    },
  );

  it.each([null, "   "])("with no description (%j) and no leading product, the category takes its place", (short_description) => {
    render(<ProducerCard producer={{ ...fullProducer, short_description, top_product_name: null }} />);
    expect(screen.queryByTestId("card-description")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-line")).toHaveTextContent("חלב וגבינות");
    expect(screen.getByTestId("card-place")).toHaveTextContent(fullProducer.city);
  });

  it("with neither a description nor a category, the place alone", () => {
    render(<ProducerCard producer={{ ...fullProducer, short_description: null, top_product_name: null, categories: [], category: null }} />);
    expect(screen.queryByTestId("card-description")).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-line")).not.toBeInTheDocument();
    expect(screen.getByTestId("card-place")).toHaveTextContent(fullProducer.city);
  });

  // Sapir 28/12: every card has the same lines, so with no town the category
  // stands in its place, on a phone too, and only there.
  it("with no city and no distance, the category stands on the town's line; a rating still shows", () => {
    const { rerender } = render(<ProducerCard producer={{ ...fullProducer, city: null, reviews_count: 0 }} />);
    expect(screen.getByTestId("location-line")).not.toHaveClass("max-sm:hidden");
    expect(screen.getByTestId("card-context")).toContainElement(screen.getByTestId("location-line"));
    expect(screen.queryByTestId("card-category-short")).not.toBeInTheDocument();
    rerender(<ProducerCard producer={{ ...fullProducer, city: null }} />);
    expect(screen.getByTestId("card-rating")).toBeInTheDocument();
  });

  // Sapir 28/12: after a name of two lines, the whole category and not three
  // words of a sentence. globals.css «Six text lines» shows one or the other.
  it("a card with a town carries the category for a phone, beside the sentence", () => {
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.getByTestId("card-category-short")).toHaveTextContent("חלב וגבינות");
    expect(screen.getByTestId("card-description")).toHaveAttribute("data-gives-way");
  });

  // Sapir 29/12: under «לחמים ואפייה מבתי עסק מקומיים» every card said it again.
  describe("statedCategory: the list's title names the category", () => {
    const own = { ...fullProducer, categories: [{ id: 7, name: "חלב וגבינות" }] };
    it.each([7, "7"])("a card of that category leaves it out (id %j), and keeps the town", (id) => {
      const { container } = render(<ProducerCard producer={own} statedCategory={id} />);
      expect(container).not.toHaveTextContent("חלב וגבינות");
      expect(screen.getByTestId("card-place")).toHaveTextContent(own.city);
      expect(screen.getByTestId("card-description")).toHaveAttribute("data-gives-way");
    });
    it("also when there is no description to show instead", () => {
      const { container } = render(<ProducerCard producer={{ ...own, short_description: null, top_product_name: null }} statedCategory={7} />);
      expect(container).not.toHaveTextContent("חלב וגבינות");
    });
    it("a card of another category still says its own", () => {
      render(<ProducerCard producer={own} statedCategory={8} />);
      expect(screen.getByTestId("location-line")).toHaveTextContent("חלב וגבינות");
    });
  });

  it("falls back to top_product_name when short_description is null", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, short_description: null }} />,
    );
    const desc = screen.getByTestId("card-description");
    expect(desc.textContent).toBe("גבינת עיזים מיושנת");
  });

  it("hides the description row when both fields are null", () => {
    render(<ProducerCard producer={minimalProducer} />);
    expect(screen.queryByTestId("card-description")).not.toBeInTheDocument();
  });

  it("soft-truncates descriptions past 80 chars with an ellipsis", () => {
    const long = "תיאור ארוך מאוד שממשיך וממשיך וממשיך ועוד ועוד ועוד ועוד ועוד ועוד ועוד ועוד ועוד ועוד";
    render(<ProducerCard producer={{ ...fullProducer, short_description: long }} />);
    const desc = screen.getByTestId("card-description");
    expect(desc.textContent).toMatch(/…$/);
    expect(desc.textContent.length).toBeLessThanOrEqual(81);
  });

  it("the description clamps to two lines — no display utility overrides the clamp (MEH-2487)", () => {
    render(<ProducerCard producer={fullProducer} />);
    const cls = screen.getByTestId("card-description").className.split(/\s+/);
    // line-clamp works only on display:-webkit-box. A `sm:block` (or any
    // display utility at sm+) replaces it and the text wraps without limit.
    expect(cls).toContain("line-clamp-2");
    expect(cls.filter((c) => /^sm:(block|flex|grid|inline)/.test(c))).toEqual([]);
  });

  it("renders the verified badge via BadgeRow when verification_tier='verified'", () => {
    render(<ProducerCard producer={fullProducer} />);
    const badge = screen.getByRole("button", { name: /מאומת/ });
    expect(badge).toHaveAttribute("data-badge", "verified");
  });

  it("truncates the badge row to max 2 by priority (verified > recommended wins)", () => {
    render(
      <ProducerCard
        producer={{
          ...fullProducer,
          verification_tier: "verified",
          is_recommended: true,
          days_since_created: 5,
          organic_certified: true,
        }}
      />,
    );
    expect(screen.getByRole("button", { name: /מאומת/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /בחירת העורכות/ })).toBeInTheDocument(); // MEH-1492
    expect(screen.queryByRole("button", { name: /^חדש/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /אורגני/ })).not.toBeInTheDocument();
  });

  it("promotes grass_fed into the unified pill row; organic never shows (MEH-1259)", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, organic_certified: true, grass_fed: true }}
      />,
    );
    expect(screen.getByRole("button", { name: /גראס פד/ })).toBeInTheDocument();
    // MEH-1259: organic_certified is set but the public organic badge is gone.
    expect(screen.queryByRole("button", { name: /אורגני/ })).not.toBeInTheDocument();
  });

  it("uses slug for href when available", () => {
    render(<ProducerCard producer={fullProducer} />);
    const links = screen.getAllByRole("link");
    const mainLink = links.find((l) => l.getAttribute("href")?.includes("havat-hashikma"));
    expect(mainLink).toBeTruthy();
  });

  it("falls back to /producer/:id when no slug", () => {
    render(<ProducerCard producer={{ ...minimalProducer, slug: undefined }} />);
    const links = screen.getAllByRole("link");
    const mainLink = links.find((l) => l.getAttribute("href")?.includes("/producer/"));
    expect(mainLink).toBeTruthy();
  });

  // 25/12: a real screen reader read the business twice on every card, once for
  // the photo and once for the name, and Tab stopped twice.
  it.each([
    ["a photo", () => fullProducer],
    ["no photo", () => minimalProducer],
  ])("a card with %s is one link for a screen reader and the keyboard", (_label, producer) => {
    render(<ProducerCard producer={producer()} />);
    const heard = screen.getAllByRole("link");
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContainElement(screen.getByRole("heading", { level: 3 }));
    const photo = screen.getByTestId("producer-card-media").closest("a");
    expect(photo).toHaveAttribute("href", heard[0].getAttribute("href"));
    expect(photo).toHaveAttribute("tabindex", "-1");
  });

  it("appends ?from=referrer to both image and title links", () => {
    render(<ProducerCard producer={fullProducer} referrer="home" />);
    const tagged = screen
      .getAllByRole("link", { hidden: true })
      .filter((l) => l.getAttribute("href")?.includes("?from=home"));
    expect(tagged.length).toBeGreaterThanOrEqual(2);
  });

  it("calls onClick when the card body is tapped outside interactive children", () => {
    const onClick = vi.fn();
    render(<ProducerCard producer={fullProducer} onClick={onClick} active={false} />);
    // MEH-1028: tap the location line — a non-interactive body element that stays
    // visible on mobile (the description is now `hidden sm:block`, so it's not a
    // representative mobile tap target).
    const body = screen.getByTestId("location-line");
    body.click();
    expect(onClick).toHaveBeenCalledWith(fullProducer);
  });

  // MEH-1459: the delivery-only badge renders the Phosphor Truck glyph
  // (MEH-1418 set) instead of the 🚚 emoji; the label carries no emoji.
  // MEH-4222 (Sapir 03/12): «משלוחים בלבד» and the truck row became the
  // shared «איך מקבלים» line — the map card's facts, the fee on «משלוח».
  it("delivery-only: the «איך מקבלים» line says «משלוח», no emoji", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, has_physical_location: false, offers_delivery: true, delivers: true }}
      />,
    );
    const line = screen.getByTestId("card-fulfillment");
    expect(line).toHaveTextContent(/^משלוח$/);
    expect(line.textContent).not.toMatch(/🚚/);
    expect(screen.queryByText("משלוחים בלבד")).not.toBeInTheDocument();
  });

  it("delivery-only with a fee: the fee is on the delivery word", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, has_physical_location: false, offers_delivery: true, delivers: true, delivery_fee: 35 }}
      />,
    );
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent("משלוח: 35 ₪");
  });

  it("says the services on one line after one sign, and «הזמנה במהמקור» on its own green line", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, delivers: true, offers_pickup: true, sells_on_site: true, delivery_fee: 29, takes_site_orders: true }}
      />,
    );
    const line = screen.getByTestId("card-fulfillment");
    expect(screen.getByTestId("card-delivery-terms")).toHaveTextContent(/^משלוח: 29 ₪$/);
    expect(screen.getByTestId("card-delivery-short")).toHaveTextContent(/^משלוח$/);
    expect(line).toHaveTextContent("· איסוף עצמי · חנות");
    // Sapir 28/12: one line, so one sign; a second line made the card taller.
    expect(within(line).getByTestId("icon-truck")).toBeInTheDocument();
    expect(within(line).queryByTestId("icon-walk")).not.toBeInTheDocument();
    expect(line).toHaveClass("truncate");
    const orders = screen.getByTestId("card-site-orders");
    expect(orders).toHaveTextContent("הזמנה במהמקור");
    expect(orders.className).toMatch(/text-primary/);
    expect(orders.className).toMatch(/font-semibold/);
  });

  it("no site orders → no «הזמנה במהמקור» line; nothing declared → nothing said", () => {
    render(<ProducerCard producer={{ ...minimalProducer }} />);
    expect(screen.queryByTestId("card-site-orders")).toBeNull();
    // Nor an empty strip under a divider (Sapir 26/12: only what the business said).
    expect(screen.getByTestId("card-logistics")).toBeEmptyDOMElement();
    expect(screen.getByTestId("card-logistics")).toHaveClass("empty:border-transparent");
  });

  it("the business said «בתיאום מראש» → the card says it", () => {
    render(<ProducerCard producer={{ ...minimalProducer, by_arrangement: true }} />);
    expect(screen.getByTestId("card-fulfillment")).toHaveTextContent(/^בתיאום מראש$/);
  });

  it.each([
    ["הזמנה באתר בית העסק", { primary_contact_method: "external_order", website: "https://example.com", external_order_form: "https://example.com/order" }],
  ])("labels the card on every list: %s", (label, fields) => {
    // The same card on home and in every list: no referrer is needed (25/12).
    render(<ProducerCard producer={{ ...minimalProducer, ...fields }} />);
    expect(screen.getByTestId("card-external-orders")).toHaveTextContent(label);
    expect(screen.queryByTestId("card-fulfillment")).toBeNull();
  });

  it("a WhatsApp-first business gets no order line: the page says it (Sapir 26/12, less text)", () => {
    render(<ProducerCard producer={{
      ...minimalProducer, name: "TboniBos", primary_contact_method: "whatsapp", phone: "0501234567",
    }} referrer="home" />);
    expect(screen.queryByTestId("card-external-orders")).toBeNull();
    expect(screen.queryByTestId("card-site-orders")).toBeNull();
  });

  it.each([
    [{ primary_contact_method: "whatsapp" }, "home"],
    [{ primary_contact_method: "phone", phone: "0501234567" }, "home"],
    [{ primary_contact_method: "website", website: "https://example.com" }, "home"],
    [{ primary_contact_method: "external_order", website: "https://example.com", external_order_form: "https://forms.example.org/form" }, "home"],
    [{ primary_contact_method: "external_order", website: "https://mehamakor.co.il", external_order_form: "https://mehamakor.co.il/form" }, "home"],
    [{ primary_contact_method: "whatsapp", phone: "0501234567", takes_site_orders: true }, "home"],
  ])("omits unsupported or duplicate external labels (%j, %s)", (fields, referrer) => {
    render(<ProducerCard producer={{ ...minimalProducer, ...fields }} referrer={referrer} />);
    expect(screen.queryByTestId("card-external-orders")).not.toBeInTheDocument();
  });

  it("a nationwide shipper says so on the card", () => {
    render(<ProducerCard producer={{ ...minimalProducer, delivers: true, delivery_nationwide: true }} />);
    expect(screen.getByTestId("card-fulfillment")).toHaveTextContent(/^משלוח לכל הארץ$/);
  });

  it("does not render the delivery-only badge for a physical producer", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, has_physical_location: true, offers_delivery: true }}
      />,
    );
    expect(screen.queryByText("משלוחים בלבד")).not.toBeInTheDocument();
  });

  it("applies active ring classes when active=true", () => {
    const { container } = render(<ProducerCard producer={fullProducer} active={true} />);
    const article = container.querySelector("article");
    expect(article.className).toMatch(/ring-primary/);
  });

  // Sapir 15/12: a white box with no border line. The surface, not a rule
  // or a shadow (DESIGN.md: cards stay flat), draws the card on the cream page.
  it("draws the card as a flat white surface with no border line", () => {
    render(<ProducerCard producer={fullProducer} />);
    const classes = screen.getByRole("article").className.split(/\s+/);
    expect(classes).not.toContain("border");
    expect(classes).toContain("bg-surface-card");
    expect(classes.filter((name) => /^shadow(-|$)/.test(name))).toEqual([]);
  });
});

// MEH-1678: producer-level delivery_fee row. Three states — a positive fee,
// the fee=0 "free delivery" value, and the null/absent case — because 0 is a
// value here and not an absence (same distinction DeliveryBlock.jsx and
// MEH-1942 already pin for the per-area field); a truthiness check would
// silently render the free case as "nothing to show".
describe("ProducerCard — delivery fee row (MEH-1678)", () => {
  it("renders the fee amount when delivery_fee is a positive number", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 15 }} />);
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח: 15 ₪");
  });

  it("renders 'free delivery' — not '0₪' — when delivery_fee is exactly 0", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 0 }} />);
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח חינם");
    expect(row).not.toHaveTextContent("0₪");
  });

  // MEH-2602: per-area overrides reach the card, as they reach the page.
  it("states the cheapest area fee as a 'from' price when areas differ", () => {
    render(
      <ProducerCard
        producer={{
          ...fullProducer, delivers: true,
          delivery_fee: 25,
          delivery_areas: [
            { city: "חדרה", delivery_fee: 20 },
            { city: "זכרון יעקב", delivery_fee: null },
          ],
        }}
      />,
    );
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח מ-20 ₪");
    expect(row).not.toHaveTextContent("25");
  });

  // MEH-3968: one free area beside areas with no stated fee is not free
  // delivery for the business — the card must not say «משלוח חינם».
  it("renders no fee when only some areas state one (one free, the rest unstated)", () => {
    render(
      <ProducerCard
        producer={{
          ...fullProducer, delivers: true,
          delivery_fee: null,
          delivery_areas: [
            { city: "עתלית", delivery_fee: 0 },
            { city: "חיפה", delivery_fee: null },
          ],
        }}
      />,
    );
    expect(screen.queryByTestId("card-delivery-fee")).not.toBeInTheDocument();
  });

  // MEH-3968: a nationwide business's areas are zones on other terms; the
  // page's top line ignores them (MEH-3511), so the card does too.
  it("a nationwide business states its own fee, never a free zone's", () => {
    render(
      <ProducerCard
        producer={{
          ...fullProducer, delivers: true,
          delivery_nationwide: true,
          delivery_fee: 30,
          delivery_areas: [{ city: "אילת", delivery_fee: 0 }],
        }}
      />,
    );
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח לכל הארץ: 30 ₪");
    expect(row).not.toHaveTextContent("חינם");
  });

  it("renders no row at all when delivery_fee is null (not stated)", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: null }} />);
    expect(screen.queryByTestId("card-delivery-fee")).not.toBeInTheDocument();
  });

  it("renders no row at all when delivery_fee is undefined (field absent from the payload)", () => {
    const { delivery_fee: _omit, ...withoutFee } = { ...fullProducer, delivers: true, delivery_fee: 15 };
    render(<ProducerCard producer={withoutFee} />);
    expect(screen.queryByTestId("card-delivery-fee")).not.toBeInTheDocument();
  });
});

describe("ProducerCard — state that follows props and auth (MEH-4467)", () => {
  it("signing out never leaves the visually saved heart from the former account", async () => {
    authState.user = { id: "u1", producer_id: null };
    favCache.ids.add("producer-1");
    const view = render(<ProducerCard producer={fullProducer} />);
    await waitFor(() => expect(screen.getByTestId("card-heart")).toHaveAttribute("aria-pressed", "true"));
    authState.user = null;
    view.rerender(<ProducerCard producer={fullProducer} />);
    expect(screen.getByTestId("card-heart")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("card-heart-glyph").querySelector("[data-ink]")).toHaveAttribute("fill", "none");
  });

  // Sapir 26/12: «מה זה עוזר לי שכתוב נשמר 9 פעמים».
  it("never says how many people saved the business", () => {
    const { container } = render(<ProducerCard producer={{ ...fullProducer, favorites_count: 42 }} />);
    expect(container.textContent).not.toMatch(/42|נשמר/);
  });
});

describe("ProducerCard — heart (Phase C)", () => {
  it("renders an unfilled heart for guests", () => {
    render(<ProducerCard producer={fullProducer} />);
    const heart = screen.getByTestId("card-heart");
    expect(heart).toHaveAttribute("aria-pressed", "false");
    // MEH-2671: the inline-END corner (top-left in RTL), both densities.
    expect(heart.className).toMatch(/\bend-2\b/);
    expect(heart.className).toMatch(/\bsm:end-3\b/);
    expect(heart).toHaveClass("size-touch", "bg-transparent");
    expect(heart).not.toHaveClass("rounded-full");
    expect(heart.className).not.toMatch(/\bstart-[23]\b/);
    const glyph = screen.getByTestId("card-heart-glyph");
    expect(glyph.querySelector("[data-ink]")).toHaveAttribute("fill", "none");
    expect(glyph.querySelector("[data-ink]")).toHaveAttribute("stroke", "currentColor");
    expect(glyph.querySelectorAll("path")).toHaveLength(1);
  });

  it("does not draw white ink on a card with no photo and fills visibly when selected", () => {
    authState.user = { id: "u1", producer_id: null };
    render(<ProducerCard producer={{ ...fullProducer, images: [], cover_image_url: null }} />);
    const glyph = screen.getByTestId("card-heart-glyph");
    expect(glyph.querySelectorAll("path")).toHaveLength(1);
    expect(glyph.querySelector("[data-ink]")).toHaveAttribute("stroke", "currentColor");
    fireEvent.click(screen.getByTestId("card-heart"));
    expect(glyph.querySelector("[data-ink]")).toHaveAttribute("fill", "currentColor");
  });

  it("guest tap opens sign-in without filling when the browser keeps nothing; it closes again", async () => {
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<ProducerCard producer={fullProducer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    blocked.mockRestore();
    expect(heart).toHaveAttribute("aria-pressed", "false");
    expect(await screen.findByRole("dialog", { name: "התחברות" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "סגירה" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ignores a second toggle while the first request is pending", async () => {
    authState.user = { id: "u1", producer_id: null };
    let done;
    apiMock.post.mockImplementationOnce(() => new Promise((resolve) => { done = resolve; }));
    render(<ProducerCard producer={fullProducer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    fireEvent.click(heart);
    expect(heart).toHaveAttribute("aria-busy", "true");
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(apiMock.delete).not.toHaveBeenCalled();
    await act(async () => { done({ data: {} }); });
    expect(heart).not.toHaveAttribute("aria-busy");
  });

  it("guest tap does NOT hit the API", () => {
    render(<ProducerCard producer={fullProducer} />);
    fireEvent.click(screen.getByTestId("card-heart"));
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(apiMock.delete).not.toHaveBeenCalled();
  });

  it("authed tap: POSTs favorite and fills optimistically", async () => {
    authState.user = { id: "u1", producer_id: null };
    render(<ProducerCard producer={fullProducer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    expect(heart).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith("/users/me/favorites/producer-1"),
    );
  });

  it("authed second tap: DELETEs favorite (unfill)", async () => {
    authState.user = { id: "u1", producer_id: null };
    favCache.ids.add("producer-1");
    render(<ProducerCard producer={fullProducer} />);
    const heart = await screen.findByTestId("card-heart");
    // Wait for the ensureFavoritesLoaded effect to flush.
    await waitFor(() => expect(heart).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(heart);
    expect(heart).toHaveAttribute("aria-pressed", "false");
    await waitFor(() =>
      expect(apiMock.delete).toHaveBeenCalledWith("/users/me/favorites/producer-1"),
    );
  });

  it("authed tap reverts on API error", async () => {
    authState.user = { id: "u1", producer_id: null };
    apiMock.post.mockRejectedValueOnce(new Error("fail"));
    render(<ProducerCard producer={fullProducer} />);
    const heart = screen.getByTestId("card-heart");
    fireEvent.click(heart);
    expect(heart).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(heart).toHaveAttribute("aria-pressed", "false"));
    // The heart goes back first; what is said about it follows.
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith("error", expect.stringMatching(/השתבש/)));
  });

  it("hides the heart when the viewer is the producer's owner", () => {
    authState.user = { id: "u1", producer_id: "producer-1" };
    render(<ProducerCard producer={fullProducer} />);
    expect(screen.queryByTestId("card-heart")).not.toBeInTheDocument();
  });

  it("heart click does not bubble to card onClick", () => {
    const onClick = vi.fn();
    render(<ProducerCard producer={fullProducer} onClick={onClick} />);
    fireEvent.click(screen.getByTestId("card-heart"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

// MEH-991 (CARD-09): v4 LOCK — a third+ badge collapses to a "+N" overflow chip.
describe("ProducerCard — badge overflow chip (MEH-991)", () => {
  it("renders +N when the producer earns more than 2 badges", () => {
    // MEH-1259: organic no longer earns a badge — swapped for kosher
    // (kashrut_verified_at) so the fixture still earns 4 badges → "+2".
    render(
      <ProducerCard
        producer={{
          ...minimalProducer,
          kashrut_verified_at: "2026-01-01T00:00:00Z",
          grass_fed: true,
          has_gluten_free_products: true,
          // MEH-2046: the delivery badge reads `delivers` (the server-computed
          // predicate result), not the legacy `has_delivery` column.
          has_lactose_free_products: true, // MEH-4222: delivery left the card set
        }}
      />,
    );
    const chip = screen.getByTestId("badge-overflow");
    expect(chip).toHaveTextContent("+2");
    expect(chip).toHaveAttribute("dir", "ltr");
  });

  it("renders no overflow chip at 2 badges or fewer", () => {
    render(
      <ProducerCard
        producer={{ ...minimalProducer, organic_certified: true, grass_fed: true }}
      />,
    );
    expect(screen.queryByTestId("badge-overflow")).not.toBeInTheDocument();
  });

  // MEH-1547: the +N counter is a Popover trigger disclosing the HIDDEN
  // badges. Fixture earns 4 badges (priority: grass_fed > gluten_free >
  // kosher > delivery) → visible = grass_fed + gluten_free, hidden = kosher
  // + delivery. The pre-1547 markup (static <span>) fails all three cases.
  const overflowProducer = {
    ...minimalProducer,
    kashrut_verified_at: "2026-01-01T00:00:00Z",
    grass_fed: true,
    has_gluten_free_products: true,
    // MEH-2046: see the note on the fixture above — `delivers`, not the
    // legacy column, is what earns the delivery badge.
    has_lactose_free_products: true, // MEH-4222: delivery left the card set
  };

  it("+N is an interactive disclosure button (MEH-1547)", () => {
    render(<ProducerCard producer={overflowProducer} />);
    const chip = screen.getByTestId("badge-overflow");
    expect(chip.tagName).toBe("BUTTON");
    expect(chip).toHaveAttribute("aria-haspopup");
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(chip).toHaveAttribute("aria-label", "+2 · הצגת עוד 2 תגיות");
  });

  // MEH-4300: the +N's hit area is its own 24×24 box (WCAG 2.5.8 AA), with no
  // invisible reach. Its old 44px target (min-h/min-w 44 pulled back with a
  // -m-2.5 margin, MEH-1508) put a 10px ring on the photo link around the chip,
  // and a tap there opened the overflow popover instead of the business page
  // (prod sweep 04/12: «badge-overflow over a» on /he and /he/producers).
  it("+N's hit area is its own 24px box, with no reach past the chip, on one line", () => {
    render(<ProducerCard producer={overflowProducer} />);
    const chip = screen.getByTestId("badge-overflow");
    const chipClasses = chip.className.split(/\s+/);
    expect(chipClasses).toContain("min-h-[24px]");
    expect(chipClasses).toContain("min-w-[24px]");
    for (const c of chipClasses) {
      expect(c, "no 44px target on the +N (MEH-4300)").not.toMatch(/^min-[hw]-touch$/);
      expect(c, "no negative margin reaching past the chip (MEH-4300)").not.toMatch(/^-m[xytbse]?-/);
      expect(c, "no invisible ::before ring (MEH-4300)").not.toMatch(/^(tap-area|before:-?inset)/);
    }
    const strip = chip.closest('[data-testid="card-badge-strip"]');
    expect(strip, "the +N must sit in the badge strip").not.toBeNull();
    expect(strip.className.split(/\s+/), "the photo strip is one line").not.toContain("flex-wrap");
    const line = chip.closest("[data-badge-line]");
    expect(line.className.split(/\s+/)).toContain("flex-nowrap");
  });

  it("tapping +N opens a popover listing ONLY the hidden badge labels (MEH-1547)", () => {
    render(<ProducerCard producer={overflowProducer} />);
    expect(screen.queryByTestId("badge-overflow-popover")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("badge-overflow"));
    const panel = screen.getByTestId("badge-overflow-popover");
    // Hidden badges (positions 3+): kosher + delivery.
    expect(panel).toHaveTextContent("כשר");
    expect(panel).toHaveTextContent("ללא לקטוז");
    // The 2 visible badges must NOT be duplicated inside the disclosure.
    expect(panel).not.toHaveTextContent("גראס פד");
    expect(panel).not.toHaveTextContent("ללא גלוטן");
  });

  it("tapping +N does not navigate the card (MEH-1547)", () => {
    const onClick = vi.fn();
    render(<ProducerCard producer={overflowProducer} onClick={onClick} />);
    fireEvent.click(screen.getByTestId("badge-overflow"));
    expect(onClick).not.toHaveBeenCalled();
    // Card root click elsewhere still works (guard is scoped to the button).
    fireEvent.click(screen.getByTestId("producer-card"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  // MEH-1847: each overflow row carries a muted explanation line taken
  // VERBATIM from BADGE_CONFIG[key].tooltip. Against the pre-1847 markup all
  // three cases below fail — the panel rendered bare labels and no tooltip
  // text at all.
  describe("overflow rows carry an explanation line (MEH-1847)", () => {
    it("renders the BADGE_CONFIG tooltip under each hidden badge's label", () => {
      render(<ProducerCard producer={overflowProducer} />);
      fireEvent.click(screen.getByTestId("badge-overflow"));
      const panel = screen.getByTestId("badge-overflow-popover");
      // Hidden badges are kosher + delivery. Label AND description for both.
      expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.lactose_free).label);
      expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.lactose_free).tooltip);
      expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.kosher).tooltip);
      // Asserted against the config rather than a copied literal: a paraphrase
      // in the component would pass a hardcoded string but not this.
      expect(heBadgeCopy(BADGE_CONFIG.lactose_free).tooltip).toBe("לבית העסק יש מוצרים ללא לקטוז מסומנים בקטלוג.");
    });

    it("renders label only — no empty line — for a badge with no tooltip", () => {
      // No badge ships without a tooltip today, so the defensive branch is
      // unreachable from any fixture. Removing one for the duration of this
      // test is what makes it testable at all; restored in finally so the
      // shared config cannot leak into another case.
      const original = heMessages.badges.lactose_free.tooltip;
      try {
        delete heMessages.badges.lactose_free.tooltip;
        render(<ProducerCard producer={overflowProducer} />);
        fireEvent.click(screen.getByTestId("badge-overflow"));
        const panel = screen.getByTestId("badge-overflow-popover");
        expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.lactose_free).label);
        expect(panel).not.toHaveTextContent(original);
        // POSITIVE CONTROL, and it is the whole reason this case discriminates.
        // Without it the assertions above pass on a panel that renders NO
        // descriptions at all — i.e. on the pre-MEH-1847 markup — so the test
        // would have been green for the wrong reason. The sibling row still
        // having its own description is what proves the omission is the
        // conditional doing its job rather than the feature being absent.
        expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.kosher).tooltip);
        // The row itself is still there — a missing tooltip must not drop the
        // badge, only its description.
        const rows = panel.querySelectorAll('[role="listitem"]');
        expect(rows).toHaveLength(2);
      } finally {
        heMessages.badges.lactose_free.tooltip = original;
      }
    });

    it("keeps the resolver-passed kashrut label, not the generic fallback", () => {
      // One code → resolveBadgeLabel returns the certification's own label.
      // The flat next-intl mock echoes the key, so seeing the key here proves
      // the resolver ran; the raw config label would mean it did not.
      render(
        <ProducerCard
          producer={{ ...overflowProducer, kashrut_badges: ["chalak"] }}
        />,
      );
      fireEvent.click(screen.getByTestId("badge-overflow"));
      const panel = screen.getByTestId("badge-overflow-popover");
      expect(panel).toHaveTextContent("badges.chalak.label");
      expect(panel).not.toHaveTextContent(heBadgeCopy(BADGE_CONFIG.kosher).label);
      // ...and the description is still the kosher tooltip.
      expect(panel).toHaveTextContent(heBadgeCopy(BADGE_CONFIG.kosher).tooltip);
    });
  });
});

// MEH-2676: «משלוח חינם בהזמנה מעל …» truncated before the amount on a 375
// card. A thresholded free-delivery offer now joins the delivery row.
describe("ProducerCard — free-delivery threshold in the delivery row (MEH-2676)", () => {
  const freeOffer = {
    offer_type: "free_delivery_above",
    threshold_value: 150,
    threshold_unit: "ils",
    starts_at: null,
    expires_at: null,
  };

  // MEH-2744: with a threshold the row shows only «חינם מעל 150₪» next to the
  // truck; the fee is left to the business page, «משלוח» is screen-reader only.
  it("shows only «חינם מעל 150₪» when there is also a fee, and drops the chip", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: freeOffer }} />);
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח חינם מעל 150 ₪");
    expect(row).not.toHaveTextContent("20₪");
    expect(row).not.toHaveTextContent("·");
    expect(screen.queryByTestId("offer-chip")).not.toBeInTheDocument();
  });

  it("shows «חינם מעל 150₪» when no fee is stated", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: null, active_offer: freeOffer }} />);
    expect(screen.getByTestId("card-free-above")).toHaveTextContent(/^חינם מעל 150 ₪$/);
    expect(screen.queryByTestId("offer-chip")).not.toBeInTheDocument();
  });

  it("says the word «משלוח» before the threshold (MEH-4222)", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: freeOffer }} />);
    // MEH-4222: visible again — the shared line has no truck to stand for it.
    const row = screen.getByTestId("card-delivery-fee");
    expect(row.querySelector(".sr-only")).toBeNull();
    expect(row).toHaveTextContent(/^משלוח חינם מעל 150 ₪$/);
    expect(screen.getByTestId("card-free-above")).not.toHaveTextContent("משלוח");
  });

  // MEH-4222 review: «חינם» wins over the nationwide wording.
  it("a nationwide shipper keeps its free-above threshold", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_nationwide: true, delivery_fee: 30, active_offer: freeOffer }} />);
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent(/^משלוח לכל הארץ חינם מעל 150 ₪$/);
  });

  it("a nationwide shipper with a free delivery says «משלוח חינם»", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_nationwide: true, delivery_fee: 0, delivery_areas: [], active_offer: null }} />);
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent(/^משלוח חינם$/);
  });

  it("still states the fee when there is no threshold", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: null }} />);
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent("משלוח: 20 ₪");
    expect(screen.queryByTestId("card-free-above")).not.toBeInTheDocument();
  });

  it("uses the offer's unit when the threshold is not shekels", () => {
    render(
      <ProducerCard
        producer={{ ...fullProducer, delivers: true, delivery_fee: null, active_offer: { ...freeOffer, threshold_value: 3, threshold_unit: "kg" } }}
      />,
    );
    expect(screen.getByTestId("card-free-above")).toHaveTextContent('חינם מעל 3 ק״ג');
  });

  it("keeps the chip for a free-delivery offer without a threshold", () => {
    render(
      <ProducerCard
        producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: { ...freeOffer, threshold_value: null, threshold_unit: null } }}
      />,
    );
    expect(screen.getByTestId("offer-chip")).toBeInTheDocument();
    expect(screen.queryByTestId("card-free-above")).not.toBeInTheDocument();
  });

  it("leaves first-order promos to the business page without hiding delivery", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: { ...freeOffer, offer_type: "first_order" } }} />,
    );
    expect(screen.queryByTestId("offer-chip")).not.toBeInTheDocument();
    expect(screen.getByTestId("card-delivery-fee")).toHaveTextContent("20");
  });

  it("keeps the chip for other offer types", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 20, active_offer: { ...freeOffer, offer_type: "gift_above" } }} />,
    );
    expect(screen.getByTestId("offer-chip")).toBeInTheDocument();
    expect(screen.queryByTestId("card-free-above")).not.toBeInTheDocument();
  });

  it("shows no threshold for an expired offer", () => {
    render(
      <ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: null, active_offer: { ...freeOffer, expires_at: "2000-01-01" } }} />,
    );
    expect(screen.queryByTestId("card-delivery-fee")).not.toBeInTheDocument();
  });

  it("says just «משלוח חינם» when delivery is always free", () => {
    render(<ProducerCard producer={{ ...fullProducer, delivers: true, delivery_fee: 0, active_offer: freeOffer }} />);
    const row = screen.getByTestId("card-delivery-fee");
    expect(row).toHaveTextContent("משלוח חינם");
    expect(row).not.toHaveTextContent("מעל");
  });
});

// MEH-2759: the Friday «מגיעה היום» pill went with the available_today state.
describe("ProducerCard — no Friday pill (MEH-2759)", () => {
  it("renders no «מגיעה היום» pill, even for an available_today row in Friday mode", () => {
    const { container } = render(
      <ProducerCard producer={{ ...fullProducer, availability_state: "available_today" }} fridayMode />,
    );
    expect(container.textContent).not.toMatch(/מגיעה היום|badges\.available_today/);
  });
});

// MEH-2233: on /producers the LCP element is a first-row card photo (measured
// 20/11 on staging: IMG, 5.4s median at slow 4G + CPU x4) and next/image made
// it loading="lazy" — the browser waits for layout before it even asks for it.
describe("ProducerCard — imagePriority (MEH-2233)", () => {
  it("default card photo stays lazy, with no fetch priority", () => {
    render(<ProducerCard producer={fullProducer} />);
    const img = screen.getByAltText(fullProducer.name);
    expect(img.getAttribute("data-loading")).toBeNull();
    expect(img.getAttribute("data-fetchpriority")).toBeNull();
  });

  it("imagePriority=high loads the photo eagerly at high fetch priority", () => {
    render(<ProducerCard producer={fullProducer} imagePriority="high" />);
    const img = screen.getByAltText(fullProducer.name);
    expect(img.getAttribute("data-loading")).toBe("eager");
    expect(img.getAttribute("data-fetchpriority")).toBe("high");
  });

  it("imagePriority=eager loads eagerly without raising fetch priority", () => {
    render(<ProducerCard producer={fullProducer} imagePriority="eager" />);
    const img = screen.getByAltText(fullProducer.name);
    expect(img.getAttribute("data-loading")).toBe("eager");
    expect(img.getAttribute("data-fetchpriority")).toBeNull();
  });
});

// MEH-4088: the server pages (home, /producers) send their card lists through
// slimCardList. The card must draw the same thing from the slim row, and the
// slim row must be smaller: the long description, every photo after the
// third, and the empty fields of each location are not read by a card.
describe("ProducerCard — the slim server row draws the same card (MEH-4088)", () => {
  const rich = {
    ...fullProducer,
    description: "סיפור ארוך על החווה, ".repeat(40),
    images: ["https://example.com/photo.jpg", "https://example.com/2.jpg", "https://example.com/3.jpg", "https://example.com/4.jpg"],
    delivery_fee: 25,
    delivery_areas: [
      { city: "רחובות", delivery_fee: 20 },
      { city: "נס ציונה", delivery_fee: 20 },
      { city: "יבנה", delivery_fee: 30 },
    ],
    locations: [
      { kind: "branch", label: null, city: "רחובות", lat: 31.89, lng: 34.81, is_primary: true, opening_hours: null, phone: null, pickup_days: null, pickup_note: null, upcoming: null, precision: "exact" },
      { kind: "pickup", label: "נקודת איסוף", city: "נס ציונה", lat: 31.93, lng: 34.8, is_primary: false, opening_hours: null, phone: null, pickup_days: null, pickup_note: null, upcoming: null, precision: "approximate" },
    ],
  };

  it("renders identical HTML from the full and the slim row", () => {
    const [slim] = slimCardList([rich]);
    // React's useId counts renders; the ids are not part of what is drawn.
    const html = (producer) => render(<ProducerCard producer={producer} />).container.innerHTML.replace(/_r_\w+_/g, "_r_");
    const full = html(rich);
    cleanup();
    expect(html(slim)).toBe(full);
  });

  it("the slim row carries no long description, at most three photos and no empty location fields", () => {
    const [slim] = slimCardList([rich]);
    expect("description" in slim).toBe(false);
    // The large card turns between three photos (CardPhotoSwipe.jsx).
    expect(slim.images).toEqual(rich.images.slice(0, 3));
    expect(slim.locations.map((l) => Object.keys(l).length)).toEqual([6, 7]);
    expect(slim.locations[1]).toEqual({ kind: "pickup", label: "נקודת איסוף", city: "נס ציונה", lat: 31.93, lng: 34.8, is_primary: false, precision: "approximate" });
    expect(slim.delivery_areas.map((a) => a.city)).toEqual(["רחובות", "יבנה"]);
    expect(rich.images).toHaveLength(4);
    expect(rich.description).toBeTruthy();
  });

  it("a row with one photo, none, or no locations keeps what it has", () => {
    const rows = slimCardList([{ id: 1, images: ["a.jpg"] }, { id: 2, images: [] }, { id: 3 }]);
    expect(rows).toEqual([{ id: 1, images: ["a.jpg"] }, { id: 2, images: [] }, { id: 3 }]);
  });
});

describe("Hebrew mobile producer-card edge cases", () => {
  it("keeps a long unbroken full name accessible even without a photo or rating", () => {
    const name = "מחלבהמקומית".repeat(9);
    render(<div lang="he" dir="rtl"><ProducerCard producer={{ ...minimalProducer, name }} /></div>);
    const title = screen.getByRole("heading", { name });
    // The page picks the side (BlockDirAutoGuard); the <bdi> keeps the name's own order.
    expect(title).not.toHaveAttribute("dir");
    expect(within(title).getByText(name).tagName).toBe("BDI");
    expect(title).toHaveClass("line-clamp-2", "[overflow-wrap:anywhere]");
    expect(screen.getByTestId("producer-card-media")).toHaveClass("aspect-[25/27]", "sm:aspect-square");
    expect(screen.queryByTestId("card-rating")).not.toBeInTheDocument();
    expect(screen.queryByTestId("card-review-count")).not.toBeInTheDocument();
  });
});

describe("ProducerCard — every card in a row keeps the row's size", () => {
  // Sapir 15/12: a card scaled to 98% on :active, and iOS holds :active while
  // a finger scrolls the grid, so one card looked smaller than its neighbour.
  it("does not scale on press, and fills its grid cell", () => {
    render(<ProducerCard producer={minimalProducer} />);
    const card = screen.getByTestId("producer-card");
    expect(card.className).not.toMatch(/(^|\s)active:scale-/);
    expect(card.className).toMatch(/(^|\s)h-full(\s|$)/);
  });
});

// MEH-4870: only the holiday pages pass a line; every other list stays as it was.
describe("ProducerCard — «הזמנה עד» on a holiday page", () => {
  it("shows the line on the photo, quieter once closed, and nothing without one", () => {
    const { rerender } = render(<ProducerCard producer={minimalProducer} orderByLine={{ text: "הזמנה עד ד׳ 10.2", closed: false }} />);
    expect(screen.getByTestId("card-order-by")).toHaveTextContent("הזמנה עד ד׳ 10.2");
    expect(screen.getByTestId("card-order-by")).toHaveClass("text-primary");
    rerender(<ProducerCard producer={minimalProducer} orderByLine={{ text: "ההזמנות לחג נסגרו", closed: true }} />);
    expect(screen.getByTestId("card-order-by")).toHaveClass("text-fg-muted");
    rerender(<ProducerCard producer={minimalProducer} />);
    expect(screen.queryByTestId("card-order-by")).not.toBeInTheDocument();
  });
});
