import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, within, fireEvent, act } from "@testing-library/react";
import BottomNav from "@/components/BottomNav";
import { fingerPlace } from "@/lib/use-bar-mark";
import { offerListMap } from "@/lib/card-view";

const pathnameRef = { current: "/" };
// MEH-729: BottomNav reads usePathname from the next-intl wrapper
// `@/i18n/navigation`, not `next/navigation`. Mocking the wrapper directly
// avoids loading next-intl's createNavigation (which fails to resolve
// `next/navigation` under the vitest ESM resolver).
vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  // As Next's Link: `onNavigate` runs at the tap, before the page is loaded.
  Link: ({ children, href, onNavigate, onClick, ...props }) => (
    <a
      href={typeof href === "string" ? href : "#"}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
        onNavigate?.();
      }}
      {...props}
    >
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
  ShoppingBag: (props) => <span data-testid="icon-cart" {...props} />, ShoppingCartSimple: (props) => <span data-testid="icon-cart" {...props} />,
  MapTrifold: (props) => <span data-testid="icon-map" {...props} />,
  Tag: (props) => <span data-testid="icon-opportunities" {...props} />,
  User: (props) => <span data-testid="icon-user" {...props} />,
}));

// MEH-4467: «הזדמנויות» is in the bar once the backend says it joined; the four
// supply reads only choose the page it opens. One ref per hook so a case can
// say WHICH type has something.
const tabRef = { joined: false };
vi.mock("@/lib/use-opportunities-tab", () => ({ useOpportunitiesTab: () => tabRef.joined }));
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
    tabRef.joined = false;
  });

  // Sapir 28/12: the same bar on every page and every day. What is open today
  // never adds, removes or swaps a tab; the account is a button (it toggles the sheet).
  it.each([[[]], [["events"]], [["rescue", "groupBuys"]], [["events", "experiences", "groupBuys", "rescue"]]])(
    "גלו and מפה, whatever is open today (%j), until «הזדמנויות» joined",
    (open) => {
      for (const hub of open) gates[hub] = true;
      render(<BottomNav />);
      expect(tabLinks().map((a) => a.textContent)).toEqual(["גלו", "מפה"]);
      expect(tabLinks().map((a) => a.getAttribute("href"))).toEqual(["/", "/map"]);
    },
  );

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

  it("once it joined, «הזדמנויות» stands after the map, and the bar holds five places with the cart", () => {
    tabRef.joined = true;
    render(<BottomNav />);
    expect(tabLinks().map((a) => a.textContent)).toEqual(["גלו", "מפה", "הזדמנויות"]);
    expect(screen.getAllByTestId("icon-opportunities")).toHaveLength(2);
    const nav = within(screen.getByTestId("bottom-nav"));
    expect(nav.getAllByRole("link").length + nav.getAllByRole("button").length).toBe(5);
  });

  // One tab for all four pages: it opens the first that has something, and it
  // stays on a day with nothing open.
  it.each([
    [[], "/experiences"],
    [["groupBuys", "rescue"], "/group-buys"],
    [["events", "rescue"], "/rescue"],
    [["events", "experiences"], "/events"],
    [["experiences"], "/experiences"],
  ])("with %j open «הזדמנויות» leads to %s", (open, href) => {
    tabRef.joined = true;
    for (const hub of open) gates[hub] = true;
    render(<BottomNav />);
    expect(screen.getByRole("link", { name: "הזדמנויות" })).toHaveAttribute("href", href);
  });

  it.each(["/events", "/events/12", "/experiences", "/group-buys", "/group-buys/7", "/rescue", "/rescue/3"])(
    "«הזדמנויות» is the only current tab on %s",
    (path) => {
      tabRef.joined = true;
      pathnameRef.current = path;
      render(<BottomNav />);
      const current = tabLinks().filter((a) => a.getAttribute("aria-current") === "page");
      expect(current.map((a) => a.textContent)).toEqual(["הזדמנויות"]);
    },
  );

  // Control for the case above: off the hub the tab is not current. (A path
  // that merely shares a prefix, like /eventsx, is a business slug and renders
  // no pill at all, so it cannot be the control here.)
  it.each(["/favorites", "/about"])("no tab is current on %s", (path) => {
    tabRef.joined = true;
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

  it("marks the active tab with aria-current and the full text colour", () => {
    render(<BottomNav />);
    const active = screen.getByRole("link", { name: /גלו/ });
    expect(active).toHaveClass("text-text");
    expect(active).toHaveAttribute("aria-current", "page");
  });

  it("slides one persistent indicator while glyphs keep their geometry", () => {
    pathnameRef.current = "/map";
    const { rerender } = render(<BottomNav />);
    const map = screen.getByRole("link", { name: /מפה/ });
    const home = screen.getByRole("link", { name: /גלו/ });
    const icon = map.querySelector("[data-bottom-nav-route-icon]");
    const outline = icon.querySelector("[data-nav-outline]");
    const fill = icon.querySelector("[data-nav-fill]");
    expect(outline).toHaveClass("opacity-0", "motion-safe:transition-opacity");
    expect(fill).toHaveClass("opacity-100", "motion-safe:transition-opacity");
    const nav = screen.getByTestId("bottom-nav");
    const indicator = nav.querySelector("[data-bottom-nav-indicator]");
    expect(nav.querySelectorAll("[data-bottom-nav-indicator]")).toHaveLength(1);
    expect(indicator.style.insetInlineStart).toBe("");
    expect(indicator).toHaveAttribute("data-selected-index", "1");
    expect(icon.getAttribute("class")).not.toMatch(/animate|scale|transform/);
    pathnameRef.current = "/";
    rerender(<BottomNav />);
    expect(map.querySelector("[data-bottom-nav-route-icon]")).toBe(icon);
    expect(nav.querySelector("[data-bottom-nav-indicator]")).toBe(indicator);
    expect(indicator).toHaveAttribute("data-selected-index", "0");
    expect(icon.querySelector("[data-nav-outline]")).toBe(outline);
    expect(icon.querySelector("[data-nav-fill]")).toBe(fill);
    expect(outline).toHaveClass("opacity-100");
    expect(fill).toHaveClass("opacity-0");
    expect(map).not.toHaveAttribute("aria-current");
    expect(home).toHaveAttribute("aria-current", "page");
  });

  it("targets the account affordance without changing the route selection", () => {
    tabRef.joined = true;
    render(<BottomNav />);
    const indicator = screen.getByTestId("bottom-nav").querySelector("[data-bottom-nav-indicator]");
    fireEvent.click(screen.getByRole("button"));
    expect(indicator).toHaveAttribute("data-selected-index", "3");
    expect(screen.getByRole("link", { name: /גלו/ })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button"));
    expect(indicator).toHaveAttribute("data-selected-index", "0");
  });

  describe("the mark answers the tap, not the page's load (Sapir 29/12)", () => {
    const bar = () => screen.getByTestId("bottom-nav");
    const fill = () => bar().querySelector("[data-bottom-nav-indicator]");
    const tab = (name) => within(bar()).getByRole("link", { name });
    const cartFill = () => bar().querySelector("[data-nav-cart-fill]");

    it("moves at the tap and stays there when the page opens; the open page is announced only then", () => {
      const { rerender } = render(<BottomNav />);
      const element = fill();
      fireEvent.click(tab("מפה"));
      expect(fill()).toHaveAttribute("data-selected-index", "1");
      expect(tab("גלו")).toHaveAttribute("aria-current", "page");
      expect(tab("מפה")).not.toHaveAttribute("aria-current");
      pathnameRef.current = "/map";
      rerender(<BottomNav />);
      expect(fill()).toBe(element);
      expect(fill()).toHaveAttribute("data-selected-index", "1");
      expect(tab("מפה")).toHaveAttribute("aria-current", "page");
      // Back to the first page: nothing is left of the tap.
      pathnameRef.current = "/";
      rerender(<BottomNav />);
      expect(fill()).toHaveAttribute("data-selected-index", "0");
    });

    it("the last tap wins, and a tap on the open tab or Back takes the mark home", () => {
      render(<BottomNav />);
      fireEvent.click(tab("מפה"));
      fireEvent.click(tab("גלו"));
      expect(fill()).toHaveAttribute("data-selected-index", "0");
      fireEvent.click(tab("מפה"));
      expect(fill()).toHaveAttribute("data-selected-index", "1");
      fireEvent.popState(window);
      expect(fill()).toHaveAttribute("data-selected-index", "0");
    });

    it("the cart: the tab's fill fades out in place and the cart's fades in, at the tap", () => {
      const { rerender } = render(<BottomNav />);
      expect(cartFill()).toHaveClass("opacity-0");
      fireEvent.click(screen.getByTestId("bottom-nav-cart"));
      expect(cartFill()).not.toHaveClass("opacity-0");
      expect(fill()).toHaveClass("opacity-0");
      expect(fill()).not.toHaveAttribute("data-selected-index");
      pathnameRef.current = "/cart";
      rerender(<BottomNav />);
      const old = fill();
      fireEvent.click(tab("מפה"));
      expect(cartFill()).toHaveClass("opacity-0");
      expect(fill()).toHaveAttribute("data-selected-index", "1");
      // A new element, so it does not glide over from «גלו».
      expect(fill()).not.toBe(old);
    });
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

// Sapir 29/12: as Framework7's bar, in both directions. The movement itself: spec 74.
describe("the mark under a finger", () => {
  // Three tabs of 100px, from x=20.
  const bar = { left: 20, right: 320, count: 3 };

  it.each([
    [true, 270, 0, 0],
    [true, 70, 2, 200],
    [true, 200, 1, 70],
    [false, 70, 0, 0],
    [false, 270, 2, 200],
    [false, 200, 1, 130],
  ])("counts from the start edge (rtl %s, finger at %i)", (rtl, x, slot, offset) => {
    expect(fingerPlace({ ...bar, rtl, x })).toEqual({ slot, offset });
  });

  it.each([true, false])("stays inside the bar when the finger leaves it (rtl %s)", (rtl) => {
    expect(fingerPlace({ ...bar, rtl, x: -500 })).toEqual(rtl ? { slot: 2, offset: 200 } : { slot: 0, offset: 0 });
    expect(fingerPlace({ ...bar, rtl, x: 900 })).toEqual(rtl ? { slot: 0, offset: 0 } : { slot: 2, offset: 200 });
  });

  const touch = (target, type, clientX, pointerId = 1, clientY = 30) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
    Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: pointerId } });
    act(() => { target.dispatchEvent(event); });
  };
  const setup = () => {
    pathnameRef.current = "/";
    const { container } = render(<BottomNav />);
    const pill = container.querySelector("[data-bottom-nav-pill]");
    pill.querySelector("[data-bar-track]").getBoundingClientRect = () => ({ left: 20, right: 320, top: 0, bottom: 50 });
    return { pill, slot: () => container.querySelector("[data-bottom-nav-indicator]").dataset.selectedIndex };
  };

  it("follows the finger and opens the tab it is lifted from, not the one it landed on", () => {
    const { pill, slot } = setup();
    touch(pill, "pointerdown", 70);
    expect(pill).toHaveAttribute("data-held");
    touch(document, "pointermove", 170);
    expect(slot()).toBe("1");
    expect(pill.style.getPropertyValue("--finger")).toBe("100px");
    // A second finger does not take the mark.
    touch(document, "pointermove", 270, 2);
    expect(slot()).toBe("1");
    touch(document, "pointerup", 170);
    expect(slot()).toBe("1");
    expect(pill).not.toHaveAttribute("data-held");
    expect(pill.style.getPropertyValue("--finger")).toBe("");
  });

  it("lets go when the finger leaves the bar, takes hold again when it returns, and opens nothing off the bar", () => {
    const { pill, slot } = setup();
    touch(pill, "pointerdown", 270);
    touch(document, "pointermove", 270, 1, -150);
    expect(slot()).toBe("0");
    expect(pill).not.toHaveAttribute("data-held");
    touch(document, "pointermove", 270, 1, 20);
    expect(slot()).toBe("2");
    touch(document, "pointermove", 270, 1, -150);
    touch(document, "pointerup", 270, 1, -150);
    expect(slot()).toBe("0");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a drag that comes back to the open tab opens nothing; a tap on it is still a tap", () => {
    const { pill } = setup();
    const opened = vi.fn();
    pill.querySelector('a[aria-current="page"]').addEventListener("click", opened);
    touch(pill, "pointerdown", 70);
    touch(document, "pointermove", 170);
    touch(document, "pointermove", 70);
    touch(document, "pointerup", 70);
    expect(opened).not.toHaveBeenCalled();
    touch(pill, "pointerdown", 70);
    touch(document, "pointerup", 70);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("returns to the open tab when the touch is cancelled, and opens nothing", () => {
    const { pill, slot } = setup();
    touch(pill, "pointerdown", 270);
    expect(slot()).toBe("2");
    touch(document, "pointercancel", 270);
    expect(slot()).toBe("0");
    expect(screen.queryByRole("dialog")).toBeNull();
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
    expect(html).toContain("@media (max-width: 767.98px){:root{--bottom-nav-clearance:calc(3.75rem + max(0.75rem, env(safe-area-inset-bottom, 0px)))}");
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
