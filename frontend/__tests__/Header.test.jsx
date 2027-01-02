import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { renderToString as serializeServerMarkup } from "react-dom/server";
import Header from "@/components/Header";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";

const mockLogout = vi.fn();
const mockPush = vi.fn();
const userRef = { current: null };
const authLoadingRef = { current: false };
// The sheet has its own suite (AccountSheet.test.jsx); here only whether it opens.
vi.mock("@/components/AccountSheet", () => ({ default: ({ open }) => (open ? <div role="dialog" /> : null) }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: mockLogout, loading: authLoadingRef.current }),
}));

// MEH-1176 F3: Header reads usePathname from "@/i18n/navigation" (locale-
// stripped — MEH-731), NOT from next/navigation. The pathname fixture ref
// is therefore routed through the i18n mock below. MEH-2578: Header's
// useRouter comes from there too; next/navigation's router gets its own spy,
// so a regression back to it (which drops /en) fails the push assertions.
// Default to /about so suites don't fight the
// homepage transparent surface; individual tests swap to "/".
const pathnameRef = { current: "/about" };
vi.mock("next/navigation", () => ({
  usePathname: () => "/about",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

// MEH-471: Header reads useTranslations() from next-intl directly.
// MEH-1176 F3: DICT refreshed to the SHIPPED he.json values (nav.login
// "כניסה", account.menu.* for the
// avatar dropdown) and the mock is now vars-aware for account.menu.aria.
vi.mock("next-intl", () => {
  const DICT = {
    "nav.discover": "גלו",
    "nav.map": "מפה",
    "nav.about": "אודות",
    "nav.login": "כניסה",
    // MEH-1964: he.json:nav.register — the guest signup entry.
    "nav.register": "הרשמה",
    "nav.main_label": "ניווט ראשי",
    "nav.search_label": "חיפוש",
    "filters.button": "סינון",
    "home.search.sr_label": "חיפוש בתי עסק וערים",
    // he.json:search.offer_scope — the group-buys scope.
    "search.offer_scope.groups_label": "חיפוש בקבוצות רכישה",
    // MEH-3412: he.json:nav.footer.brand_aria — the header logo link's name.
    "nav.footer.brand_aria": "מהמקור, דף הבית",
    // he.json:25 — the aria-label LanguageToggle renders at locale "he".
    "nav.lang_switch_to_en": "Switch to English",
    "nav.add_business": "הוסיפו את העסק שלך",
    // MEH-1310: favorites row shares AccountSheet's nav.favorites key.
    "nav.favorites": "מועדפים",
    "account.menu.view_page": "צפייה בחנות שלכם",
    "account.menu.settings": "הגדרות",
    "account.menu.dashboard": "לוח הבקרה שלי",
    "account.menu.admin": "ממשק אדמין",
    "account.menu.logout": "התנתקות",
    "account.menu.aria": "תפריט של {name}",
  };
  return {
    useLocale: () => "he",
    useTranslations: (ns) => (key, vars) => {
      const full = ns ? `${ns}.${key}` : key;
      let out = DICT[full] ?? DICT[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          out = out.replaceAll(`{${k}}`, String(v));
        }
      }
      return out;
    },
  };
});

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// MEH-3080: the search sheet itself is tested in HomeHeroSearchZone.test.jsx («the header's search sheet»).
vi.mock("@/components/HeaderSearchSheet", async () => {
  const { default: Pressable } = await import("@/components/ui/Pressable");
  return {
    default: ({ initialQuery, onSearch }) => <div data-testid="mock-search-sheet">
      {initialQuery && <span>{initialQuery}</span>}
      {onSearch && <Pressable onClick={() => onSearch("שמן זית")}>בדיקת חיפוש מקומי</Pressable>}
    </div>,
  };
});
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, ...props }) => <img src={src} alt={alt} {...props} />,
}));

vi.mock("@phosphor-icons/react", () => ({
  House: (props) => <svg {...props} />, MapTrifold: (props) => <svg {...props} />, Tag: (props) => <svg {...props} />, // lib/use-main-links.js
  ArrowLeft: (props) => <svg {...props} />,
  ArrowRight: (props) => <svg {...props} />,
  Check: (props) => <svg {...props} />,
  HeartStraight: (props) => <svg {...props} />,
  CaretDown: (props) => <svg {...props} />,
  MapPin: (props) => <svg {...props} />,
  Faders: (props) => <span {...props} />,
  Sparkle: (props) => <span {...props} />,
  MagnifyingGlass: (props) => <span data-testid="icon-search" {...props} />,
  // Glyph of the LanguageToggle (a row of the desktop UserMenu since MEH-4315). Without
  // it every test in this file throws at render: a vi.mock() factory replaces
  // the WHOLE module, so an unlisted export is a hard error, not undefined.
  Globe: (props) => <span data-testid="icon-globe" {...props} />,
  // MEH-4315: the account-menu icons (components/account-menu-icons.js), imported by Header now.
  Basket: (props) => <span data-icon="Basket" {...props} />, ShoppingBagOpen: (props) => <span data-icon="Basket" {...props} />,
  ShoppingBag: (props) => <span data-icon="ShoppingBag" {...props} />, ShoppingCartSimple: (props) => <span data-icon="ShoppingCartSimple" {...props} />, // HeaderCartLink
  Gauge: (props) => <span data-icon="Gauge" {...props} />,
  Gear: (props) => <span data-icon="Gear" {...props} />,
  Heart: (props) => <span data-icon="Heart" {...props} />,
  Lock: (props) => <span data-icon="Lock" {...props} />,
  Receipt: (props) => <span data-icon="Receipt" {...props} />,
  SignIn: (props) => <span data-icon="SignIn" {...props} />,
  SignOut: (props) => <span data-icon="SignOut" {...props} />,
  Storefront: (props) => <span data-icon="Storefront" {...props} />,
}));

