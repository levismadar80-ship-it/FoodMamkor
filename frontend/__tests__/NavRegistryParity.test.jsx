import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { loginLinkFor } from "@/lib/safe-redirect";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import {
  NAV_ITEMS,
  NAV_SURFACES,
  NAV_AUDIENCES,
  NAV_KINDS,
  itemsForSurface,
  labelKeyFor,
} from "@/lib/nav-registry";
import Header from "@/components/Header";
import BottomNav from "@/components/BottomNav";
import AccountSheet from "@/components/AccountSheet";

/**
 * MEH-1703 chunk 1 — the equivalence proof for lib/nav-registry.js.
 *
 * The registry has ZERO consumers. Nothing imports it but this file, so it
 * cannot change what any shell renders. What it CAN do is be wrong, and a
 * registry that quietly disagrees with the shells is worse than no registry —
 * chunks 2-4 would wire the shells to a false description. This file is the
 * only thing standing between those two states.
 *
 * HOW IT DISCRIMINATES (.claude/rules/testing.md, MEH-1619). The expected set
 * is DERIVED from the registry and compared against links harvested from the
 * REAL components — not against a literal list written next to it. So the
 * assertion is falsifiable from both directions: change a record and the
 * comparison fails; delete a link from a shell and it fails too. There is no
 * world in which it passes because nothing ran — a shell that renders no links
 * yields an empty array against a non-empty expectation.
 *
 * Both halves were run and are quoted in the PR body: mutating one record
 * (`nav.explore` -> `nav.discover` on the home item's header surface) turns it
 * RED; restoring turns it GREEN.
 *
 * WHAT IS DELIBERATELY NOT ASSERTED:
 *   - ORDER. The Header renders home/map/whatsOn/about while the BottomNav
 *     renders home/map/(whatsOn|about) — the sequences genuinely differ, so no single
 *     declaration order can describe both. Comparisons are sorted multisets.
 *     Order stays shell-local, which is exactly the chunk 0 finding.
 *   - The brand logo. Header.jsx links "/" from the logo anchor (the
 *     `header-logo-*` mark and lockup); it is a brand affordance rather than a
 *     nav item and is out of the registry. It is filtered out by the logo test
 *     below so its duplicate "/" cannot mask a deleted home link. Since
 *     MEH-3080 the Hebrew lockup is live text, not an <img>, so the filter
 *     keys on the logo's own test ids.
 *   - Styling, icons, icon sizes, wrapper classes. Shell-local by design.
 */

// ─────────────────────────────── fixtures ───────────────────────────────

const pathnameRef = { current: "/about" };
const userRef = { current: null };
// MEH-2859: the Header's gated item is «מה קורה» → /events, and its gate is
// now ANY of the four date-bound types having supply, not experiences alone.
// One ref per hook so a test can say WHICH type cleared it.
const experiencesGateRef = { current: false };
const eventsGateRef = { current: false };
const hubGateRefs = { groupBuys: false, rescue: false };
const ordersGateRef = { current: false }; // MEH-3525
const gatesSettledRef = { current: true }; // MEH-3809: false = no gate has answered yet

vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  usePathname: () => pathnameRef.current,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => pathnameRef.current,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: vi.fn() }),
}));

// The translation mock ECHOES the key, so a link's rendered text IS its i18n
// key. That is what lets the label assertion below compare against
// `labelKey` directly — and it is why a fused `nav.explore`/`nav.discover`
// cannot hide here the way it hides in he.json, where both render "גלו".
vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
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
  default: ({ alt, ...props }) => <img alt={alt} {...props} />,
}));

