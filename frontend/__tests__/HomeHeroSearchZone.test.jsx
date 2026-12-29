import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor, within, queryAllByAttribute } from "@testing-library/react";
import { HomeHero } from "@/app/[locale]/home/HomeHero";
import HeaderSearchSheet from "@/components/HeaderSearchSheet";
import he from "../messages/he.json";

// MEH-1812: HomeHero now mounts EnSearchNotice, which calls useLocale() and
// pulls in LanguageToggle -> @/i18n/navigation. This spec covers HomeHero's own
// behaviour, so the notice is stubbed out rather than dragging the i18n
// navigation stack into it. Its own contract is asserted in
// __tests__/EnSearchNotice.test.jsx, including the /he absence case.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
// The map button beside the search has its own spec (HeaderMapLink.test.jsx).
vi.mock("@/components/HeaderMapLink", () => ({ default: () => <i data-testid="header-map" />, YIELDS_TO_MAP: "" }));


// MEH-1684 — hero search-zone redesign. This file carries the ticket's two
// NUMERIC ABSENCE assertions, which are the whole point of the change:
//
//   1. the hero zone holds EXACTLY 1 filled-primary control — the circular
//      search submit — not 2 (the solid "גלו בתי עסק" button is gone);
//   2. the chips row holds 0 occurrences of "גלו בתי עסק" and 0 underlined
//      links ("איך זה עובד" moved out, under the trust line).
//
// WHY next-intl is mocked against the REAL he.json and not against identity
// (`k => k`), which every other HomeHero test does: with identity translations
// the string "גלו בתי עסק" can never appear in the DOM no matter what the
// component renders, so assertion 2 would pass against the pre-MEH-1684 markup
// too — a construction that cannot discriminate is not evidence (MEH-1619).
// Feeding real Hebrew makes the assertion fail the moment that button returns.
vi.mock("next-intl", async () => {
  const he = (await import("../messages/he.json")).default;
  const lookup = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), he);
  const translator = (ns) => {
    const t = (key, vars) => {
      const full = ns ? `${ns}.${key}` : key;
      const raw = lookup(full);
      if (typeof raw !== "string") return full;
      return vars
        ? Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), raw)
        : raw;
    };
    t.rich = (key) => t(key);
    return t;
  };
  return { useTranslations: translator };
});
vi.mock("framer-motion", () => {
  const strip = ({ children, initial, animate, whileInView, viewport, transition, ...p }, Tag) => (
    <Tag {...p}>{children}</Tag>
  );
  return {
    MotionConfig: ({ children }) => <>{children}</>,
    useInView: () => true,
    motion: {
      div: (props) => strip(props, "div"),
      h1: (props) => strip(props, "h1"),
      p: (props) => strip(props, "p"),
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));

// MEH-1975: HeroSearch's no-results exit uses the locale-aware Link from
// @/i18n/navigation (routing.js is localePrefix "as-needed", so a hardcoded
// href would drop /en visitors onto the Hebrew route). next-intl's
// createNavigation imports next/navigation for real, which the partial mock
// above does not satisfy — same reason EnSearchNotice is stubbed at the top of
// this file rather than dragging the i18n navigation stack into a spec about
// the hero's own layout.
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// HeroSearch fetches /search while typing.
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => new Promise(() => {})) },
}));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: () => "https://img/hero.jpg", IMAGE_RATIOS: { card: "4:3" } }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, fill, sizes, ...rest }) => <img src={src} alt={alt} {...rest} />,
}));

const baseProps = {};

const renderSheet = () => render(<HeaderSearchSheet open onClose={() => {}} />);

/** Elements carrying the fill token as a standalone class (not `hover:` etc). */
function filledPrimaryControls(container) {
  return [...container.querySelectorAll("*")].filter(
    (el) =>
      typeof el.className === "string" &&
      el.className.split(/\s+/).includes("bg-action-primary")
  );
}

describe("MEH-1684 — hero zone removal assertions (numeric)", () => {
  // The mobile entry is a button with a filled magnifier, not a second field.
  it("shows a single mobile entry and leaves the input in the shared dialog", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByTestId("hero-search")).toBeNull();
    // Sapir 15/12: home uses the header's own search bar (DiscoverySearchBar),
    // so the hero has no second, bigger pill with its own filled button.
    const entry = screen.getByTestId("home-search-entry");
    expect(entry.closest("[data-mobile-discovery-cluster]")).not.toBeNull();
    // The desktop pill (Sapir 15/12, «כמו Airbnb») is the header's search
    // bar starting in the page: its green magnifier is the header's, not a
    // second CTA. Nothing else in the zone is filled.
    const desktop = screen.getByTestId("home-search-entry-desktop");
    expect(filledPrimaryControls(container).filter((el) => !desktop.contains(el))).toEqual([]);
    expect(screen.queryByTestId("home-search-example")).toBeNull();
  });

  it("holds 0 occurrences of the solid \"גלו בתי עסק\" control anywhere in the zone", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    const occurrences = (container.textContent.match(/גלו בתי עסק/g) || []).length;
    expect(occurrences).toBe(0);
  });

  it("0 underlined links in the hero without the photo row", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    expect(container.querySelectorAll('[class*="underline"]')).toHaveLength(0);
  });
});