// MEH-475: LanguageToggle pulls useRouter/usePathname from "@/i18n/navigation"
// (the next-intl-aware router). MEH-1176 F3: Header's OWN pathname comes from
// here too (MEH-731) — this mock is now the single pathname source for tests.
vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  // MEH-2578: Header takes its router from here now.
  useRouter: () => ({ replace: vi.fn(), push: mockPush, back: vi.fn() }),
  usePathname: () => pathnameRef.current,
}));

const setScrollY = (y) =>
  Object.defineProperty(window, "scrollY", { value: y, writable: true, configurable: true });

// MEH-1176 F3: this suite was describe.skip since MEH-729 ("navbar in flux")
// and its body still asserted the pre-MEH-789 chrome (4 nav links incl.
// מהשכן, hamburger drawer, header-level bg-transparent). The flux ended long
// ago — MEH-732/789/896/907/947 shipped — so the suite is re-asserted here
// against the SHIPPED chrome (components/Header.jsx is the truth):
//   - 3 desktop nav links (גלו / מפה / אודות), no מהשכן (MEH-598), no /events
//   - no hamburger drawer (MEH-789 PR-B — BottomNav owns mobile nav)
//   - no add-business CTA anywhere in the header (MEH-907)
//   - guest login = quiet "כניסה" link, hidden on /login (MEH-732)
//   - MEH-39 avatar dropdown with role-gated items (account.menu.*)
//   - active link via locale-stripped pathname (MEH-731 regression guard)
//   - MEH-947 three-way pill SURFACE on the <nav> (not the <header>)
describe("Header", () => {
  beforeEach(() => {
    userRef.current = null;
    authLoadingRef.current = false;
    pathnameRef.current = "/about";
    mockLogout.mockClear();
    mockPush.mockClear();
    setScrollY(0);
  });

  describe("homepage trust strip removed (MEH-4321)", () => {
    it("renders no trust strip on the Hebrew homepage", () => {
      pathnameRef.current = "/";
      const { container } = render(<Header />);
      // The old strip printed t("nav.trust_strip"); with no DICT entry the mock
      // returns the key, so any leftover call would surface the key text here.
      expect(container.textContent).not.toContain("trust_strip");
    });
  });

  describe("logo link name (MEH-3412)", () => {
    it("names the logo link from the locale key, and the lockup is decorative", () => {
      render(<Header />);
      const link = screen.getByRole("link", { name: "מהמקור, דף הבית" });
      expect(link).toHaveAttribute("href", "/");
      // MEH-3080: the lockup is live text now (no image); it stays hidden from
      // the accessibility tree so the link's name is said once.
      const lockup = link.querySelector('[data-logo-locale="he"]');
      expect(lockup).not.toBeNull();
      expect(lockup).toHaveAttribute("aria-hidden", "true");
    });
  });

  it("uses one compact brand link on mobile home and public routes", () => {
    pathnameRef.current = "/";
    const { rerender } = render(<Header />);
    const links = screen.getAllByRole("link", { name: "מהמקור, דף הבית" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveClass("w-touch");
    const symbol = screen.getByTestId("header-home-mobile-symbol");
    expect(symbol).toHaveClass("lg:hidden");
    expect(screen.getByTestId("header-logo-lockup")).toHaveClass("hidden", "lg:inline-flex");
    expect(symbol.querySelectorAll("svg[aria-hidden='true']")).toHaveLength(2);
    // On home the phone search bar is the page's own (HomeHero, docks on
    // scroll); the header leaves its copy out (Sapir 15/12, one search).
    expect(screen.queryByTestId("header-search-mobile")).toBeNull();
    for (const path of ["/map", "/producers", "/about", "/events"]) {
      pathnameRef.current = path;
      rerender(<Header />);
      expect(screen.getByTestId("header-home-mobile-symbol")).toBeInTheDocument();
      expect(screen.getByTestId("header-search-mobile")).toHaveClass("flex-1");
    }
    pathnameRef.current = "/register";
    rerender(<Header />);
    expect(screen.getByTestId("header-home-mobile-symbol")).toBeInTheDocument();
  });

  it("shows active route scope without stopping a one-tap search or leaking map state", async () => {
    pathnameRef.current = "/map";
    const onOpen = vi.fn();
    function PageToolbar() {
      useMobileDiscoveryToolbar({ route: "/map", filterLabel: "סינון", scopeLabel: "חיפה", open: false, count: 2, onOpen });
      return null;
    }
    const { rerender } = render(<><Header /><PageToolbar /></>);
    expect(screen.getByTestId("header-discovery-scope")).toHaveTextContent("חיפה");
    expect(screen.getByTestId("header-discovery-filters")).toHaveAccessibleName("סינון · חיפה · 2");
    fireEvent.click(screen.getByTestId("header-discovery-filters"));
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("header-search-mobile"));
    expect(await screen.findByTestId("mock-search-sheet")).toBeInTheDocument();
    pathnameRef.current = "/events";
    rerender(<><Header /><PageToolbar /></>);
    expect(screen.queryByTestId("header-discovery-scope")).not.toBeInTheDocument();
    expect(screen.queryByTestId("header-discovery-filters")).not.toBeInTheDocument();
  });

  it("keeps «בחרו עיר» in the phone bar for a visitor with an earlier city, and the tap opens the window (Sapir 28/12)", () => {
    localStorage.setItem("user_city", "חיפה");
    pathnameRef.current = "/events";
    const onLocation = vi.fn();
    function PageToolbar({ city = null }) {
      useMobileDiscoveryToolbar({ route: "/events", locationLabel: city, onLocation });
      return null;
    }
    const { rerender } = render(<><Header /><PageToolbar /></>);
    const place = within(screen.getByTestId("header-discovery-location"));
    // The phone's city column has one width: the short word shows, the button's name is the full one.
    expect(place.getByText("home.location.choose_locality_short")).toBeInTheDocument();
    expect(screen.getByTestId("header-discovery-location")).toHaveAccessibleName(/home\.location\.choose_locality$/);
    expect(place.queryByText(/חיפה/)).toBeNull();
    fireEvent.click(screen.getByTestId("header-discovery-location"));
    expect(onLocation).toHaveBeenCalledOnce();
    rerender(<><Header /><PageToolbar city="עכו" /></>);
    expect(screen.getByTestId("header-discovery-location")).toHaveTextContent(/^עכו$/);
    localStorage.removeItem("user_city");
  });

  it("a shop with a filter for its products has the one button in the box, on a computer too, and no city", () => {
    pathnameRef.current = "/producer/1";
    const onOpen = vi.fn();
    function PageToolbar({ offered = true }) {
      useMobileDiscoveryToolbar({ route: "/producer/1", filterLabel: "סינון", open: false, count: 0, onOpen: offered ? onOpen : undefined });
      return null;
    }
    const { rerender } = render(<><Header /><PageToolbar /></>);
    fireEvent.click(screen.getByTestId("header-filters-button"));
    fireEvent.click(screen.getByTestId("header-discovery-filters"));
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("header-bar-location")).toBeNull();
    rerender(<><Header /><PageToolbar offered={false} /></>);
    expect(screen.queryByTestId("header-filters-button")).toBeNull();
    expect(screen.getByTestId("header-search")).toBeInTheDocument();
  });

  it("renders the business assistant button once, for every width", () => {
    // MEH-3080 review: it was rendered twice (one copy per breakpoint).
    pathnameRef.current = "/producer/1";
    const askBusiness = vi.fn();
    function PageToolbar() {
      useMobileDiscoveryToolbar({ route: "/producer/1", askBusiness });
      return null;
    }
    render(<><Header /><PageToolbar /></>);
    const buttons = screen.getAllByTestId("header-business-assistant");
    expect(buttons).toHaveLength(1);
    // The cart is the row's last control here too (Sapir 22/12).
    expect(buttons[0].compareDocumentPosition(screen.getByTestId("header-cart-link")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(buttons[0]);
    expect(askBusiness).toHaveBeenCalledOnce();
  });

  describe("search entry (MEH-819 · MEH-3080)", () => {
    // MEH-3080 (Sapir 11/12, Airbnb): the header holds the site's one search.
    // Off /producers a tap opens the search sheet; on /producers, which has its
    // own field, it focuses that field (MEH-819's ?focus=1). Against the old
    // code the sheet tests go red (it pushed /producers?focus=1 everywhere).
    // A server button must not swallow a click: it is disabled until its handler
    // is ready, or it is marked and the early tap is kept (MEH-4467).
    it("server search controls never drop a click: desktop waits, the phone keeps the tap", () => {
      const html = serializeServerMarkup(<Header />);
      const button = (id) => html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`))?.[0];
      expect(button("header-search")).toMatch(/\sdisabled=""/);
      expect(button("header-search-mobile")).toMatch(/\sdata-replay-tap=""/);
      expect(button("header-search-mobile")).not.toMatch(/\sdisabled=""/);
    });

    it.each(["/help", "/admin/help", "/admin/copy"])("on %s, which has its own search, the header shows none and «/» goes to the page's field", (path) => {
      pathnameRef.current = path;
      render(<><Header /><main><input type="search" aria-label="חיפוש בשאלות" /></main></>);
      expect(screen.queryByTestId("header-search-mobile")).toBeNull();
      const desktop = screen.getByTestId("header-search");
      expect(desktop).toHaveClass("invisible");
      expect(desktop).toHaveAttribute("aria-hidden", "true");
      expect(desktop).toHaveAttribute("tabindex", "-1");
      fireEvent.keyDown(document, { key: "/" });
      expect(screen.getByRole("searchbox")).toHaveFocus();
      expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
    });

    it("in the admin panel there is no shopper search, no cart on a phone, and «/» opens nothing", () => {
      pathnameRef.current = "/admin/producers";
      render(<Header />);
      expect(screen.queryByTestId("header-search-mobile")).toBeNull();
      expect(screen.getByTestId("header-search")).toHaveClass("invisible");
      expect(screen.getByTestId("header-cart-link")).toHaveClass("max-md:hidden");
      fireEvent.keyDown(document, { key: "/" });
      expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
    });

    // MEH-4467: before the dashboard registers its search, the field already
    // says the owner's words (desktop and phone), so the text does not change under her eyes.
    it.each([
      ["an owner", { role: "producer", producer_id: "p1" }, 2],
      ["an organizer", { role: "producer", producer_id: "p1", producer_kind: "organizer" }, 0],
      ["order staff", { role: "consumer", staff_of: "p1" }, 0],
    ])("on a dashboard page, %s", (_n, user, count) => {
      pathnameRef.current = "/producer/dashboard/insights";
      userRef.current = user;
      render(<Header />);
      expect(screen.queryAllByRole("button", { name: "search.offer_scope.owner_label" })).toHaveLength(count);
    });

    it("off /producers, desktop and mobile search open the search sheet", async () => {
      pathnameRef.current = "/about";
      render(<Header />);
      const buttons = screen.getAllByRole("button", { name: "חיפוש בתי עסק וערים" });
      expect(buttons).toHaveLength(2);
      for (const b of buttons) expect(b.getAttribute("aria-haspopup")).toBe("dialog");
      fireEvent.click(buttons[1]);
      expect(await screen.findByTestId("mock-search-sheet")).toBeTruthy();
      expect(mockPush).not.toHaveBeenCalled();
      // focused before opening, so the sheet hands focus back to it on close
      expect(buttons[1]).toHaveFocus();
    });

    it("on /group-buys the phone pill shows «חיפוש»; its name keeps the full scope", () => {
      // 22/12: beside the city and «סינון», even «חיפוש בקבוצות» was cut at 390px.
      pathnameRef.current = "/group-buys";
      render(<Header />);
      // [desktop, phone], as in the first test of this block.
      const pill = screen.getAllByRole("button", { name: /^חיפוש בקבוצות רכישה/ })[1];
      expect(pill).toHaveTextContent(/^חיפוש$/);
    });

    it('the "/" shortcut opens the search sheet', async () => {
      render(<Header />);
      fireEvent.keyDown(document, { key: "/" });
      expect(await screen.findByTestId("mock-search-sheet")).toBeTruthy();
    });

    it("on /producers the same sheet reuses the listing search commit without navigating", async () => {
      pathnameRef.current = "/producers";
      const onSearch = vi.fn();
      function ListingSearch() {
        useMobileDiscoveryToolbar({ route: "/producers", searchQuery: "גבינה", onSearch });
        return null;
      }
      render(<><Header /><ListingSearch /></>);
      const buttons = screen.getAllByRole("button", { name: "חיפוש בתי עסק וערים · גבינה" });
      for (const b of buttons) {
        expect(b).toHaveAttribute("aria-haspopup", "dialog");
        expect(b).toHaveTextContent("גבינה");
      }
      fireEvent.click(buttons[1]);
      expect(await screen.findByTestId("mock-search-sheet")).toHaveTextContent("גבינה");
      fireEvent.click(screen.getByRole("button", { name: "בדיקת חיפוש מקומי" }));
      expect(onSearch).toHaveBeenCalledExactlyOnceWith("שמן זית");
      expect(screen.queryByTestId("mock-search-sheet")).not.toBeInTheDocument();
      expect(mockPush).not.toHaveBeenCalled();
    });

    it("a navigation closes the sheet, and coming back does not reopen it", async () => {
      pathnameRef.current = "/";
      const { rerender } = render(<Header />);
      // On home the page's own bar opens it (HomeHero); the header's copy is hidden there.
      act(() => { window.dispatchEvent(new CustomEvent("home:open-search", { detail: null })); });
      expect(await screen.findByTestId("mock-search-sheet")).toBeTruthy();
      pathnameRef.current = "/producers";
      rerender(<Header />);
      expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
      pathnameRef.current = "/"; // Back, or the logo
      rerender(<Header />);
      expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
    });

    it('"/" with a modifier, or over another open modal, does nothing', () => {
      render(<Header />);
      fireEvent.keyDown(document, { key: "/", ctrlKey: true });
      fireEvent.keyDown(document, { key: "/", metaKey: true });
      expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
      const other = document.createElement("div");
      other.setAttribute("aria-modal", "true");
      document.body.appendChild(other);
      try {
        fireEvent.keyDown(document, { key: "/" });
        expect(screen.queryByTestId("mock-search-sheet")).toBeNull();
      } finally {
        other.remove();
      }
    });

    it("never pushes the retired /search route", () => {
      pathnameRef.current = "/producers";
      render(<Header />);
      for (const b of screen.getAllByRole("button", { name: "חיפוש בתי עסק וערים" })) fireEvent.click(b);
      fireEvent.keyDown(document, { key: "/" });
      expect(mockPush.mock.calls.flat().some((h) => String(h).startsWith("/search"))).toBe(false);
    });
  });

  describe("navigation (MEH-789/MEH-907 chrome)", () => {
    // Sapir 31/12: «גלו» and «מפה» are back beside the logo (MEH-3080 had
    // taken every page link out on 11/12). The rest stay in the Footer.
    it("has «גלו» and «מפה» beside the logo, and no other page link", () => {
      render(<Header />);
      const row = screen.getByTestId("header-page-links");
      expect(within(row).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]))
        .toEqual([["גלו", "/"], ["מפה", "/map"]]);
      expect(screen.queryAllByRole("link", { name: "אודות" })).toHaveLength(0);
      expect(screen.getByTestId("header-search")).toBeInTheDocument();
    });

    // Sapir 15/12: a phone-only label change shortened the desktop field to
    // «חיפוש». Each width owns its label: the phone pill is short, the
    // desktop field keeps the full words.
    it.each([
      ["/producers", "חיפוש בתי עסק וערים"],
      ["/map", "חיפוש בתי עסק וערים"],
      // Sapir 22/12: a page with its own search says what it searches.
      ["/events", "search.offer_scope.events_label"],
    ])("desktop search keeps the full words on %s; the phone pill stays short", (path, words) => {
      pathnameRef.current = path;
      render(<Header />);
      expect(screen.getByTestId("header-search")).toHaveTextContent(words);
      expect(screen.getByTestId("header-search-mobile")).toHaveTextContent(/^חיפוש$/);
    });

    it.each(["/", "/about", "/login", "/register", "/account", "/producer/dashboard", "/admin"])(
      "uses the same compact phone chrome on %s",
      (path) => {
        pathnameRef.current = path;
        render(<Header />);
        const nav = screen.getByRole("navigation");
        expect(nav).toHaveClass("w-full", "max-w-none");
        expect(nav).not.toHaveClass("shadow-lg", "rounded-full");
        expect(screen.getByTestId("header-home-mobile-symbol")).toHaveClass("lg:hidden");
        expect(screen.getByTestId("header-logo-lockup")).toHaveClass("hidden", "lg:inline-flex");
        // Home draws its own bar (HomeHero); every other page has one, 44px high.
        const phoneSearches = screen.queryAllByTestId("header-search-mobile");
        expect(phoneSearches.map((el) => el.classList.contains("min-h-touch"))).toEqual(["/", "/admin"].includes(path) ? [] : [true]);
      },
    );

    it("on desktop the bar is a three-column grid with the search in the centre column (MEH-3080)", () => {
      const { container } = render(<Header />);
      const nav = container.querySelector("nav");
      expect(nav.className).toContain("md:grid");
      expect(nav.className).toContain("md:grid-cols-[1fr_minmax(0,34rem)_1fr]");
      // Order in the DOM = order on the grid: logo cell, search, account.
      const cells = [...nav.children];
      expect(cells).toHaveLength(3);
      expect(cells[1]).toContainElement(screen.getByTestId("header-search"));
    });

    it("does NOT render a מהשכן link (route removed pre-launch, MEH-598)", () => {
      render(<Header />);
      expect(screen.queryByText("מהשכן")).toBeNull();
      const neighborLinks = screen.queryAllByRole("link").filter((a) =>
        a.getAttribute("href")?.startsWith("/neighbor"),
      );
      expect(neighborLinks).toHaveLength(0);
    });

    it("does NOT render an /events link anywhere in the header", () => {
      render(<Header />);
      const eventLinks = screen.queryAllByRole("link").filter((a) =>
        a.getAttribute("href")?.startsWith("/events"),
      );
      expect(eventLinks).toHaveLength(0);
    });

    it("has NO hamburger drawer (retired by MEH-789 PR-B — BottomNav owns mobile)", () => {
      render(<Header />);
      expect(screen.queryByLabelText("פתיחת התפריט")).toBeNull();
      expect(screen.queryByTestId("icon-hamburger")).toBeNull();
    });
  });

  describe("actions — logged out", () => {
    // MEH-2624: a signed-in visitor saw «כניסה · הרשמה» until /auth/me
    // answered. While auth is loading the links keep their box but are not
    // painted; once it settles with no user they are painted.
    it("keeps the guest links unpainted while auth is loading, painted once it settles", () => {
      authLoadingRef.current = true;
      const { unmount } = render(<Header />);
      const loading = screen.getAllByRole("link", { name: "כניסה" })[0].parentElement;
      expect(loading.className).toContain("[&>*]:invisible");
      unmount();
      authLoadingRef.current = false;
      render(<Header />);
      const settled = screen.getAllByRole("link", { name: "כניסה" })[0].parentElement;
      expect(settled.className).not.toContain("invisible");
    });

    it("shows the כניסה account button", () => {
      render(<Header />);
      const login = screen.getAllByRole("link", { name: "כניסה" });
      expect(login.length).toBeGreaterThan(0);
      // MEH-3026 (F2): signing in from /about returns her to /about.
      expect(login[0].getAttribute("href")).toBe("/login?redirect=%2Fabout");
    });

    it("the login link stays a bare /login on the home page (MEH-3026)", () => {
      pathnameRef.current = "/";
      render(<Header />);
      expect(screen.getAllByRole("link", { name: "כניסה" })[0].getAttribute("href")).toBe("/login");
      pathnameRef.current = "/about";
    });

    it("hides the login link on /login itself (MEH-732)", () => {
      pathnameRef.current = "/login";
      render(<Header />);
      expect(screen.queryByRole("link", { name: "כניסה" })).toBeNull();
    });

    // 13/12 (Sapir: «למה הכניסה וההרשמה הם כפתורים שונים?»): one guest
    // button. MEH-1964's separate «הרשמה» pill is gone; /login leads on to
    // /register.
    it("one guest button: «כניסה» is the quiet beige one (the search button is the filled one), and there is no «הרשמה» link", () => {
      render(<Header />);
      expect(screen.queryByRole("link", { name: "הרשמה" })).toBeNull();
      const login = screen.getByTestId("header-login-link");
      expect(login.className).toContain("quiet-fill");
    });

    it("shows «כניסה» on /register too", () => {
      pathnameRef.current = "/register";
      render(<Header />);
      expect(
        screen.getAllByRole("link", { name: "כניסה" }).length,
      ).toBeGreaterThan(0);
    });

    it("does NOT show an add-business CTA in the header (removed by MEH-907)", () => {
      render(<Header />);
      expect(screen.queryByText("הוסיפו את העסק שלך")).toBeNull();
    });
  });

  describe("avatar dropdown — consumer (MEH-39)", () => {
    beforeEach(() => {
      userRef.current = { id: "u1", name: "דנה", role: "consumer" };
    });

    it("renders the avatar button with the user's first initial", () => {
      render(<Header />);
      const avatarBtn = screen.getByLabelText("תפריט של דנה");
      expect(avatarBtn).toBeInTheDocument();
      // Decorative inside a control named for the person: the letter is drawn, not text.
      expect(avatarBtn.innerHTML).toContain('data-initial="ד"');
    });

    it("keeps the dropdown closed by default", () => {
      render(<Header />);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.queryByText("התנתקות")).toBeNull();
    });

    it("opens the dropdown on avatar click with favorites / settings / logout items", () => {
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של דנה"));
      expect(screen.getByRole("menu")).toBeInTheDocument();
      expect(screen.getByText("מועדפים")).toBeInTheDocument();
      expect(screen.getByText("הגדרות")).toBeInTheDocument();
      expect(screen.getByText("התנתקות")).toBeInTheDocument();
    });

    // MEH-1226: consumers have no public page, so the profile row is dropped.
    // MEH-1310: favorites row is present for EVERY logged-in role and lands
    // on /favorites (shared nav.favorites key with the mobile AccountSheet);
    // order is מועדפים → הגדרות. settings lands on plain /settings.
    it("consumer menu = favorites → settings → logout, links resolve", () => {
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של דנה"));
      expect(screen.queryByText("צפייה בחנות שלכם")).toBeNull();
      const favoritesLink = screen.getByText("מועדפים").closest("a");
      expect(favoritesLink.getAttribute("href")).toBe("/favorites");
      const settingsLink = screen.getByText("הגדרות").closest("a");
      expect(settingsLink.getAttribute("href")).toBe("/settings");
      // favorites sits above settings in the menu
      const menuItems = screen.getAllByRole("menuitem").map((el) => el.textContent);
      expect(menuItems.indexOf("מועדפים")).toBeLessThan(menuItems.indexOf("הגדרות"));
    });

    it("hides producer/admin items for plain consumers", () => {
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של דנה"));
      expect(screen.queryByText("לוח הבקרה שלי")).toBeNull();
      expect(screen.queryByText("ממשק אדמין")).toBeNull();
    });

    it("התנתקות calls auth.logout and closes the dropdown", () => {
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של דנה"));
      fireEvent.click(screen.getByText("התנתקות"));
      expect(mockLogout).toHaveBeenCalled();
      expect(screen.queryByRole("menu")).toBeNull();
    });
  });

  describe("avatar dropdown — role-specific items (MEH-39)", () => {
    // MEH-3024: /producer/<id> is a real 404 until approval, so an unapproved
    // owner's «צפייה בדף» goes to the dashboard preview (same rule as the
    // dashboard header link, MEH-2916).
    it.each(["draft", "pending", undefined])("producer with status %s: «צפייה בדף» → dashboard preview", (status) => {
      userRef.current = { id: "u1", name: "מיה", role: "producer", producer_id: "p-42", producer_status: status };
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של מיה"));
      expect(screen.getByText("צפייה בחנות שלכם").closest("a").getAttribute("href")).toBe(
        "/producer/dashboard/preview",
      );
    });

    // MEH-4503: an organizer has no /producer/{id} page (it is 404); her page
    // is /organizers/{slug}, linked from the dashboard overview. The dashboard
    // tab bar already hides the row for her (MEH-2460); the menu does too.
    it("organizer: no «צפייה בדף» row", () => {
      userRef.current = {
        id: "u1", name: "מיה", role: "producer", producer_id: "p-42",
        producer_status: "approved", producer_kind: "organizer",
      };
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של מיה"));
      expect(screen.getByText("לוח הבקרה שלי")).toBeTruthy();
      expect(screen.queryByText("צפייה בחנות שלכם")).toBeNull();
    });

    // MEH-1226: dashboard leads the producer menu; the profile row points at
    // the PUBLIC business page (/producer/[id], from user.producer_id), not the
    // dashboard or settings. Order: dashboard → profile → settings.
    it("producer: dashboard first, profile → public /producer/[id], settings → /settings", () => {
      userRef.current = { id: "u1", name: "מיה", role: "producer", producer_id: "p-42", producer_status: "approved" };
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של מיה"));
      expect(screen.queryByText("ממשק אדמין")).toBeNull();
      const dashboardLink = screen.getByText("לוח הבקרה שלי").closest("a");
      expect(dashboardLink.getAttribute("href")).toBe("/producer/dashboard");
      const profileLink = screen.getByText("צפייה בחנות שלכם").closest("a");
      expect(profileLink.getAttribute("href")).toBe("/producer/p-42");
      const settingsLink = screen.getByText("הגדרות").closest("a");
      expect(settingsLink.getAttribute("href")).toBe("/settings");
      // MEH-1310: full producer order is dashboard → profile → מועדפים → הגדרות
      const menuItems = screen.getAllByRole("menuitem").map((el) => el.textContent);
      expect(menuItems.indexOf("לוח הבקרה שלי")).toBeLessThan(menuItems.indexOf("צפייה בחנות שלכם"));
      expect(menuItems.indexOf("צפייה בחנות שלכם")).toBeLessThan(menuItems.indexOf("מועדפים"));
      expect(menuItems.indexOf("מועדפים")).toBeLessThan(menuItems.indexOf("הגדרות"));
    });

    it("admin sees ממשק אדמין in the dropdown", () => {
      userRef.current = { id: "u1", name: "אורית", role: "admin" };
      render(<Header />);
      fireEvent.click(screen.getByLabelText("תפריט של אורית"));
      expect(screen.getByText("ממשק אדמין")).toBeInTheDocument();
      expect(screen.queryByText("לוח הבקרה שלי")).toBeNull();
    });
  });

  // MEH-29 active-link tracking, through the locale-stripped pathname
  // (@/i18n/navigation) — this doubles as the MEH-731 regression guard:
  // with a locale-prefixed pathname ("/he"), the "/" item would never match.
  it.each([["/", ["גלו"]], ["/map", ["מפה"]], ["/about", []]])("on %s the current page link is %s", (path, current) => {
    pathnameRef.current = path;
    const { container } = render(<Header />);
    expect([...container.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent)).toEqual(current);
  });

  // MEH-947 three-way pill surface. The surface classes live on the <nav>
  // pill — the <header> is a bare sticky wrapper (the old suite's
  // header-level bg-transparent assertions were the stale part). The header
  // has no scroll listener since MEH-4059; the scroll events fired below are
  // there to show that a scroll changes nothing.
  describe("pill surface (MEH-947 three-way)", () => {

    // MEH-4161: the home pill is solid like inner pages. A backdrop-filter
    // inside the sticky header made iOS Safari drop the pill's content for a
    // few frames on Back while the blur kept painting (WebKit bug 298709).
    it("homepage at rest → solid cream pill, no backdrop blur (MEH-4161)", () => {
      pathnameRef.current = "/";
      const { container } = render(<Header />);
      const nav = container.querySelector("nav");
      expect(nav.className).toMatch(/\bbg-background\b(?!\/)/);
      expect(nav.className).not.toMatch(/backdrop-blur|bg-background\/\d/);
    });

    it("homepage scrolled past 60px → solid cream pill, no backdrop blur (MEH-4161)", () => {
      pathnameRef.current = "/";
      const { container } = render(<Header />);
      setScrollY(120);
      fireEvent.scroll(window);
      const nav = container.querySelector("nav");
      expect(nav.className).toMatch(/\bbg-background\b(?!\/)/);
      expect(nav.className).not.toMatch(/backdrop-blur|bg-background\/\d/);
    });

    // MEH-4059 (06/12): the sticky SHELL (the <header>, not the pill) is one
    // cream band on every page and at every scroll position. Before, the home
    // page's band was transparent under 60px and a scroll listener switched
    // it: the hero's top edge jumped at 60px, and after Back the band went
    // missing until the browser's scroll event arrived (Sapir's iPhone, 06/12).
    it.each([0, 30, 59, 60, 500, 2119])("homepage shell at scrollY %i → cream band (MEH-4059)", (y) => {
      pathnameRef.current = "/";
      setScrollY(y);
      const { container } = render(<Header />);
      fireEvent.scroll(window);
      expect(container.querySelector("header").className).toMatch(/(^|\s)bg-background(\s|$)/);
      setScrollY(0);
    });

    // What the header looks like must not wait for JS to see a scroll: it
    // registers no scroll listener at all, on the home page or elsewhere.
    it.each(["/", "/about"])("registers no scroll listener on %s (MEH-4059)", (path) => {
      pathnameRef.current = path;
      const add = vi.spyOn(window, "addEventListener");
      const addDoc = vi.spyOn(document, "addEventListener");
      try {
        render(<Header />);
        const scrollListeners = [...add.mock.calls, ...addDoc.mock.calls].filter(([type]) => type === "scroll");
        expect(scrollListeners).toEqual([]);
      } finally {
        add.mockRestore();
        addDoc.mockRestore();
      }
    });

    it("inner page shell → solid cream band at rest (MEH-1195)", () => {
      pathnameRef.current = "/about";
      const { container } = render(<Header />);
      expect(container.querySelector("header").className).toMatch(/\bbg-background\b/);
    });

    it("inner pages → SOLID cream pill, no translucent glass (MEH-947)", () => {
      pathnameRef.current = "/about";
      const { container } = render(<Header />);
      const nav = container.querySelector("nav");
      expect(nav.className).not.toMatch(/bg-background\/(60|85)/);
      expect(nav.className).toMatch(/bg-background\b/);
      expect(nav.className).not.toMatch(/backdrop-blur/);
    });
  });
});

// MEH-1072 fixed the bar's geometry at every scroll position. MEH-3200 (Sapir
// 12/12): the phone pill is gone — a flat, edge-to-edge bar (its hairline
// went on 28/12, to match the bottom bar; the 1px stays, clear), the five-seed mark at the start (Airbnb / Wolt / Etsy / Amazon on a
// phone). MEH-3080: the bar's shell ([data-chrome-track]) holds the 16px
// gutter; the row inside carries the area, search and filter.
describe("Header phone bar (MEH-3200, MEH-3080)", () => {
  beforeEach(() => {
    userRef.current = null;
    pathnameRef.current = "/login";
    setScrollY(0);
  });

  it("is a flat edge-to-edge bar: no rounded pill, no shadow, no 92vw cap, no line drawn under it", () => {
    const { container } = render(<Header />);
    const nav = screen.getByRole("navigation");
    const chrome = container.querySelector("[data-chrome-track]");
    const cls = nav.className.split(/\s+/);
    for (const gone of ["rounded-full", "shadow-lg", "max-w-[92vw]", "border", "md:rounded-none", "md:shadow-none"]) {
      expect(cls).not.toContain(gone);
    }
    expect(cls).toEqual(expect.arrayContaining(["w-full", "max-w-none", "gap-[8px]", "md:bg-background"]));
    // The page's own 16px gutter and the clear 1px are on the shell, phone only.
    expect(chrome).toHaveClass("px-[16px]", "py-2", "border-b", "border-transparent", "md:border-b-0");
    expect(cls).not.toContain("px-6");
    expect(cls).not.toContain("gap-8");
  });

  it("geometry does not change on scroll (MEH-1072 invariant)", () => {
    const { container } = render(<Header />);
    const before = container.querySelector("nav").className;
    setScrollY(120);
    fireEvent.scroll(window);
    expect(container.querySelector("nav").className).toBe(before);
    expect(container.querySelector("nav").innerHTML).not.toMatch(/gap-11|gap-14|px-11/);
  });

  it("logo: the seed mark alone on a phone and a tablet, the full lockup from lg (one link, one name)", () => {
    const { container } = render(<Header />);
    const link = screen.getByRole("link", { name: "מהמקור, דף הבית" });
    const mark = within(link).getByTestId("header-home-mobile-symbol");
    const lockup = within(link).getByTestId("header-logo-lockup");
    expect(mark.className.split(/\s+/)).toContain("lg:hidden");
    expect(lockup.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:inline-flex"]));
    // The mark is the logo, never recoloured: light set + on-dark set, one per theme.
    const svgs = mark.querySelectorAll("svg[data-seed-mark]");
    expect([...svgs].map((el) => el.getAttribute("data-seed-mark"))).toEqual(["light", "dark"]);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("width", "32");
    }
    // The 44px tap target stays on the link.
    expect(link.className).toContain("min-h-touch");
    // One logo; «גלו» beside it leads home too (Sapir 31/12).
    expect(container.querySelectorAll('a[href="/"] [data-testid="header-logo-lockup"]')).toHaveLength(1);
  });

  it("phone search fills the rest of the bar", () => {
    render(<Header />);
    const search = screen.getByTestId("header-search-mobile");
    expect(search.className.split(/\s+/)).toContain("flex-1");
    // MEH-3080: the search sits in the phone cluster (area · search · filter),
    // which is the part hidden from md, not the button itself.
    expect(search.closest('[class~="md:hidden"]')).not.toBeNull();
  });

  it("on a phone the header has the cart only where there is no bottom bar (MEH-4821)", () => {
    const { unmount } = render(<Header />);
    expect(screen.getByTestId("header-cart-link")).toHaveClass("max-md:hidden");
    unmount();
    pathnameRef.current = "/some-farm";
    render(<Header />);
    expect(screen.getByTestId("header-cart-link")).not.toHaveClass("max-md:hidden");
  });

  // The owner's dashboard has no shopper's cart at any width (Sapir 02/01/2027); the admin has one, hidden on a phone.
  it.each([["/producer/dashboard", []], ["/producer/dashboard/products", []], ["/admin", [true]], ["/admin/producers", [true]]])(
    "%s on a phone: the account in the header, not a cart (MEH-4821)",
    async (path, cartsHiddenOnPhone) => {
      pathnameRef.current = path;
      userRef.current = { id: "u-1", name: "דנה כהן", role: "producer", producer_id: "p-1" };
      render(<Header />);
      const carts = screen.queryAllByTestId("header-cart-link");
      expect(carts.map((cart) => cart.classList.contains("max-md:hidden"))).toEqual(cartsHiddenOnPhone);
      const account = screen.getByTestId("header-account-button");
      expect(account).toHaveClass("md:hidden");
      expect(account).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(account);
      expect(account).toHaveAttribute("aria-expanded", "true");
      const sheet = await screen.findByRole("dialog");
      // Inside the sticky header the cookie banner would cover its last rows.
      expect(screen.getByRole("banner")).not.toContainElement(sheet);
    },
  );

  it("the dashboard has the way to the site, a logo that stays in it and none of the shopper's links", () => {
    pathnameRef.current = "/producer/dashboard/orders";
    userRef.current = { id: "u-1", name: "דנה כהן", role: "producer", producer_id: "p-1" };
    render(<Header />);
    expect(screen.getByTestId("header-side-switch")).toHaveAttribute("href", "/");
    expect(screen.queryByTestId("header-page-links")).toBeNull();
    expect(screen.getByRole("link", { name: "nav.brand_dashboard_aria" })).toHaveAttribute("href", "/producer/dashboard");
  });

  it("on the site only an owner has the way to the dashboard", () => {
    pathnameRef.current = "/producers";
    for (const [role, hrefs] of [["producer", ["/producer/dashboard"]], ["user", []], ["admin", []]]) {
      userRef.current = { id: "u-1", name: "דנה כהן", role, producer_id: role === "producer" ? "p-1" : null };
      const view = render(<Header />);
      const links = screen.queryAllByTestId("header-side-switch");
      expect(links.map((link) => link.getAttribute("href")), role).toEqual(hrefs);
      expect(screen.getByRole("link", { name: "מהמקור, דף הבית" })).toHaveAttribute("href", "/");
      view.unmount();
    }
  });

  it("between a phone and one bar the switch is the menu's first button; in the dashboard it is a plain row", () => {
    userRef.current = { id: "u-1", name: "דנה כהן", role: "producer", producer_id: "p-1", producer_status: "approved" };
    for (const [path, button] of [["/producers", true], ["/producer/dashboard", false]]) {
      pathnameRef.current = path;
      const view = render(<Header />);
      fireEvent.click(screen.getAllByRole("button", { name: /דנה כהן/ }).find((el) => el.getAttribute("aria-haspopup") === "menu"));
      const first = screen.getAllByRole("menuitem")[0];
      expect(first, path).toHaveAttribute("href", "/producer/dashboard");
      expect(first.className.includes("quiet-fill"), path).toBe(button);
      view.unmount();
    }
  });

  it("the map and the favourites, with no corner button, keep the assistant's button on a computer", () => {
    for (const path of ["/map", "/favorites"]) {
      pathnameRef.current = path;
      const view = render(<Header />);
      expect(screen.getByTestId("header-assistant"), path).not.toHaveClass("md:hidden");
      view.unmount();
    }
  });

  // At every width since 29/12/2026 (Sapir: one place on the whole site); it was
  // here on a phone alone and floated in the corner on a computer.
  it("the assistant's button is in the top bar at every width, and not in the owner's or admin's screens (MEH-4821)", () => {
    const { unmount } = render(<Header />);
    const button = screen.getByTestId("header-assistant");
    expect(button.className).not.toMatch(/(?:^|\s)(?:max-)?(?:sm|md|lg|xl):hidden\b/);
    expect(button).toHaveAccessibleName(/launcher_word/);
    unmount();
    for (const path of ["/producer/dashboard", "/producer/dashboard/products", "/admin", "/admin/producers"]) {
      pathnameRef.current = path;
      const view = render(<Header />);
      expect(screen.queryByTestId("header-assistant"), path).toBeNull();
      view.unmount();
    }
  });

  it("keeps the account's place while the session is read (MEH-4821)", () => {
    pathnameRef.current = "/producer/dashboard/products";
    userRef.current = null;
    authLoadingRef.current = true;
    render(<Header />);
    expect(screen.getByTestId("header-account-slot")).toHaveClass("size-touch", "md:hidden");
  });

  it("no account button on a page with a bottom bar, nor for a guest (MEH-4821)", () => {
    userRef.current = { id: "u-1", name: "דנה כהן", role: "producer", producer_id: "p-1" };
    const { unmount } = render(<Header />);
    expect(screen.queryByTestId("header-account-button")).toBeNull();
    unmount();
    pathnameRef.current = "/producer/dashboard";
    userRef.current = null;
    render(<Header />);
    expect(screen.queryByTestId("header-account-button")).toBeNull();
  });

  it("the cart comes after the search, last in the row (Sapir 14/12, again 22/12)", () => {
    render(<Header />);
    const search = screen.getByTestId("header-search-mobile");
    const cart = screen.getByTestId("header-cart-link");
    expect(search.compareDocumentPosition(cart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