// The factory is hoisted above the module body, so the stub helper has to be
// declared INSIDE it — a top-level `stubIcon` is not yet initialised when this
// runs (vitest hoisting rule).
vi.mock("@phosphor-icons/react", () => {
  const stub = (name) => {
    const Icon = (props) => <span data-icon={name} aria-hidden="true" {...props} />;
    // react/display-name is an ERROR in this repo's config, not a warning.
    Icon.displayName = `Stub(${name})`;
    return Icon;
  };
  return {
    // Header
    MagnifyingGlass: stub("MagnifyingGlass"),
    Sparkle: stub("Sparkle"), // AssistantButton
    // MEH-2070: the AccountSheet admin row.
    Lock: stub("Lock"),
    X: stub("X"), // MEH-3271 — the AccountSheet visible close.
    SealCheck: stub("SealCheck"),
    // BottomNav
    House: stub("House"),
    MapTrifold: stub("MapTrifold"),
    Flower: stub("Flower"),
    CalendarBlank: stub("CalendarBlank"), Basket: stub("Basket"), ShoppingBagOpen: stub("ShoppingBagOpen"), Tag: stub("Tag"),
    ShoppingBag: stub("ShoppingBag"), ShoppingCartSimple: stub("ShoppingCartSimple"),
    User: stub("User"),
    // AccountSheet
    Heart: stub("Heart"),
    Gear: stub("Gear"),
    Storefront: stub("Storefront"),
    SignIn: stub("SignIn"),
    SignOut: stub("SignOut"),
    ArrowUpLeft: stub("ArrowUpLeft"),
    Gauge: stub("Gauge"),
    Receipt: stub("Receipt"),
    UsersThree: stub("UsersThree"), // MEH-3609 «הקבוצות שלי»
  };
});

// Must not render an anchor — the language row is a CONTROL, and a stray <a>
// here would pollute the link harvest.
vi.mock("@/components/LanguageToggle", () => ({ LanguageNames: () => null,
  default: ({ variant, children }) => (
    <button type="button" data-testid="language-toggle" data-variant={variant}>
      {children}
    </button>
  ),
}));

vi.mock("@/lib/use-experiences-nav-gate", () => ({
  useExperiencesNavGate: () => experiencesGateRef.current,
  useExperiencesNavGateState: () => ({ visible: !!(experiencesGateRef.current), settled: gatesSettledRef.current }),
}));

vi.mock("@/lib/use-events-nav-gate", () => ({
  useEventsNavGate: () => eventsGateRef.current,
  useEventsNavGateState: () => ({ visible: !!(eventsGateRef.current), settled: gatesSettledRef.current }),
}));

vi.mock("@/lib/use-my-orders-nav-gate", () => ({
  useMyOrdersNavGate: () => ordersGateRef.current,
}));

vi.mock("@/lib/use-hub-nav-gate", () => ({
  useHubNavGate: (hub) => hubGateRefs[hub] ?? false,
  useHubNavGateState: (hub) => ({ visible: !!(hubGateRefs[hub] ?? false), settled: gatesSettledRef.current }),
}));

const STATES = {
  guest: { user: null, signedIn: false, role: null },
  consumer: {
    user: { name: "דנה כהן", role: "consumer" },
    signedIn: true,
    role: "consumer",
  },
  producer: {
    // MEH-3024: approved, so «צפייה בדף» takes the registry's public href;
    // an unapproved owner's preview redirect is covered in Header.test.jsx.
    user: { name: "רות לוי", role: "producer", producer_id: "p-42", producer_status: "approved" },
    signedIn: true,
    role: "producer",
    producerId: "p-42",
  },
  producerNoId: {
    user: { name: "רות לוי", role: "producer" },
    signedIn: true,
    role: "producer",
  },
  admin: {
    user: { name: "שמדר", role: "admin" },
    signedIn: true,
    role: "admin",
  },
  // MEH-3526: order staff — a consumer account with `staff_of`.
  staff: {
    user: { name: "נועה", role: "consumer", staff_of: { producer_id: "p-42", name: "מאפיית הגבעה" } },
    signedIn: true,
    role: "consumer",
    staffOf: true,
  },
};

// ─────────────────────────────── helpers ───────────────────────────────

/**
 * Expected links for one surface, DERIVED from the registry.
 *
 * `gates` answers the two runtime questions the registry deliberately does not
 * hold an opinion on (supply of experiences; whether a producer has a linked
 * public page).
 */
const HUB_HREFS = ["/events", "/experiences", "/group-buys", "/rescue"];