describe("MEH-1684 — the zone speaks one affordance language", () => {
  // MEH-3080 (11/12): the page asked for a location three times (two hero
  // chips and a timed banner). It asks once, in HomeLocationControl, which
  // ADR-046 (12/12) places right under the hero (HomeSectionOrderAdr.test.js
  // holds that order; HomeLocationControl.test.jsx the buttons' wiring).
  // Absence pinned here so a second ask cannot creep into the hero itself.
  it("holds NO location buttons: the one location control is its own row under the hero", () => {
    render(<HomeHero {...baseProps} />);
    expect(screen.queryByTestId("hero-chips-row")).toBeNull();
    expect(screen.queryByTestId("hero-delivery-cta")).toBeNull();
    // The two search bars (each hidden at the other width) and the phone's assistant button (MEH-4821).
    expect(screen.queryAllByRole("button")).toEqual([screen.getByTestId("home-search-entry"), screen.getByTestId("header-assistant"), screen.getByTestId("home-search-entry-desktop")]);
    expect(screen.queryByText("קרוב אליי")).toBeNull();
  });

  // MEH-1690 inverts what MEH-1684 pinned here. These are ABSENCE assertions on
  // purpose (removal spec, MEH-1578): the trust line, its gold seal and the
  // "how it works" link were the three orphaned rows the ticket removes, and a
  // test that only checked the new layout would let any of them creep back.
  it("renders NO trust line and NO gold seal in the hero zone", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    expect(screen.queryByTestId("hero-trust-line")).not.toBeInTheDocument();
    expect(screen.queryByText("כל בית עסק נבדק ואושר ידנית")).not.toBeInTheDocument();
    // The accent token is the gold; nothing above the fold may carry it here.
    expect(container.querySelectorAll(".text-accent")).toHaveLength(0);
  });

  it("leaves the repeated trust line, greeting and count out of the compact hero", () => {
    render(<HomeHero {...baseProps} />);
    for (const id of ["trust-lead", "trust-count", "hero-greeting"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it('no longer renders "איך זה עובד" in the hero zone', () => {
    render(<HomeHero {...baseProps} />);
    expect(screen.queryByText("איך זה עובד")).not.toBeInTheDocument();
  });

  it("centres one opening sentence after the title inside the hero", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    const section = container.querySelector("section");
    const title = screen.getByRole("heading", { level: 1 });
    const value = screen.getByTestId("hero-value-line");
    expect(section.contains(title)).toBe(true);
    expect(section.contains(value)).toBe(true);
    expect(title.textContent).toBe("אוכל מקומי, במקום אחד");
    expect(value.textContent).toBe(he.home.hero.subtitle);
    expect(title.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(value.parentElement).toHaveClass("text-center");
    expect(title.parentElement).toBe(value.parentElement);
    expect(title).not.toHaveClass("reveal");
  });

  it("the header's search sheet wraps the field in a full pill with the one filled submit", () => {
    renderSheet();
    const pill = screen.getByTestId("hero-search").closest(".rounded-full.border");
    expect(pill, "the field sits in a full pill").not.toBeNull();
    expect(pill.className).not.toContain("rounded-2xl");
    const submit = screen.getByTestId("hero-search-submit");
    expect(submit.className).toContain("rounded-full");
    expect(submit.className).toContain("bg-action-primary");
  });
});

// MEH-3080: the rotating placeholder now runs in the header's search sheet.
describe("MEH-1684 — rotating placeholder", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const placeholderOf = () => screen.getByTestId("hero-search").getAttribute("placeholder");

  // MEH-1690: the pool now teaches the four scopes `search.py` actually serves
  // — product / category / city / business-name — instead of four product-ish
  // marketing phrases, three of which returned zero results against staging.
  it("starts on the first example and swaps on the interval", () => {
    renderSheet();
    // The sheet opens with the field focused, which pauses the rotation.
    fireEvent.blur(screen.getByTestId("hero-search"));
    expect(placeholderOf()).toBe("לחם מחמצת");
    act(() => vi.advanceTimersByTime(3500));
    expect(placeholderOf()).toBe("לחמים ואפייה");
    act(() => vi.advanceTimersByTime(3500));
    expect(placeholderOf()).toBe("זכרון יעקב");
    act(() => vi.advanceTimersByTime(3500));
    expect(placeholderOf()).toBe("מאפיית המחמצת");
  });

  it("pauses while the field is focused and resumes on blur", () => {
    renderSheet();
    const input = screen.getByTestId("hero-search");
    fireEvent.focus(input);
    const frozen = placeholderOf();
    act(() => vi.advanceTimersByTime(3500 * 3));
    expect(placeholderOf()).toBe(frozen);
    fireEvent.blur(input);
    act(() => vi.advanceTimersByTime(3500));
    expect(placeholderOf()).not.toBe(frozen);
  });

  it("pauses while the field holds text", () => {
    renderSheet();
    const input = screen.getByTestId("hero-search");
    fireEvent.change(input, { target: { value: "גבינה" } });
    fireEvent.blur(input);
    const frozen = placeholderOf();
    act(() => vi.advanceTimersByTime(3500 * 3));
    expect(placeholderOf()).toBe(frozen);
  });

  it("stays on the first example under prefers-reduced-motion", () => {
    const prev = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      renderSheet();
      expect(placeholderOf()).toBe("לחם מחמצת");
      act(() => vi.advanceTimersByTime(3500 * 4));
      expect(placeholderOf()).toBe("לחם מחמצת");
    } finally {
      window.matchMedia = prev;
    }
  });
});

// MEH-3080: the header's search sheet is a modal — portalled out of the sticky
// header, opens with the field focused, and closes on Escape and on its X.
describe("MEH-3080 — the header's search sheet", () => {
  it("renders into <body> as a modal dialog with the field focused", () => {
    const { container } = renderSheet();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(container.contains(dialog), "portalled, not inside the caller's tree").toBe(false);
    expect(screen.getByTestId("hero-search")).toHaveFocus();
  });

  it("closes on Escape and on the close button", () => {
    const onClose = vi.fn();
    render(<HeaderSearchSheet open onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("header-search-sheet-close"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("a click on the dimmed backdrop closes it; a click inside does not", () => {
    const onClose = vi.fn();
    render(<HeaderSearchSheet open onClose={onClose} />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("dialog").parentElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("locks the page scroll while open and gives it back on close", () => {
    document.body.style.overflow = "auto";
    const { unmount } = renderSheet();
    expect(document.body.style.overflow).toBe("hidden");
    unmount();
    expect(document.body.style.overflow).toBe("auto");
    document.body.style.overflow = "";
  });

  it("returns focus to the button that opened it", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    try {
      opener.focus(); // the Header focuses its button before opening (iOS taps do not)
      const { unmount } = render(<HeaderSearchSheet open onClose={() => {}} />);
      expect(document.activeElement).not.toBe(opener);
      unmount();
      expect(opener).toHaveFocus();
    } finally {
      opener.remove();
    }
  });

  it("renders nothing while closed", () => {
    render(<HeaderSearchSheet open={false} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

// MEH-3080: a city or category whose name holds the match reads as one line.
// The Row is a flex column, so a highlighted name split into three text parts
// («בית» «לחם» «הגלילית») stacked them one per line (seen in the sheet, 11/12).
describe("MEH-3080 — a highlighted city name stays one line", () => {
  it("the city row holds its name in one inline element", async () => {
    const api = (await import("@/lib/api")).default;
    api.get.mockImplementation(() =>
      Promise.resolve({ data: { producers: [], products: [], categories: [], cities: ["בית לחם הגלילית"] } })
    );
    renderSheet();
    fireEvent.change(screen.getByTestId("hero-search"), { target: { value: "לחם" } });
    const option = await waitFor(() => {
      const cities = within(screen.getByTestId("hero-search-dropdown")).getByRole("group");
      return within(cities).getByRole("option");
    });
    expect(option.textContent).toBe("בית לחם הגלילית");
    const kids = [...option.childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
    expect(kids, "one child, so the flex column cannot stack the parts").toHaveLength(1);
  });
});

// 13/12: the md+ hero photo row was taken out again (ADR-046 row 2); the
// hero renders no business link at any width.
describe("ADR-046 row 2 — the hero links to no business", () => {
  it("has a logo on the photo and one in the sticky row for when the photo leaves", () => {
    render(<HomeHero {...baseProps} />);
    const mark = screen.getByTestId("home-hero-brand-mark");
    const docks = queryAllByAttribute("data-home-search-entry", document.body, /^/);
    expect(docks.some((el) => el.contains(mark)), "the row that docks at the top").toBe(true);
    expect(mark.innerHTML.match(/data-seed-mark/g)).toHaveLength(2); // light and dark theme
    expect(screen.getByTestId("home-photo-logo").innerHTML, "the photo's own logo").toContain("data-seed-mark");
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    fireEvent.click(mark);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
    scrollTo.mockRestore();
  });

  it("renders no photo row and no business link", () => {
    render(<HomeHero {...baseProps} />);
    expect(screen.queryByTestId("hero-photo-row")).toBeNull();
    // One link, the logo's: the cart is in the phone's bottom bar (MEH-4821).
    expect(screen.queryAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/"]);
  });
});

it("the shared sheet prefills the listing query and can edit or clear it locally", () => {
  const onSearch = vi.fn();
  const onClose = vi.fn();
  render(<HeaderSearchSheet open fromProducers initialQuery="גבינה" onSearch={onSearch} onClose={onClose} />);
  const input = screen.getByRole("combobox");
  expect(input).toHaveValue("גבינה");
  fireEvent.change(input, { target: { value: "דבש" } });
  fireEvent.click(screen.getByTestId("hero-search-submit"));
  expect(onSearch).toHaveBeenLastCalledWith("דבש");
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSearch).toHaveBeenLastCalledWith("");
});

it("is the same search bar as the top row: city, then search, then filter, sticky (Sapir 15/12)", () => {
  const onPick = vi.fn();
  const { container } = render(<HomeHero discoveryEntry={{ fulfillment: "all", onPick }} />);
  // Sapir 22/12: one component at both widths, the phone's and (from md) the desktop's.
  const bars = [...container.querySelectorAll("[data-mobile-discovery-cluster]")];
  expect(bars.map((bar) => [...bar.querySelectorAll("button")].map((el) => el.dataset.testid))).toEqual([
    ["home-entry-location", "home-search-entry"],
    ["home-bar-location", "home-search-entry-desktop"],
  ]);
  const place = screen.getByTestId("home-entry-location");
  const search = screen.getByTestId("home-search-entry");
  expect(place.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(place).toHaveAttribute("aria-haspopup", "dialog");
  // The slot docks into the top row on scroll: sticky at 0, above the header.
  expect(container.querySelector("[data-home-search-entry]")).toHaveClass("sticky", "top-0", "z-header");
  expect(onPick).not.toHaveBeenCalled();
  fireEvent.click(place);
  expect(onPick).toHaveBeenCalledTimes(1);
});

it("the search has the docked row to itself: the cart is in the bottom bar (MEH-4821)", () => {
  render(<HomeHero discoveryEntry={{ fulfillment: "all", onPick: vi.fn() }} />);
  expect(screen.getByTestId("home-search-entry")).toBeInTheDocument();
  expect(screen.queryByTestId("header-cart-link")).toBeNull();
});

it.each(["/producers", "/map"])("restores the committed query from %s before the toolbar registers", (path) => {
  const current = window.location.href;
  const query = new URLSearchParams({ q: "לחם מחמצת", city: "חיפה", city_intent: "nearby" });
  try {
    window.history.replaceState(null, "", `${path}?${query}`);
    render(<HeaderSearchSheet open fromProducers={path === "/producers"} fromMap={path === "/map"} onClose={() => {}} />);
    expect(screen.getByRole("combobox")).toHaveValue("לחם מחמצת");
  } finally {
    window.history.replaceState(null, "", current);
  }
});

// MEH-4467: the place button is on the page before the saved-city offer is known.
describe("HomeHero — a tap on the place button before the offer is ready", () => {
  const hero = (savedCity, onPick) => <HomeHero discoveryEntry={{ onPick, savedCity }} />;
  it.each([
    ["applies the offered city", "חיפה", 1, 0],
    ["opens the place dialog when no city is offered", null, 0, 1],
  ])("%s, once, when it is", (_name, city, applied, opened) => {
    const onPick = vi.fn();
    const pickCity = vi.fn();
    const { rerender } = render(hero({ city: null, ready: false, onPick: pickCity }, onPick));
    fireEvent.click(screen.getByTestId("home-entry-location"));
    expect(onPick).not.toHaveBeenCalled();
    rerender(hero({ city, ready: true, onPick: pickCity }, onPick));
    rerender(hero({ city, ready: true, onPick: pickCity }, onPick));
    expect(pickCity).toHaveBeenCalledTimes(applied);
    expect(onPick).toHaveBeenCalledTimes(opened);
  });
});
