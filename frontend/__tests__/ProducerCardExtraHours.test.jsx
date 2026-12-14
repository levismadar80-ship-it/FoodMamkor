/**
 * MEH-4563 — ProducerCard: «המקרר פתוח עכשיו» when the business is closed and
 * a service of its «שעות נוספות» is open. Drives the real clock math with a
 * pinned clock, like ProducerCardOrderWindow.test.jsx (whose mocks these are).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";
import { ProducersResponseSchema } from "@/lib/schemas";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, values = {}) => {
    if (key === "producer.detail.header.status.orders_closed_short") return `opens ${values.day} ${values.time}`;
    if (key === "producer.detail.header.status.orders_open") {
      // Mirrors the real he.json ICU string so the assertion below is about
      // the card interpolating the cutoff, not about copy text.
      return `פתוח להזמנות · עד ${values.time}`;
    }
    if (key === "producer.detail.header.status.orders_closed") {
      return `ההזמנות סגורות עכשיו · נפתחות ${values.day} ב־${values.time}`;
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

// 2026-12-10 is a THURSDAY; Israel is UTC+2 in December, so 21:30 = 19:30Z.
const THU_2130_ISRAEL = new Date("2026-12-10T19:30:00Z");
const THU_1000_ISRAEL = new Date("2026-12-10T08:00:00Z");
const NURSERY_WINDOW = {
  sunday: [{ open: "08:00", close: "16:00" }],
  thursday: [{ open: "08:00", close: "16:00" }],
};
const FRIDGE = [{ kind: "self_service", always_open: true, hours: null }];
const base = { id: 1, name: "משתלת אוהד", city: "שדה ורבורג", categories: [], images: [] };
const EXTRA = () => screen.queryByTestId("card-extra-open");

describe("ProducerCard — «שעות נוספות» line (MEH-4563)", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it("Thursday 21:30, business closed, 24/7 fridge: shows the short fridge tag without order hours", () => {
    vi.setSystemTime(THU_2130_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: NURSERY_WINDOW, extra_hours: FRIDGE }} />);
    expect(EXTRA().textContent).toBe(
      "producer.extra_hours.fridge_open_card",
    );
    expect(screen.queryByTestId("card-order-window-closed")).toBeNull();
  });

  it("no order hours at all: the fridge line alone", () => {
    vi.setSystemTime(THU_2130_ISRAEL);
    render(<ProducerCard producer={{ ...base, extra_hours: FRIDGE }} />);
    expect(EXTRA().textContent).toBe("producer.extra_hours.fridge_open_card");
  });

  it("other extra services still say when orders reopen", () => {
    vi.setSystemTime(THU_2130_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: NURSERY_WINDOW, extra_hours: [{ ...FRIDGE[0], kind: "takeout" }] }} />);
    expect(EXTRA().textContent).toBe(
      "producer.extra_hours.open_now_card.takeout · opens opening_hours.weekdays.sun 8:00",
    );
  });

  it("business open: its own line wins, no fridge line", () => {
    vi.setSystemTime(THU_1000_ISRAEL);
    render(<ProducerCard producer={{ ...base, order_window: NURSERY_WINDOW, extra_hours: FRIDGE }} />);
    expect(EXTRA()).toBeNull();
    expect(screen.queryByTestId("card-order-window")).not.toBeNull();
  });

  it("on vacation: no fridge line", () => {
    vi.setSystemTime(THU_2130_ISRAEL);
    render(
      <ProducerCard producer={{ ...base, availability_state: "on_vacation", extra_hours: FRIDGE }} />,
    );
    expect(EXTRA()).toBeNull();
  });

  it("the list feed schema keeps extra_hours (z.object strips undeclared keys)", () => {
    const row = ProducersResponseSchema.safeParse([{ ...base, extra_hours: FRIDGE }]);
    if (row.success) expect(row.data[0].extra_hours).toEqual(FRIDGE);
    else expect.unreachable(String(row.error));
  });
});