function expectedLinks(surfaceName, state, gates = {}) {
  return itemsForSurface(surfaceName, state)
    .filter(({ item }) => item.kind === "link")
    .filter(({ item }) => !item.dataGate || gates[item.dataGate])
    // MEH-2965: a surface that shares its slot gives it up while the gate it
    // names is open (the pill's «אודות» ↔ «אירועים»).
    .filter(({ surface }) => !surface.yieldsTo || !gates[surface.yieldsTo])
    .filter(({ surface }) => {
      const suppress = surface.suppressOnRoute;
      if (!suppress) return true; // no route gate on this surface → keep
      const path = pathnameRef.current || "";
      return !suppress.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));
    })
    .map(({ item, surface }) => ({
      // MEH-2975: the hub link's href is the first hub route with supply, so
      // a case that opens one gate names the route it expects (`hubHrefs`,
      // per gate — MEH-3125 split the hub into two links).
      href:
        item.dataGate && gates.hubHrefs?.[item.dataGate]
          ? gates.hubHrefs[item.dataGate]
          : item.id === "login" && surfaceName === "header"
            ? // MEH-3026 (F2): the header's «כניסה» returns her to the page
              // she is on, so the expected href is derived the same way the
              // registry's href is for every other row — from one owner.
              loginLinkFor(pathnameRef.current)
            : item.href.replace(":producerId", state.producerId ?? ""),
      // MEH-3691: a business account's «הקניות שלי» (registry businessLabelKey).
      label: labelKeyFor(surface, state.user),
    }));
}

/**
 * Links actually rendered, harvested from the DOM.
 *
 * The logo filter drops the brand logo anchor (Header.jsx, the anchor around
 * `header-logo-mark` / `header-logo-lockup`). Everything else is a nav link.
 */
function renderedLinks(container) {
  return Array.from(container.querySelectorAll("a[href]"))
    // The phone's map button is a surface of its own (headerPhone, below).
    .filter((a) => a.dataset.testid !== "header-map")
    .filter((a) => !a.querySelector('[data-testid^="header-logo-"]'))
    .map((a) => ({
      href: a.getAttribute("href"),
      label: (a.getAttribute("aria-label") || a.textContent || "").trim(),
    }));
}

const sortLinks = (links) =>
  [...links].sort((a, b) =>
    `${a.href}|${a.label}`.localeCompare(`${b.href}|${b.label}`),
  );

/** Open the desktop avatar dropdown. Only mounts for a signed-in user. */
function openUserMenu() {
  fireEvent.click(screen.getByLabelText("account.menu.aria"));
}

beforeEach(() => {
  cleanup();
  pathnameRef.current = "/about";
  userRef.current = null;
  experiencesGateRef.current = false;
  eventsGateRef.current = false;
  hubGateRefs.groupBuys = false;
  hubGateRefs.rescue = false;
  gatesSettledRef.current = true;
});

// ──────────────────────────── the control ────────────────────────────

