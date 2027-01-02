/**
 * MEH-4315 (Sapir 04/12): the desktop account dropdown looks like the phone
 * account sheet — name and photo on top, an icon on every row, «התנתקות» in
 * red — and the two menus draw the SAME icon for the same row, from one map
 * (components/account-menu-icons.js). Before this card the dropdown was a
 * text-only list and the sheet's icons were written inline, so the two could
 * only drift.
 *
 * Renders both real components; no source text is read.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import Header from "@/components/Header";
import AccountSheet from "@/components/AccountSheet";
import { NAV_ITEMS } from "@/lib/nav-registry";
import { ACCOUNT_MENU_ICONS } from "@/components/account-menu-icons";

const mockLogout = vi.fn();
const userRef = { current: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: mockLogout }),
}));

const pathnameRef = { current: "/about" };
vi.mock("next/navigation", () => ({
  usePathname: () => "/about",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("next-intl", () => {
  const DICT = {
    "nav.map": "מפה",
    "nav.about": "אודות",
    "nav.login": "כניסה",
    "nav.register": "הרשמה",
    "nav.main_label": "ניווט ראשי",
    "nav.search_label": "חיפוש",
    "nav.trust_strip": "היכרות אישית עם כל בית עסק",
    "nav.lang_switch_to_en": "Switch to English",
    "nav.add_business": "הוסיפו את העסק שלך",
    "nav.favorites": "מועדפים",
    "account.menu.view_page": "צפייה בחנות שלכם",
    "account.menu.settings": "הגדרות",
    "account.menu.dashboard": "לוח הבקרה שלי",
    "account.menu.admin": "ממשק אדמין",
    "account.menu.logout": "התנתקות",
    "account.menu.aria": "תפריט של {name}",
    "account.sheet.connected": "החשבון מחובר",
    "my_orders.title": "ההזמנות שלי",
    "my_orders.title_business": "הקניות שלי",
    "nav.account": "חשבון",
    "nav.menu_close": "סגירה",
  };
  return {
    useLocale: () => "he",
    useTranslations: (ns) => (key, vars) => {
      const full = ns ? `${ns}.${key}` : key;
      let out = DICT[full] ?? DICT[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
      return out;
    },
  };
});
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, ...props }) => <img src={src} alt={alt} {...props} />,
}));
// Every icon renders as <svg data-phosphor="Name">, so a test can read WHICH
// icon a row drew without depending on Phosphor's SVG paths.
vi.mock("@phosphor-icons/react", () => {
  const names = ["MagnifyingGlass", "Sparkle", "SealCheck", "Globe", "User", "CaretLeft", "ArrowUpLeft", "X", "MapTrifold", "House", "Tag",
    "Basket", "ShoppingCartSimple", "ShoppingBagOpen", "ShoppingBag", "Gauge", "Gear", "HeartStraight", "Lock", "Receipt", "SignIn", "SignOut", "Storefront"];
  return Object.fromEntries(
    names.map((n) => [n, ({ className }) => <svg data-phosphor={n} className={className} />]),
  );
});
vi.mock("@/lib/use-my-orders-nav-gate", () => ({ useMyOrdersNavGate: () => true }));
vi.mock("@/components/LanguageToggle", () => ({ LanguageNames: () => null, default: () => <span data-testid="lang" /> }));
vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => pathnameRef.current,
}));

const iconOf = (el) => el.querySelector("svg[data-phosphor]")?.getAttribute("data-phosphor") ?? null;

function openDesktopMenu() {
  render(<Header />);
  fireEvent.click(screen.getByRole("button", { name: /^תפריט של / }));
  return within(screen.getByRole("menu")).getAllByRole("menuitem");
}

/** Label → icon name, for every row of the phone sheet. */
function sheetIcons(user) {
  render(<AccountSheet open onClose={() => {}} user={user} logout={() => {}} />);
  const dialog = screen.getByRole("dialog");
  const out = new Map();
  for (const row of within(dialog).getAllByRole("listitem")) {
    const label = row.textContent.trim();
    if (label) out.set(label, iconOf(row));
  }
  cleanup();
  return out;
}

const USERS = {
  consumer: { id: 1, name: "דנה", role: "consumer" },
  producer: { id: 2, name: "רותי", role: "producer", producer_id: "p1", producer_status: "approved" },
  admin: { id: 3, name: "ספיר", role: "admin" },
};

beforeEach(() => {
  pathnameRef.current = "/about";
});

describe("account menu icons — one map for both menus (MEH-4315)", () => {
  it("every account row on either menu has an icon in the map (the language row draws its own)", () => {
    const rows = NAV_ITEMS.filter(
      (item) => (item.surfaces.headerMenu || item.surfaces.accountSheet) && item.id !== "language",
    ).map((item) => item.id);
    expect(rows.length).toBeGreaterThan(5);
    const missing = rows.filter((id) => !ACCOUNT_MENU_ICONS[id]);
    expect(missing).toEqual([]);
  });

  for (const [role, user] of Object.entries(USERS)) {
    it(`${role}: every desktop row draws an icon, the same one the phone sheet draws for that label`, () => {
      const phone = sheetIcons(user);
      userRef.current = user;
      const rows = openDesktopMenu();
      expect(rows.length).toBeGreaterThan(1);
      let shared = 0;
      for (const row of rows) {
        const label = row.textContent.trim();
        expect(iconOf(row), `desktop row «${label}» has no icon`).not.toBeNull();
        if (phone.has(label)) {
          shared += 1;
          expect(iconOf(row), `«${label}»`).toBe(phone.get(label));
        }
      }
      // favorites, settings, logout at least (+ dashboard / admin by role)
      expect(shared).toBeGreaterThanOrEqual(3);
    });
  }

  it("the desktop menu opens with the person's name and the signed-in line above the rows", () => {
    userRef.current = USERS.producer;
    openDesktopMenu();
    const panel = screen.getByTestId("user-menu-panel");
    expect(within(panel).getByText("רותי")).toBeTruthy();
    expect(within(panel).getByText("החשבון מחובר")).toBeTruthy();
    // the head is not a menu item
    expect(within(screen.getByRole("menu")).queryByText("רותי")).toBeNull();
  });

  it("«התנתקות» is red with its icon, and the other rows keep the regular ink", () => {
    userRef.current = USERS.consumer;
    const rows = openDesktopMenu();
    const logout = rows.find((r) => r.textContent.includes("התנתקות"));
    expect(logout.className).toContain("text-error");
    expect(logout.className).not.toContain("text-text");
    expect(iconOf(logout)).toBe("SignOut");
    for (const r of rows.filter((x) => x !== logout)) {
      expect(r.className).toContain("text-text");
      expect(r.className).not.toContain("text-error");
    }
  });

  it("closed: no panel is drawn", () => {
    userRef.current = USERS.consumer;
    render(<Header />);
    expect(screen.queryByTestId("user-menu-panel")).toBeNull();
  });
});
