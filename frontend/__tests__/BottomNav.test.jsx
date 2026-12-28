import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, within, fireEvent, act } from "@testing-library/react";
import BottomNav from "@/components/BottomNav";
import { offerListMap } from "@/lib/card-view";

const pathnameRef = { current: "/" };
// MEH-729: BottomNav reads usePathname from the next-intl wrapper
// `@/i18n/navigation`, not `next/navigation`. Mocking the wrapper directly
// avoids loading next-intl's createNavigation (which fails to resolve
// `next/navigation` under the vitest ESM resolver).
vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  usePathname: () => pathnameRef.current,
  // MEH-3628: BottomNav prefetches a tab on touch through useRouter.
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
}));

const userRef = { current: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: vi.fn() }),
}));

// MEH-471: BottomNav reads useTranslations() from next-intl directly.
// MEH-789: 4 destinations (discover/map/about + account sheet) — labels
// updated from the old 3-tab discover/map/profile nav.
vi.mock("next-intl", () => ({
  useTranslations: () => (key) =>
    ({
      "nav.discover": "גלו",
      "nav.map": "מפה",
      "nav.about": "אודות",
      "nav.events": "אירועים",
      "nav.opportunities": "הזדמנויות",
      "nav.account": "חשבון",
      "nav.mobile_label": "ניווט מובייל",
      "account.menu.aria": "תפריט חשבון",
    }[key] || key),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// The bar draws House for «גלו»; the hub tabs have their own + User for the logged-out account tab.
vi.mock("@phosphor-icons/react", () => ({
  House: (props) => <span data-testid="icon-house" {...props} />,
  Flower: (props) => <span data-testid="icon-flower" {...props} />,
  CalendarBlank: (props) => <span data-testid="icon-calendar" {...props} />,
  UsersThree: (props) => <span data-testid="icon-group-buy" {...props} />,
  ShoppingBag: (props) => <span data-testid="icon-cart" {...props} />, ShoppingCartSimple: (props) => <span data-testid="icon-cart" {...props} />,
  MapTrifold: (props) => <span data-testid="icon-map" {...props} />,
  ShoppingBagOpen: (props) => <span data-testid="icon-rescue-bag" {...props} />,
  Tag: (props) => <span data-testid="icon-opportunities" {...props} />,
  User: (props) => <span data-testid="icon-user" {...props} />,
}));

// MEH-2965: the third slot is «אירועים» → /events while events or
// experiences have supply, and «אודות» otherwise. MEH-3125: group buys and
// rescue bags open a separate «הזדמנויות» tab. One ref per hook so a
// case can say WHICH type cleared the gate.
const gates = { events: false, experiences: false, groupBuys: false, rescue: false };
vi.mock("@/lib/use-events-nav-gate", () => ({ useEventsNavGate: () => gates.events, useEventsNavGateState: () => ({ visible: !!(gates.events), settled: true }) }));
vi.mock("@/lib/use-experiences-nav-gate", () => ({
  useExperiencesNavGate: () => gates.experiences,
  useExperiencesNavGateState: () => ({ visible: !!(gates.experiences), settled: true }),
}));
vi.mock("@/lib/use-hub-nav-gate", () => ({ useHubNavGate: (hub) => gates[hub] ?? false, useHubNavGateState: (hub) => ({ visible: !!(gates[hub] ?? false), settled: true }) }));

// The account tab toggles AccountSheet — stub it so this suite stays scoped to
// BottomNav's own structure (the sheet has its own focus/close tests).
vi.mock("@/components/AccountSheet", () => ({
  default: ({ open }) => (open ? <div data-testid="account-sheet" /> : null),
}));

// MEH-4821: the cart is a link of its own after the tabs (its cases are in
// BottomNavCart.test.jsx); these cases are about the tabs.
const tabLinks = () => screen.getAllByRole("link").filter((a) => a.getAttribute("href") !== "/cart");

describe("BottomNav", () => {
  beforeEach(() => {
    pathnameRef.current = "/";
    userRef.current = null;
    for (const key of Object.keys(gates)) gates[key] = false;
  });

  // Sapir 28/12: with nothing to show in either group the map takes their place;
  // the account is a button (it toggles the sheet).
  it("renders Discover and the map when the hubs have no supply", () => {
    render(<BottomNav />);
    expect(tabLinks().map((a) => a.textContent)).toEqual(["גלו", "מפה"]);
  });

  it("over a list the map tab opens that list's businesses, and is current on the map", () => {
    const { rerender } = render(<BottomNav />);
    const map = () => screen.getByRole("link", { name: "מפה" });
    expect(map()).toHaveAttribute("href", "/map");
    let undo;
    act(() => { undo = offerListMap("/map?category=bread"); });
    expect(map()).toHaveAttribute("href", "/map?category=bread");
    expect(map()).not.toHaveAttribute("aria-current");
    act(() => undo());
    pathnameRef.current = "/map";
    rerender(<BottomNav />);
    expect(map()).toHaveAttribute("href", "/map");
    expect(map()).toHaveAttribute("aria-current", "page");
  });

  it("a list's floating map button is off on a phone only while the bar has the map", () => {
    const css = () => document.querySelector("style[data-flat-bottom-nav]").textContent;
    const { rerender } = render(<BottomNav />);
    expect(css()).toMatch(/^@media \(max-width: 767\.98px\)\{.*a\[data-floating-map\]\{display:none\}\}$/);
    gates.rescue = true;
    rerender(<BottomNav />);
    expect(css()).not.toContain("data-floating-map");
  });

  it("keeps About out of the main tab bar", () => {
    render(<BottomNav />);
    const hrefs = tabLinks().map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/map"]);
  });

  // MEH-2965 (Sapir 12/11) reverses the events half of this case: with no
  // supply the pill still carries no /events link, and it never carries
  // /favorites.
  it("with nothing to show: no events link, and never a favorites link", () => {
    render(<BottomNav />);
    const hrefs = tabLinks().map((a) => a.getAttribute("href"));
    expect(hrefs).not.toContain("/events");
    expect(hrefs).not.toContain("/favorites");
  });

  // MEH-2965 / MEH-3125: each hook clears ITS group's gate on its own. Events
  // and experiences put «אירועים» in the third slot in place of «אודות»;
  // group buys and rescue bags add «הזדמנויות» as a tab of its own and leave
  // «אודות» where it is.
  it.each([
    ["events", "/events"],
    ["experiences", "/experiences"],
  ])("%s alone puts «אירועים» → %s in the third slot, in place of «אודות»", (hub, href) => {
    gates[hub] = true;
    render(<BottomNav />);
    const links = tabLinks();
    expect(links.map((a) => a.textContent)).toEqual(["גלו", "אירועים"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", href]);
    expect(screen.getAllByTestId("icon-calendar")).toHaveLength(2);
    expect(screen.queryByTestId("icon-flower")).toBeNull();
    expect(screen.queryByTestId("icon-opportunities")).toBeNull();
  });

  it.each([
    ["groupBuys", "/group-buys"],
    ["rescue", "/rescue"],
  ])("%s alone adds «הזדמנויות» → %s without reserving a slot for About", (hub, href) => {
    gates[hub] = true;
    render(<BottomNav />);
    const links = tabLinks();
    expect(links.map((a) => a.textContent)).toEqual(["גלו", "הזדמנויות"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", href]);
    expect(screen.getAllByTestId(hub === "groupBuys" ? "icon-group-buy" : "icon-rescue-bag")).toHaveLength(2);
    expect(screen.queryByTestId("icon-calendar")).toBeNull();
  });

  it("keeps one Opportunities tab and a neutral icon when both destinations are available", () => {
    gates.rescue = true;
    gates.groupBuys = true;
    render(<BottomNav />);
    expect(screen.getAllByRole("link", { name: "הזדמנויות" })).toHaveLength(1);
    expect(screen.getAllByTestId("icon-opportunities")).toHaveLength(2);
    expect(screen.queryByTestId("icon-rescue-bag")).toBeNull();
  });

  // Sapir 27/12: each group keeps its own tab. Five places are the cap
  // (Apple, Material), the cart and the account included.
  it("both groups in supply: a tab each, and the bar holds five places with the cart", () => {
    gates.events = true;
    gates.rescue = true;
    render(<BottomNav />);
    const links = tabLinks();
    expect(links.map((a) => a.textContent)).toEqual(["גלו", "אירועים", "הזדמנויות"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", "/events", "/rescue"]);
    const nav = within(screen.getByTestId("bottom-nav"));
    expect(nav.getAllByRole("link").length + nav.getAllByRole("button").length).toBe(5);
  });

  // The gates start closed and open in an effect, so on a real page the slot
  // swaps AFTER mount. Same pathname, same slot index, different tenant.
  it("adds the available hub after mount without making About active", () => {
    pathnameRef.current = "/about";
    const { rerender } = render(<BottomNav />);
    const current = () =>
      tabLinks().filter((a) => a.getAttribute("aria-current") === "page")
        .map((a) => a.getAttribute("href"));
    expect(current()).toEqual([]);

    gates.experiences = true;
    rerender(<BottomNav />);
    expect(tabLinks().map((a) => a.textContent)).toEqual(["גלו", "אירועים"]);
    // «אודות» left the pill, so on /about nothing is current any more.
    expect(current()).toEqual([]);

    gates.experiences = false;
    rerender(<BottomNav />);
    expect(tabLinks().map((a) => a.textContent)).toEqual(["גלו", "מפה"]);
    expect(current()).toEqual([]);
  });

  // MEH-2975: within a group, tab order decides — the first one with supply
  // wins. MEH-3125: and never across groups.
  it.each([
    [["events", "rescue"], ["/", "/events", "/rescue"]],
    [["experiences", "groupBuys", "rescue"], ["/", "/experiences", "/group-buys"]],
    [["groupBuys", "rescue"], ["/", "/group-buys"]],
  ])("with %j open the tabs land on %j", (open, hrefs) => {
    for (const hub of open) gates[hub] = true;
    render(<BottomNav />);
    expect(tabLinks().map((a) => a.getAttribute("href"))).toEqual(hrefs);
  });

  // MEH-3125: each tab is current on its OWN group's routes only. Before, on
  // /rescue the calendar tab «אירועים» lit up (MEH-3125's "why").
  const currentHrefs = () =>
    screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page")
      .map((a) => a.getAttribute("href"));

  it.each(["/events", "/events/12", "/experiences"])("«אירועים» is the current tab on %s", (path) => {
    gates.events = true;
    gates.groupBuys = true;
    pathnameRef.current = path;
    render(<BottomNav />);
    expect(currentHrefs()).toEqual(["/events"]);
  });

  it.each(["/group-buys", "/group-buys/7", "/rescue", "/rescue/3"])(
    "«הזדמנויות» is the current tab on %s",
    (path) => {
      gates.rescue = true;
      pathnameRef.current = path;
      render(<BottomNav />);
      expect(currentHrefs()).toEqual(["/rescue"]);
    },
  );

  it.each([["/events", "/events"], ["/group-buys/7", "/rescue"], ["/rescue", "/rescue"]])(
    "both groups in supply: on %s only the tab of its own group is current",
    (path, tab) => {
      gates.events = true;
      gates.rescue = true;
      pathnameRef.current = path;
      render(<BottomNav />);
      expect(currentHrefs()).toEqual([tab]);
    },
  );

  // Control for the case above: off the hub the tab is not current. (A path
  // that merely shares a prefix, like /eventsx, is a business slug and renders
  // no pill at all, so it cannot be the control here.)
  it.each(["/favorites", "/about"])("no tab is current on %s", (path) => {
    gates.events = true;
    pathnameRef.current = path;
    render(<BottomNav />);
    const current = tabLinks().filter((a) => a.getAttribute("aria-current") === "page");
    expect(current).toEqual([]);
  });

  // MEH-4059 (Sapir 06/12): the pill is one size with its labels shown at
  // every scroll position. MEH-1014 minimized it on a scroll down (h-12, the
  // labels collapsed), which on her iPhone read as the tab bar losing its
  // labels. Frames run from a queue, as in a browser.
  it("keeps its size and its labels after a long scroll down (MEH-4059)", () => {
    const frames = new Map();
    let id = 0;
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      id += 1;
      frames.set(id, cb);
      return id;
    });
    const caf = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((n) => frames.delete(n));
    const flush = () =>
      act(() => {
        const due = [...frames.values()];
        frames.clear();
        due.forEach((cb) => cb(performance.now()));
      });
    try {
      Object.defineProperty(window, "scrollY", { value: 0, writable: true, configurable: true });
      // jsdom lays nothing out: give the page room to scroll.
      Object.defineProperty(document.documentElement, "scrollHeight", { value: 5000, configurable: true });
      render(
        <StrictMode>
          <BottomNav />
        </StrictMode>,
      );
      flush();
      const nav = screen.getByTestId("bottom-nav");
      const before = { nav: nav.className, label: screen.getByText("גלו").parentElement.className };
      for (const y of [200, 400, 600]) {
        window.scrollY = y;
        window.dispatchEvent(new Event("scroll"));
        flush();
      }
      expect(nav.className).toBe(before.nav);
      expect(nav.className).toMatch(/(^|\s)h-\[3\.75rem\](\s|$)/);
      const labelWrap = screen.getByText("גלו").parentElement;
      expect(labelWrap.className).toBe(before.label);
      // MEH-4059: the label is shown, not screen-reader-only.
      expect(labelWrap).not.toHaveClass("sr-only");
      expect(screen.getByRole("link", { name: "גלו" })).toBeInTheDocument();
      expect(labelWrap.className).not.toMatch(/opacity-0|max-h-0/);
    } finally {
      raf.mockRestore();
      caf.mockRestore();
      window.scrollY = 0;
      delete document.documentElement.scrollHeight;
    }
  });

  it("registers no scroll listener (MEH-4059)", () => {
    const add = vi.spyOn(window, "addEventListener");
    const addDoc = vi.spyOn(document, "addEventListener");
    try {
      render(<BottomNav />);
      const scrollListeners = [...add.mock.calls, ...addDoc.mock.calls].filter(([type]) => type === "scroll");
      expect(scrollListeners).toEqual([]);
    } finally {
      add.mockRestore();
      addDoc.mockRestore();
    }
  });

  // MEH-1202: on the public producer detail page the StickyContactBar is the
  // single bottom chrome layer — BottomNav gates itself off so mobile shows one
  // bottom bar, not two.
  it("renders null on /producer/[id] (StickyContactBar is the sole bottom bar)", () => {
    pathnameRef.current = "/producer/123";
    const { container } = render(<BottomNav />);
    expect(container).toBeEmptyDOMElement();
  });

  // MEH-2431 (reverses the MEH-1202 carve-out above): the owner dashboard has
  // its own tab nav; the consumer pill floated over its lists at 375.
  it.each(["/producer/dashboard", "/producer/dashboard/edit", "/producer/dashboard/events/new"])(
    "renders no nav on the owner dashboard subtree (%s)",
    (path) => {
      pathnameRef.current = path;
      const { container } = render(<BottomNav />);
      // MEH-3818: only the no-pill clearance <style>; no element is shown.
      expect(container.querySelector(":not(style)")).toBeNull();
      expect(container.querySelectorAll("style[data-no-bottom-chrome]")).toHaveLength(1);
    },
  );

  // MEH-2927 (pilot B3c): the registration flow is a form with one primary
  // action at the end of it, and the pill is fixed chrome over that action.
  // Measured at the iPhone VISUAL viewport, not the device height: at 375x667
  // only 1px of the 48px «מתחילים» button was visible and unobstructed, and
  // at 390x664 only 16px. Sapir's call (11/11) is to take the nav off the
  // whole flow rather than lift the button over it.
  it.each([
    "/register",
    "/register/producer",
    "/register/organizer",
  ])("renders no nav on the registration flow (%s)", (path) => {
    pathnameRef.current = path;
    const { container } = render(<BottomNav />);
    expect(container.querySelector(":not(style)")).toBeNull();
    expect(container.querySelectorAll("style[data-no-bottom-chrome]")).toHaveLength(1);
  });

  // The private preview draws the business page's own contact bar at the bottom.
  it.each(["/v/abc123def456", "/draft-preview/a.b.c"])("draws nothing over the contact bar on %s", (path) => {
    pathnameRef.current = path;
    const { container } = render(<BottomNav />);
    expect(container).toBeEmptyDOMElement();
  });

  // Controls: consumer routes keep the nav, so a gate that hides it
  // everywhere cannot pass.
  // `/producer/dashboardx/foo` only shares the prefix: it is neither the
  // dashboard nor a producer leaf, so a bare startsWith("/producer/dashboard")
  // would hide the nav there by mistake. `/registerx/foo` is the same trap for
  // the MEH-2927 gate above.
  it.each(["/", "/map", "/favorites", "/producer/dashboardx/foo", "/registerx/foo"])("still renders on %s", (path) => {
    pathnameRef.current = path;
    render(<BottomNav />);
    // No supply in this case, so «מפה» stands beside «גלו».
    expect(tabLinks().map((a) => a.getAttribute("href"))).toEqual(["/", "/map"]);
  });

  it("account tab is a dialog-toggle button, not a route", () => {
    render(<BottomNav />);
    const account = screen.getByRole("button");
    expect(account).toHaveAttribute("aria-haspopup", "dialog");
    expect(account).toHaveAttribute("aria-expanded", "false");
    // It is not one of the navigation links.
    const hrefs = tabLinks().map((a) => a.getAttribute("href"));
    expect(hrefs).not.toContain("/account");
  });

  it("clicking the account tab opens the account sheet", () => {
    render(<BottomNav />);
    expect(screen.queryByTestId("account-sheet")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("button")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("account-sheet")).toBeInTheDocument();
  });

  it("marks the active tab with aria-current and the brand green", () => {
    render(<BottomNav />);
    const active = screen.getByRole("link", { name: /גלו/ });
    expect(active).toHaveClass("text-primary");
    expect(active).toHaveAttribute("aria-current", "page");
  });

  it("slides one persistent indicator while glyphs keep their geometry", () => {
    gates.events = true;
    pathnameRef.current = "/events";
    const { rerender } = render(<BottomNav />);
    const events = screen.getByRole("link", { name: /אירועים/ });
    const home = screen.getByRole("link", { name: /גלו/ });
    const icon = events.querySelector("[data-bottom-nav-route-icon]");
    const outline = icon.querySelector("[data-nav-outline]");
    const fill = icon.querySelector("[data-nav-fill]");
    expect(outline).toHaveClass("opacity-0", "motion-safe:transition-opacity");
    expect(fill).toHaveClass("opacity-100", "motion-safe:transition-opacity");
    const nav = screen.getByTestId("bottom-nav");
    const indicator = nav.querySelector("[data-bottom-nav-indicator]");
    expect(nav.querySelectorAll("[data-bottom-nav-indicator]")).toHaveLength(1);
    expect(indicator).toHaveClass("motion-safe:transition-transform");
    expect(indicator.style.insetInlineStart).toBe("");
    expect(indicator).toHaveAttribute("data-selected-index", "1");
    expect(icon.getAttribute("class")).not.toMatch(/animate|scale|transform/);
    pathnameRef.current = "/";
    rerender(<BottomNav />);
    expect(events.querySelector("[data-bottom-nav-route-icon]")).toBe(icon);
    expect(nav.querySelector("[data-bottom-nav-indicator]")).toBe(indicator);
    expect(indicator).toHaveAttribute("data-selected-index", "0");
    expect(icon.querySelector("[data-nav-outline]")).toBe(outline);
    expect(icon.querySelector("[data-nav-fill]")).toBe(fill);
    expect(outline).toHaveClass("opacity-100");
    expect(fill).toHaveClass("opacity-0");
    expect(events).not.toHaveAttribute("aria-current");
    expect(home).toHaveAttribute("aria-current", "page");
  });

  it("targets the account affordance without changing the route selection", () => {
    gates.events = true;
    gates.groupBuys = true;
    render(<BottomNav />);
    const indicator = screen.getByTestId("bottom-nav").querySelector("[data-bottom-nav-indicator]");
    fireEvent.click(screen.getByRole("button"));
    expect(indicator).toHaveAttribute("data-selected-index", "3");
    expect(screen.getByRole("link", { name: /גלו/ })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button"));
    expect(indicator).toHaveAttribute("data-selected-index", "0");
  });

  it("does not point at a route when none is current", () => {
    pathnameRef.current = "/producers";
    render(<BottomNav />);
    expect(screen.getByTestId("bottom-nav").querySelector("[data-bottom-nav-indicator]")).toBeNull();
  });

  it("shows the user's initial on the account tab when logged in", () => {
    userRef.current = { id: "u1", name: "דנה" };
    render(<BottomNav />);
    // Avatar initial replaces the User glyph. MEH-3539: drawn by CSS from
    // data-initial (not a text node), so axe's label-content-name-mismatch passes.
    expect(screen.getByRole("button").querySelector("[data-initial]")).toHaveAttribute("data-initial", "ד");
    expect(screen.getByRole("button")).toHaveAttribute("aria-haspopup", "dialog");
  });

  // MEH-3539: axe label-content-name-mismatch counts every text node in the
  // control; the aria-label «תפריט — נועה לביא» contains «נועה» but not «נ» + «נועה».
  it("signed in: the account button's only text is the first name; the avatar letter is not text", () => {
    userRef.current = { id: "u1", name: "נועה לביא" };
    render(<BottomNav />);
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("נועה");
    const avatar = button.querySelector("[data-avatar]");
    expect(avatar.getAttribute("aria-hidden")).toBe("true");
    expect(avatar.querySelector("[data-initial]").getAttribute("data-initial")).toBe("נ");
  });

  // MEH-991 (NAV-14): logged-in label is the user's first name, not "חשבון".
  it("shows the user's first name as the account label when logged in", () => {
    userRef.current = { id: "u1", name: "דנה כהן" };
    render(<BottomNav />);
    expect(screen.getByText("דנה")).toBeInTheDocument();
    expect(screen.queryByText("חשבון")).not.toBeInTheDocument();
  });

  it("shows 'חשבון' as the account label when logged out", () => {
    userRef.current = null;
    render(<BottomNav />);
    expect(screen.getByText("חשבון")).toBeInTheDocument();
  });
});

// MEH-2490: on routes with no bottom layer at all the pill's clearance var is
// the safe area alone. Removing it (the old behaviour) let globals.css
// --bottom-inset fall back to the expanded-pill value: ~80px of dead padding.
describe("bottom clearance on routes without a pill (MEH-2490)", () => {
  const clearance = () =>
    document.documentElement.style.getPropertyValue("--bottom-nav-clearance");

  beforeEach(() => {
    userRef.current = null;
    document.documentElement.style.removeProperty("--bottom-nav-clearance");
  });

  it.each([
    "/producer/dashboard",
    "/producer/dashboard/group-buys",
    "/admin",
    "/admin/reviews",
    // MEH-2927: the registration flow joins the no-pill set, so it must also
    // publish the no-pill clearance. A gate that hides the pill without
    // publishing leaves every consumer of --bottom-nav-clearance reserving
    // 72px for a bar that is not there.
    "/register",
    "/register/producer",
  ])(
    "%s publishes the safe area + gutter, not the pill fallback",
    (path) => {
      pathnameRef.current = path;
      const { container } = render(<BottomNav />);
      // The render gate and the publish share one predicate: no pill AND the
      // no-pill clearance, on the same path, so the two cannot drift apart.
      // MEH-3818: nothing visible; only the no-pill clearance rule.
      expect(container.querySelector(":not(style)")).toBeNull();
      expect(container.querySelectorAll("style[data-no-bottom-chrome]")).toHaveLength(1);
      expect(clearance()).toBe("calc(env(safe-area-inset-bottom, 0px) + 12px)");
    },
  );

  // MEH-3818: the clearance must be right in the SERVER HTML, before any effect
  // runs, or the cookie banner paints 60px too high and drops on hydration.
  it.each(["/admin", "/producer/dashboard", "/register"])(
    "%s carries the no-pill clearance in its server HTML",
    (path) => {
      pathnameRef.current = path;
      // eslint-disable-next-line testing-library/render-result-naming-convention -- renderToString gives a string, not a render result
      const html = renderToString(<BottomNav />);
      expect(html).toContain("--bottom-nav-clearance:calc(env(safe-area-inset-bottom, 0px) + 12px)");
    },
  );

  // The server HTML carries the room the floating bar takes, its own height and
  // the space under it, so nothing moves when the measured value lands (MEH-3820).
  it("a consumer page's server HTML carries the bar's room, on phones only", () => {
    pathnameRef.current = "/";
    // eslint-disable-next-line testing-library/render-result-naming-convention -- renderToString gives a string, not a render result
    const html = renderToString(<BottomNav />);
    expect(html).toContain("@media (max-width: 767.98px){:root{--bottom-nav-clearance:calc(4.5rem + env(safe-area-inset-bottom, 0px))}");
    // …and the bar is 3.75rem of it.
    expect(html).toMatch(/data-testid="bottom-nav"[^>]*class="[^"]*\bh-\[3\.75rem\]/);
  });

  // The StickyContactBar sits at the bottom of a business page; the fallback is
  // what keeps content clear of it, so that gate must NOT publish anything.
  it("a business page leaves the var unset", () => {
    pathnameRef.current = "/producer/123";
    render(<BottomNav />);
    expect(clearance()).toBe("");
  });

  it("leaving the dashboard drops the override", () => {
    pathnameRef.current = "/producer/dashboard";
    const { unmount } = render(<BottomNav />);
    unmount();
    expect(clearance()).toBe("");
  });
});