describe("MEH-1703 — the harness itself", () => {
  /**
   * Run first, and read it first. Every assertion below compares a derived
   * expectation against a harvested one; if the harvest silently returned
   * nothing, an empty-vs-empty comparison would pass and report parity across
   * four surfaces that were never rendered. This case fails loudly instead.
   */
  it("CONTROL — the link harvester finds links, and drops the logo", () => {
    userRef.current = null;
    const { container } = render(<Header />);
    const anchors = container.querySelectorAll("a[href]");
    const harvested = renderedLinks(container);

    expect(
      anchors.length,
      "Header rendered no anchors at all — every null result below is void",
    ).toBeGreaterThan(0);
    expect(
      harvested.length,
      "the harvester dropped every anchor — the logo filter is over-matching",
    ).toBeGreaterThan(0);
    // The logo and the phone's map button (its own surface) are anchors and are
    // NOT harvested: exactly two anchors of difference.
    expect(anchors.length - harvested.length).toBe(2);
  });

  /**
   * Data integrity, derived from the registry's own vocabulary rather than
   * from a literal list here — a second copy of the surface names would be a
   * second owner of one fact, and would go stale silently.
   *
   * The audience check earns its place: `itemsForSurface` THROWS on an
   * unknown audience, so a typo would otherwise surface as an exception from
   * whichever consumer happened to hit that surface first, in chunk 2.
   */
  /**
   * The mirror of the case below: that one validates the surfaces the DATA
   * declares, this one validates the surface the CALLER asks for. Without it a
   * typo'd argument filters to `[]`, and an empty expectation compared against
   * an empty harvest is green — the failure this whole file exists to prevent.
   *
   * Shown failing against the pre-fix module (it returned `[]` instead of
   * throwing, so both assertions below failed). Caught by the CI reviewer.
   */
  it("CONTROL — itemsForSurface throws on an unknown surface, never returns []", () => {
    expect(() => itemsForSurface("headerMEnu")).toThrow(/unknown surface/);
    expect(() => itemsForSurface(undefined)).toThrow(/unknown surface/);
    // …and still works for every real surface, so the guard is not over-broad.
    for (const surface of Object.keys(NAV_SURFACES)) {
      expect(() => itemsForSurface(surface, { signedIn: true, role: "admin" })).not.toThrow();
    }
  });

  it("CONTROL — every item declares a known surface, kind and audience", () => {
    expect(NAV_ITEMS.length).toBeGreaterThan(0);
    const surfaces = new Set(Object.keys(NAV_SURFACES));
    for (const item of NAV_ITEMS) {
      expect(NAV_KINDS, `${item.id}: kind`).toContain(item.kind);
      const keys = Object.keys(item.surfaces);
      expect(keys.length, `${item.id} declares no surface`).toBeGreaterThan(0);
      for (const key of keys) {
        expect(surfaces.has(key), `${item.id}: unknown surface ${key}`).toBe(true);
        expect(NAV_AUDIENCES, `${item.id}.${key}: audience`).toContain(
          item.surfaces[key].audience,
        );
      }
      // A link needs somewhere to go; a control must not pretend to.
      expect(typeof item.href === "string", `${item.id}: href`).toBe(
        item.kind === "link",
      );
    }
  });
});

// ──────────────────────────── Header (desktop pill) ────────────────────────────

