import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import ProducerCard from "@/components/ProducerCard";
import { ProducersResponseSchema } from "@/lib/schemas";

/**
 * MEH-1880 — the derived "open for orders" line on ProducerCard.
 *
 * These specs drive the REAL `getOrderWindowStatus` against a pinned clock
 * rather than mocking the status. Mocking it would let the card pass while the
 * actual derivation disagreed — and the derivation is the whole feature. The
 * clock is the only thing faked, because "is the window open" is a function of
 * wall time and nothing else.
 *
 * The load-bearing assertions are the ABSENT ones. "Renders when open" passes
 * identically against a card with no condition at all, so it cannot tell the
 * feature from the bug it exists to prevent (a line shown on every card, or one
 * shown while the business is on vacation).
 */

// 2026-08-02 is a SUNDAY. Israel is UTC+3 in August, so 10:00 Israel = 07:00Z.
const SUNDAY_1000_ISRAEL = new Date("2026-08-02T07:00:00Z");
const SUNDAY_2200_ISRAEL = new Date("2026-08-02T19:00:00Z"); // after close

const OPEN_WINDOW = { sunday: [{ open: "09:00", close: "13:00" }] };

vi.mock("next-intl", () => ({
  useTranslations: () => (key, values = {}) => {
    if (key === "producer.detail.header.status.orders_open") {
      // Mirrors the real he.json ICU string so the assertion below is about
      // the card interpolating the cutoff, not about copy text.
      return `פתוח להזמנות · עד ${values.time}`;
    }
    if (key === "producer.detail.header.status.orders_closed") {
      return `ההזמנות סגורות עכשיו · נפתחות ${values.day} ב־${values.time}`;
    }
    if (key === "producer.detail.header.status.orders_closed_short") {
      return `ההזמנות נפתחות ${values.day} ב־${values.time}`;
    }
    if (key === "producer.detail.header.status.preorder_no_time") {
      return "הזמנה מראש";
    }
    if (key === "producer.detail.header.status.preorder") {
      return `הזמנה מראש · שעות ההזמנות מ${values.day} ב־${values.time}`;
    }
    return key;
  },
  useLocale: () => "he",
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("next/image", () => ({ default: ({ src, alt }) => <img src={src} alt={alt} /> }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), delete: vi.fn(), get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/post-login-action", () => ({ enqueueFavoriteOnLogin: vi.fn() }));
vi.mock("@/lib/user-location", () => ({ useUserLocation: () => ({ coords: null }) }));
vi.mock("@/lib/cloudinary", async (o) => ({
  ...(await o()),
  optimizeCloudinary: (u) => u || null,
}));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(new Set()),
  isFavorited: () => false,
  setFavoritedLocal: () => {},
  subscribeFavorites: () => () => {},
}));
// BadgeRow (a real child) imports the locale-aware Link, which pulls
// next-intl's navigation into the module graph — unresolvable under this vitest
// config. Mocking the wrapper keeps the import chain jsdom-safe, exactly as
// ProducerCard.test.jsx does. This was the actual cause of the first failing
// run here; the page-lib `israelTime` import was innocent and was verified so
// with an isolated probe before anything was changed.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@phosphor-icons/react", () => ({
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  Leaf: (p) => <span data-testid="leaf-icon" {...p} />,
  HeartStraight: ({ weight, ...p }) => <span data-testid="icon-heart" {...p} />,
  Star: (p) => <span data-testid="icon-star" {...p} />,
  Truck: (p) => <span data-testid="icon-truck" {...p} />,
  // MEH-2584: BadgeRow now imports lib/chip-icons.js (badge glyphs).
  SealCheck: () => null,
  Package: () => null,
  Storefront: () => null, // MEH-2598: chip-icons on_site
  Certificate: () => null,
  Carrot: () => null,
  GrainsSlash: () => null,
  Barn: () => null,
  Medal: () => null,
  HandHeart: () => null,
  DropSlash: () => null,
  Cube: () => null,
  Clock: () => null,
}));

const base = {
  id: 1,
  name: "מאפיית רוח השדה",
  city: "זכרון יעקב",
  categories: [],
  images: [],
};

const LINE = () => screen.queryByTestId("card-order-window");
const CLOSED = () => screen.queryByTestId("card-order-window-closed");