describe("MEH-1703 — Header link row matches the registry", () => {
  for (const name of ["guest", "consumer", "producer", "admin"]) {
    it(`header surface, ${name}`, () => {
      const state = STATES[name];
      userRef.current = state.user;
      const { container } = render(<Header />);
      expect(sortLinks(renderedLinks(container))).toEqual(
        sortLinks(expectedLinks("header", state)),
      );
    });
  }

  // MEH-3080 (Sapir 11/12, «כלום, כמו Wolt ו-Yelp»): the desktop header has no
  // page links, so supply opening any hub gate adds nothing to it. (Until
  // MEH-3080 this block asserted that each of the four gates added «אירועים» /
  // «הזדמנויות» to the header row; those links now live on BottomNav and the
  // Footer only, and their gates are covered there.)
  it("no gate adds a page link to the header", () => {
    eventsGateRef.current = true;
    experiencesGateRef.current = true;
    hubGateRefs.groupBuys = true;
    hubGateRefs.rescue = true;
    userRef.current = null;
    const { container } = render(<Header />);
    const hrefs = renderedLinks(container).map((l) => l.href);
    for (const href of HUB_HREFS) expect(hrefs).not.toContain(href);
    expect(container.querySelectorAll('a[aria-current="page"]')).toHaveLength(0);
  });

  it("with all four types empty the hub link is absent, not disabled", () => {
    userRef.current = null;
    const { container } = render(<Header />);
    expect(renderedLinks(container).map((l) => l.href)).not.toContain("/events");
  });

  // MEH-3809's held places (a gated link holding its slot until its gate
  // answered) went with the link row in MEH-3080; none is drawn, answered or not.
  it("before the gates answer, the header holds no place for a hub link", () => {
    gatesSettledRef.current = false;
    const { container } = render(<Header />);
    expect(container.querySelectorAll('[data-testid="nav-link-pending"]')).toHaveLength(0);
  });

  it("once the gates answer «none», the held places are gone", () => {
    const { container } = render(<Header />);
    expect(container.querySelectorAll('[data-testid="nav-link-pending"]')).toHaveLength(0);
  });

  it("suppresses the login link on /login, per suppressOnRoute", () => {
    pathnameRef.current = "/login";
    userRef.current = null;
    const { container } = render(<Header />);
    const rendered = sortLinks(renderedLinks(container));
    expect(rendered).toEqual(sortLinks(expectedLinks("header", STATES.guest)));
    expect(rendered.map((l) => l.href)).not.toContain("/login");
  });

  // 13/12 (Sapir's staging review): the header's guest row is «כניסה» alone;
  // /login leads a new visitor to /register. The registry has no header
  // register record, and the header draws none, on any of the paths that used
  // to gate it (exact, segment prefix, and a producer slug starting with it).
  it.each(["/register", "/register/producer", "/register-cafe"])(
    "no header register link on %s; the row matches the registry",
    (path) => {
      pathnameRef.current = path;
      userRef.current = null;
      const { container } = render(<Header />);
      const rendered = sortLinks(renderedLinks(container));
      expect(rendered).toEqual(sortLinks(expectedLinks("header", STATES.guest)));
      expect(rendered.map((l) => l.href)).not.toContain("/register");
    },
  );

  // MEH-4467: the map left the bottom bar for the header, on a phone only.
  it("draws the phone's map button as the registry's headerPhone surface names it", () => {
    pathnameRef.current = "/about";
    userRef.current = null;
    render(<Header />);
    const button = screen.getByTestId("header-map");
    expect([{ href: button.getAttribute("href"), label: button.getAttribute("aria-label") }])
      .toEqual(expectedLinks("headerPhone", STATES.guest));
    expect(button).toHaveClass("md:hidden");
  });

  it.each(["/register/producer", "/admin"])("draws no map button on %s", (path) => {
    pathnameRef.current = path;
    userRef.current = null;
    render(<Header />);
    expect(screen.queryByTestId("header-map")).toBeNull();
  });

  it("renders the header controls the registry declares", () => {
    userRef.current = null;
    render(<Header />);
    const search = NAV_ITEMS.find((i) => i.id === "search");
    // The phone pill shows a short «חיפוש» since 15/12; its name still carries
    // the registry's words after it, so match them inside the name.
    expect(screen.getAllByLabelText(search.surfaces.header.labelKey, { exact: false })).toHaveLength(
      search.surfaces.header.mounts,
    );
    // MEH-4315: the language switch left the pill for the account menu
    // (registry: no `header` surface for `language`), so a signed-out header
    // draws none — its desktop switch is the footer link.
    const language = NAV_ITEMS.find((i) => i.id === "language");
    expect(language.surfaces.header).toBeUndefined();
    expect(screen.queryAllByTestId("language-toggle")).toHaveLength(0);
  });
});

// ──────────────────────── Header dropdown (headerMenu) ────────────────────────

describe("MEH-1703 — Header avatar dropdown matches the registry", () => {
  afterEach(() => { ordersGateRef.current = false; });
  for (const [name, ordersOn] of [["consumer", false], ["consumer", true], ["producer", false], ["producer", true], ["producerNoId", false], ["admin", false], ["staff", false]]) {
    it(`headerMenu surface, ${name}, ordering ${ordersOn ? "on" : "off"}`, () => {
      const state = STATES[name];
      ordersGateRef.current = ordersOn;
      userRef.current = state.user;
      const { container } = render(<Header />);
      openUserMenu();

      const expected = [
        ...expectedLinks("header", state),
        ...expectedLinks("headerMenu", state, {
          "producer-id-present": Boolean(state.producerId),
          "orders-on": ordersOn,
          "staff-of": Boolean(state.staffOf),
        }),
      ];
      expect(sortLinks(renderedLinks(container))).toEqual(sortLinks(expected));
    });
  }

  it("the dropdown does not exist for a guest", () => {
    userRef.current = null;
    render(<Header />);
    expect(screen.queryByLabelText("account.menu.aria")).toBeNull();
  });

  it("renders the logout control for a signed-in user", () => {
    userRef.current = STATES.consumer.user;
    render(<Header />);
    openUserMenu();
    expect(screen.getByText("account.menu.logout")).toBeInTheDocument();
  });

  it("renders the language row the registry declares, once, as a menu item (MEH-4315)", () => {
    const language = NAV_ITEMS.find((i) => i.id === "language");
    expect(language.surfaces.headerMenu).toBeDefined();
    userRef.current = STATES.consumer.user;
    render(<Header />);
    expect(screen.queryAllByTestId("language-toggle")).toHaveLength(0); // closed
    openUserMenu();
    expect(screen.getAllByTestId("language-toggle")).toHaveLength(1);
  });
});

// ──────────────────────────── BottomNav (mobile pill) ────────────────────────────

describe("MEH-1703 — BottomNav matches the registry", () => {
  for (const name of ["guest", "consumer", "producer", "admin"]) {
    it(`bottomNav surface, ${name}`, () => {
      const state = STATES[name];
      userRef.current = state.user;
      const { container } = render(<BottomNav />);
      expect(sortLinks(renderedLinks(container))).toEqual(
        sortLinks(expectedLinks("bottomNav", state)),
      );
    });
  }

  // MEH-2965: the pill's third slot. Each of the four hooks is asserted on its
  // own, as for the Header above — and the swap is checked from both sides:
  // the hub link arrives AND «אודות» leaves.
  // MEH-3125: only the events group takes «אודות»'s slot; the opportunities
  // group adds a tab and leaves «אודות» in place.
  for (const [name, turnOn, hubHref, gate] of [
    ["events", () => { eventsGateRef.current = true; }, "/events", "listing-supply"],
    ["experiences", () => { experiencesGateRef.current = true; }, "/experiences", "listing-supply"],
    ["group buys", () => { hubGateRefs.groupBuys = true; }, "/group-buys", "opportunity-supply"],
    ["surprise baskets", () => { hubGateRefs.rescue = true; }, "/rescue", "opportunity-supply"],
  ]) {
    it(`bottomNav surface, ${name} alone clears ${gate}`, () => {
      turnOn();
      userRef.current = null;
      const { container } = render(<BottomNav />);
      const rendered = sortLinks(renderedLinks(container));

      expect(rendered).toEqual(
        sortLinks(expectedLinks("bottomNav", STATES.guest, { [gate]: true, hubHrefs: { [gate]: hubHref } })),
      );
      const hrefs = rendered.map((l) => l.href);
      expect(hrefs.filter((h) => HUB_HREFS.includes(h))).toEqual([hubHref]);
      expect(hrefs).not.toContain("/about");
    });
  }

  it("renders the account control the registry declares", () => {
    userRef.current = null;
    render(<BottomNav />);
    const account = NAV_ITEMS.find((i) => i.id === "account");
    expect(
      screen.getByLabelText(account.surfaces.bottomNav.labelKey),
    ).toBeInTheDocument();
  });
});

// ──────────────────────────── AccountSheet (mobile sheet) ────────────────────────────

describe("MEH-1703 — AccountSheet matches the registry", () => {
  afterEach(() => { ordersGateRef.current = false; });
  for (const [name, ordersOn] of [["guest", false], ["guest", true], ["consumer", false], ["consumer", true], ["producer", false], ["admin", false], ["staff", false]]) {
    it(`accountSheet surface, ${name}, ordering ${ordersOn ? "on" : "off"}`, () => {
      const state = STATES[name];
      ordersGateRef.current = ordersOn;
      // MEH-1703 chunk 3: `showBiz` is gone. The MEH-669 consumer gate is
      // audience "consumer" on the registry's registerProducer record, and
      // AccountSheet reads it from `user` — so this renders the real input
      // rather than pre-computing the answer next to the assertion.
      const { container } = render(
        <AccountSheet
          open
          onClose={() => {}}
          user={state.user}
          logout={() => {}}
        />,
      );
      expect(sortLinks(renderedLinks(container))).toEqual(
        sortLinks(expectedLinks("accountSheet", state, { "orders-on": ordersOn, "staff-of": Boolean(state.staffOf) })),
      );
    });
  }

  it("renders the sheet controls the registry declares", () => {
    render(
      <AccountSheet
        open
        onClose={() => {}}
        user={STATES.consumer.user}
        logout={() => {}}
      />,
    );
    expect(screen.getAllByTestId("language-toggle")).toHaveLength(1);
    expect(screen.getByText("account.menu.logout")).toBeInTheDocument();
  });

  it("a signed-out sheet shows no logout control", () => {
    render(
      <AccountSheet
        open
        onClose={() => {}}
        user={null}
        logout={() => {}}
      />,
    );
    expect(screen.queryByText("account.menu.logout")).toBeNull();
  });
});