describe("ProducerCard — order-window line (MEH-1880)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the line, with the real cutoff, when the window is open now", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    const el = LINE();
    expect(el).toBeTruthy();
    // 13:00 comes from the fixture via the real derivation — not a literal
    // echoed back by a mock.
    expect(el.textContent).toContain("13:00");
  });

  // MEH-4452 follow-up: the line is in the server HTML, so an open card does
  // not grow after the paint (spec 68: the business page footer moved 24px).
  it("an open window is in the server HTML already, not added after mount", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    const html = renderToString(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(html).toContain('data-testid="card-order-window"');
    expect(html).toContain("13:00");
  });

  // 09/12, Sapir's decision card: a closed window still shows a line, in the
  // business page's words, so the card has the same height in both states
  // and a status that flips after hydration changes only the text.
  it("shows the closed line, with the reopening day and time, when the window is closed now", () => {
    vi.setSystemTime(SUNDAY_2200_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(LINE()).toBeNull();
    const el = CLOSED();
    expect(el).toBeTruthy();
    // Next opening is next Sunday 09:00, from the real derivation. 10/12: the
    // card says it in the compact form (2 lines at 390, the header's was 3).
    expect(el.textContent).toBe("ההזמנות נפתחות opening_hours.weekdays.sun ב־9:00");
  });

  it("closed is muted and open is primary, the page header's tones", () => {
    vi.setSystemTime(SUNDAY_2200_ISRAEL);
    const { unmount } = render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(CLOSED().className).toContain("text-muted");
    unmount();
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(LINE().className).toContain("text-primary");
  });

  it("a closed window is in the server HTML too, so both states take one line", () => {
    vi.setSystemTime(SUNDAY_2200_ISRAEL);
    const html = renderToString(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(html).toContain('data-testid="card-order-window-closed"');
  });

  it("a closed card of a business that takes site orders says pre-order, as the page does", () => {
    vi.setSystemTime(SUNDAY_2200_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW, takes_site_orders: true }} />);
    // 10/12: the card says only «הזמנה מראש» (1 line at 390, was 3); the
    // order hours stay in the business page header.
    expect(CLOSED().textContent).toBe("הזמנה מראש");
  });

  it("renders NOTHING when the producer has no window at all", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: null }} />);
    expect(LINE()).toBeNull();
    expect(CLOSED()).toBeNull();
  });

  it("suppresses the line on vacation even while the window is open", () => {
    // Vacation wins. Without this the card would advertise an open ordering
    // window for a business that has explicitly stepped away — the exact
    // over-claim the precedence exists to prevent.
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(
      <ProducerCard
        producer={{ ...base, order_window: OPEN_WINDOW, availability_state: "on_vacation" }}
      />
    );
    expect(LINE()).toBeNull();
    expect(CLOSED()).toBeNull();
  });

  // 10/12 card-states review: a business on vacation stayed in the list with
  // NOTHING on its card that said so (no order line, no pill). The card now
  // says it, in the business page header's words and tone.
  it("says the business is on vacation, with the return date when there is one", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    const { unmount } = render(
      <ProducerCard producer={{ ...base, availability_state: "on_vacation" }} />
    );
    const line = screen.getByTestId("card-vacation");
    expect(line.textContent).toBe("producer.detail.header.status.vacation_no_date");
    expect(line.className).toContain("text-gold-deep");
    unmount();
    render(
      <ProducerCard
        producer={{ ...base, availability_state: "on_vacation", vacation_until: "2026-08-20" }}
      />
    );
    expect(screen.getByTestId("card-vacation").textContent).toBe("producer.detail.header.status.vacation");
  });

  // 10/12: WHO sits at the top of the body, HOW at the bottom (mt-auto), so
  // a sparse card next to a full one shares the row's bottom edge.
  it("puts the order line in the bottom group, after the name group", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    const body = screen.getByTestId("card-body");
    const who = screen.getByTestId("card-identity");
    const how = screen.getByTestId("card-logistics");
    expect([...body.children]).toEqual(expect.arrayContaining([who, how]));
    expect(who.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(how.className).toContain("mt-auto");
    expect(how.contains(LINE())).toBe(true);
    expect(who.contains(screen.getByRole("heading", { name: "מאפיית רוח השדה" }))).toBe(true);
  });

  // 11/12 (Sapir): the rating row keeps its height on a card with no rating,
  // so the category line sits at one height across a phone grid row (the
  // map card's rule, MEH-1243). Hidden from sight and from screen readers;
  // from sm up the rating sits beside the name and needs no slot.
  it("holds an invisible rating slot when the card has no rating", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, reviews_count: 0 }} />);
    const slot = screen.getByTestId("card-rating-slot");
    expect(slot.getAttribute("aria-hidden")).toBe("true");
    expect(slot.className).toContain("invisible");
    expect(slot.className).toContain("sm:hidden");
    expect(screen.queryByTestId("card-rating")).toBeNull();
  });

  it("draws the real rating and no slot when the card has one", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, avg_rating: 4.7, reviews_count: 3 }} />);
    expect(screen.getByTestId("card-rating")).toBeTruthy();
    expect(screen.queryByTestId("card-rating-slot")).toBeNull();
  });

  it("draws no vacation line for a business that takes orders", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: OPEN_WINDOW }} />);
    expect(screen.queryByTestId("card-vacation")).toBeNull();
  });

  // MEH-2264: today's special_hours override wins over the weekly map. Both
  // cases are DISAGREEMENT cases — against a card that ignores special_hours
  // each renders the weekly answer, which is exactly the drift they guard.
  it("shows the closed line when today is overridden CLOSED although the weekly day is open", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(
      <ProducerCard
        producer={{
          ...base,
          order_window: OPEN_WINDOW,
          special_hours: { "2026-08-02": { ranges: [], note: "סגור לחג" } },
        }}
      />,
    );
    expect(LINE()).toBeNull();
    expect(CLOSED()).toBeTruthy();
  });

  it("renders the line, with the override's cutoff, when today is overridden OPEN on a weekly-closed day", () => {
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(
      <ProducerCard
        producer={{
          ...base,
          order_window: { monday: [{ open: "09:00", close: "13:00" }] },
          special_hours: { "2026-08-02": { ranges: [{ open: "09:00", close: "11:30" }] } },
        }}
      />,
    );
    const el = LINE();
    expect(el).toBeTruthy();
    expect(el.textContent).toContain("11:30");
  });

  it("leaves the rest of the card untouched when no line renders", () => {
    // Guards the "no layout shift / byte-identical" half of the AC: a card with
    // no window must still render its location line exactly as before.
    // MEH-2440: the city moved to the place line above the name, and `base`
    // has no category, so the place line is what carries this fixture's
    // location now (an empty line under the name is no longer rendered).
    vi.setSystemTime(SUNDAY_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: null }} />);
    expect(screen.getByTestId("card-place").textContent).toBe(base.city);
    expect(LINE()).toBeNull();
  });
});