// ──────────────────────── the asymmetries, pinned as facts ────────────────────────

describe("MEH-1703 — recorded asymmetries hold as described", () => {
  /**
   * These pin the three shapes the registry's `note` fields describe. They are
   * NOT approval of the behaviour — MEH-1703 chunk 1 changes nothing. They
   * exist so that if a later chunk closes one of these gaps, the registry and
   * this file must be updated together rather than drifting apart.
   */
  // MEH-4785: a guest has favorites (saved in the browser), so the sheet, the
  // phone's only way there, offers them. Settings still need an account.
  it("a guest's sheet offers favorites but not settings; the dropdown needs an account", () => {
    const { container } = render(
      <AccountSheet open onClose={() => {}} user={null} logout={() => {}} />,
    );
    const guestSheetHrefs = renderedLinks(container).map((l) => l.href);
    expect(guestSheetHrefs).toContain("/favorites");
    expect(guestSheetHrefs).not.toContain("/settings");
    // Control: the guest sheet did render its links (login is one of them),
    // so the two absences above are not an empty render.
    expect(guestSheetHrefs).toContain("/login");

    cleanup();
    userRef.current = null;
    const header = render(<Header />);
    expect(renderedLinks(header.container).map((l) => l.href)).not.toContain(
      "/favorites",
    );
  });

  // MEH-2070 (A-narrow): this test previously asserted the OPPOSITE — that
  // /admin had a desktop entry and deliberately no mobile one (the MEH-1701
  // shape). That gap is now closed by decision, so the assertion is inverted
  // rather than deleted: an admin must reach /admin from BOTH shells.
  //
  // Discrimination (MEH-1619): against the pre-change code this fails on the
  // sheet leg — the registry carried `only: "desktop"` and AccountSheet had no
  // admin row, so `/admin` was absent from the sheet. It is not satisfiable by
  // the old implementation.
  it("/admin is reachable from BOTH shells for an admin (MEH-2070 A-narrow)", () => {
    userRef.current = STATES.admin.user;
    const header = render(<Header />);
    openUserMenu();
    expect(renderedLinks(header.container).map((l) => l.href)).toContain("/admin");

    cleanup();
    const sheet = render(
      <AccountSheet
        open
        onClose={() => {}}
        user={STATES.admin.user}
        logout={() => {}}
      />,
    );
    expect(renderedLinks(sheet.container).map((l) => l.href)).toContain("/admin");
  });

  // The other half of the audience contract: closing the gap for admins must
  // not leak an /admin row to everyone else. A non-admin sheet is the control —
  // without it, the assertion above passes just as well against a registry that
  // dropped the audience gate entirely.
  it("/admin stays absent from a non-admin sheet (MEH-2070 audience control)", () => {
    const sheet = render(
      <AccountSheet
        open
        onClose={() => {}}
        user={STATES.consumer.user}
        logout={() => {}}
      />,
    );
    expect(renderedLinks(sheet.container).map((l) => l.href)).not.toContain("/admin");
  });

  // MEH-3080: the home item left the desktop header, so its header key
  // (nav.explore) is gone with it; the logo is the way home there.
  it("the home item is a BottomNav tab only, and the header logo still links home", () => {
    const home = NAV_ITEMS.find((i) => i.id === "home");
    expect(home.surfaces.header).toBeUndefined();
    expect(home.only).toBe("mobile");

    userRef.current = null;
    const header = render(<Header />);
    expect(header.container.querySelector('a[href="/"]')).not.toBeNull();

    cleanup();
    const bottom = render(<BottomNav />);
    const bottomHome = renderedLinks(bottom.container).find((l) => l.href === "/");
    expect(bottomHome.label).toBe(home.surfaces.bottomNav.labelKey);
  });
});