/**
 * The assertion the component specs above cannot make, and the one that
 * actually decides whether this feature works in the product.
 *
 * Every spec above hands `order_window` to the card as a prop. The home grid
 * and /map do not: they run the payload through `ProducersResponseSchema`
 * first, and `z.object` STRIPS what it does not declare. So the card could
 * pass all five and still render nothing on both feeds — a green with a second
 * possible cause.
 *
 * Measured, not assumed: with the field added to `ProducerListOut` but not to
 * `lib/schemas.js`, `order_window` came back `undefined` from this exact parse.
 * That is the MEH-826 / 901 / 902 / 1704 / 1719 / 1823 mechanism a sixth time,
 * and it is why the declaration in `lib/schemas.js` is part of THIS ticket
 * rather than a follow-up.
 */
describe("MEH-1880 — order_window survives the feed parse", () => {
  it("keeps the nested range through ProducersResponseSchema", () => {
    const parsed = ProducersResponseSchema.safeParse([
      { id: 1, name: "מאפיית רוח השדה", order_window: OPEN_WINDOW },
    ]);
    expect(parsed.success).toBe(true);
    // Not just "the key is present" — the range the derivation reads must
    // arrive intact, or getOrderWindowStatus returns null and the line dies
    // one layer further in.
    expect(parsed.data[0].order_window).toEqual(OPEN_WINDOW);
  });

  it("accepts the pre-MEH-1869 single-dict shape too", () => {
    // Rows written before the list cutover are still read. Dropping one from
    // the all-or-nothing feed parse would cost a whole business, not a line.
    const legacy = { sunday: { open: "09:00", close: "13:00" } };
    const parsed = ProducersResponseSchema.safeParse([
      { id: 2, name: "משק הבוסתן", order_window: legacy },
    ]);
    expect(parsed.success).toBe(true);
    expect(parsed.data[0].order_window).toEqual(legacy);
  });

  it("never drops a producer over a malformed window", () => {
    const parsed = ProducersResponseSchema.safeParse([
      { id: 3, name: "חוות הפריטי", order_window: { sunday: [{ open: null, close: "13:00" }] } },
    ]);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toHaveLength(1);
  });
});
