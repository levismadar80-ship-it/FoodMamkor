import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import { HomeHero } from "@/app/[locale]/home/HomeHero";
import HeaderSearchSheet from "@/components/HeaderSearchSheet";
import he from "../messages/he.json";

// MEH-1812: HomeHero now mounts EnSearchNotice, which calls useLocale() and
// pulls in LanguageToggle -> @/i18n/navigation. This spec covers HomeHero's own
// behaviour, so the notice is stubbed out rather than dragging the i18n
// navigation stack into it. Its own contract is asserted in
// __tests__/EnSearchNotice.test.jsx, including the /he absence case.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));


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
  return {
    useTranslations: (ns) => (key, vars) => {
      const full = ns ? `${ns}.${key}` : key;
      const raw = lookup(full);
      if (typeof raw !== "string") return full;
      return vars
        ? Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), raw)
        : raw;
    },
  };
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
  // Sapir 13/12 (Fiverr, decision card): the big search is back at the top of
  // the hero, as in production 1.5.46, with its rotating examples. Its circular
  // submit is the zone's one filled-primary control (MEH-1684).
  it("holds ONE search field, with the rotating examples, and ONE filled-primary control (its submit)", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    const zone = screen.getByRole("search");
    // The hero's <section> has no accessible name, so no role query reaches it.
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access -- see above
    expect(container.querySelector("section").contains(zone)).toBe(true);
    expect(screen.getAllByTestId("hero-search")).toHaveLength(1);
    expect(screen.getByTestId("hero-search").getAttribute("placeholder")).toBe(he.home.search.placeholders.q1);
    const filled = filledPrimaryControls(container);
    expect(filled).toHaveLength(1);
    expect(filled[0]).toBe(screen.getByTestId("hero-search-submit"));
  });

  it("comes after the title, the value line, the trust line and the greeting", () => {
    render(<HomeHero {...baseProps} />);
    const zone = screen.getByRole("search");
    for (const id of ["hero-value-line", "trust-lead", "hero-greeting"]) {
      expect(screen.getByTestId(id).compareDocumentPosition(zone) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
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
  // chips and a timed banner). It asks once, in LocationModal, which
  // ADR-046 (12/12) places right under the hero (HomeSectionOrderAdr.test.js
  // holds that order; HomeLocationChip.test.jsx the choices' wiring).
  // Absence pinned here so a second ask cannot creep into the hero itself.
  // Sapir 13/12 (decision card, option א): «איפה אתם?» sits inside the
  // search, at its start, as on Airbnb («Where»); the same pair goes up to
  // the header with the search (Header.test.jsx).
  it("with the page's location, the search holds the location chip at its start, before the field", () => {
    const location = { onNearMe: vi.fn(), onCity: vi.fn(), onPickCity: vi.fn(), cityActive: "חיפה" };
    render(<HomeHero {...baseProps} location={location} />);
    const zone = screen.getByRole("search");
    const chip = screen.getByTestId("home-location-chip");
    expect(zone.contains(chip)).toBe(true);
    expect(chip).toHaveTextContent("משלוח לחיפה");
    expect(chip.compareDocumentPosition(screen.getByTestId("hero-search")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId("home-location-chip")).toHaveLength(1);
  });

  it("holds NO location buttons of its own: no chips row, no delivery CTA", () => {
    render(<HomeHero {...baseProps} />);
    expect(screen.queryByTestId("hero-chips-row")).toBeNull();
    expect(screen.queryByTestId("hero-delivery-cta")).toBeNull();
    // The one button is the search submit.
    expect(screen.queryAllByRole("button")).toEqual([screen.getByTestId("hero-search-submit")]);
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

  // ADR-046 (Sapir 12/12): the one trust line, «בלי מתווך באמצע…», sits right
  // under the value line, as plain text: no seal, no gold, no count.
  it("puts the one trust line right under the value line, and nothing between them", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    const value = screen.getByTestId("hero-value-line");
    const trust = screen.getByTestId("trust-lead");
    expect(container.querySelector("section").contains(trust)).toBe(true);
    expect(trust.textContent).toBe(he.home.trust.lead);
    expect(value.nextElementSibling).toBe(trust);
    expect(trust.compareDocumentPosition(screen.getByTestId("hero-greeting")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("trust-count")).toBeNull();
    expect(trust.querySelector("svg, img")).toBeNull();
  });

  it('no longer renders "איך זה עובד" in the hero zone', () => {
    render(<HomeHero {...baseProps} />);
    expect(screen.queryByText("איך זה עובד")).not.toBeInTheDocument();
  });

  // MEH-3080 (11/12): the line that says what the site is comes right under
  // the title; the greeting is a small tag AFTER it, not words before it.
  it("says what the site is first, and the greeting after, all inside the hero section", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    const section = container.querySelector("section");
    const title = screen.getByRole("heading", { level: 1 });
    const value = screen.getByTestId("hero-value-line");
    const tag = screen.getByTestId("hero-greeting");
    for (const el of [title, value, tag]) expect(section.contains(el)).toBe(true);
    expect(title.textContent).toBe("אוכל מקומי, במקום אחד");
    expect(value.textContent).toBe(he.home.hero.subtitle);
    expect(title.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(value.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The value line carries no greeting word.
    for (const word of Object.values(he.home.hero.greeting)) expect(value.textContent).not.toContain(word);
  });

  it("keeps the title, the value line and the tag centred (Sapir 11/12)", () => {
    render(<HomeHero {...baseProps} />);
    const box = screen.getByTestId("hero-value-line").parentElement;
    expect(box.className.split(/\s+/)).toContain("text-center");
    expect(box.contains(screen.getByTestId("hero-greeting"))).toBe(true);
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
    expect(document.activeElement).toBe(screen.getByTestId("hero-search"));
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
      expect(document.activeElement).toBe(opener);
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
      const el = document.querySelector('[data-testid="hero-search-dropdown"] [role="option"]');
      if (!el) throw new Error("no option yet");
      return el;
    });
    expect(option.textContent).toBe("בית לחם הגלילית");
    const kids = [...option.childNodes].filter((n) => n.nodeType === 1 || n.textContent.trim());
    expect(kids, "one child, so the flex column cannot stack the parts").toHaveLength(1);
  });
});

// 13/12: the md+ hero photo row was taken out again (ADR-046 row 2); the
// hero renders no business link at any width.
describe("ADR-046 row 2 — the hero links to no business", () => {
  it("renders no photo row and no business link", () => {
    const { container } = render(<HomeHero {...baseProps} />);
    expect(screen.queryByTestId("hero-photo-row")).toBeNull();
    expect(container.querySelectorAll("a[href]")).toHaveLength(0);
  });
});

// Sapir 13/12 (Fiverr): the header's search shows on home only once the hero's
// search has scrolled up out of view. HomeHero says so on <html>
// (data-hero-search-past), which Header's CSS reads (Header.test.jsx).
describe("hero search hands over to the header search on scroll", () => {
  let observers;
  beforeEach(() => {
    observers = [];
    globalThis.IntersectionObserver = class {
      constructor(cb) {
        this.cb = cb;
        observers.push(this);
      }
      observe(el) {
        this.el = el;
      }
      disconnect() {}
    };
  });
  afterEach(() => {
    delete globalThis.IntersectionObserver;
    delete document.documentElement.dataset.heroSearchPast;
  });

  const report = (o, bottom, isIntersecting) =>
    act(() => o.cb([{ isIntersecting, boundingClientRect: { bottom }, rootBounds: { top: 0 } }]));

  it("marks <html> while the search is above the screen, and clears it when it comes back or the hero leaves", () => {
    const { unmount } = render(<HomeHero {...baseProps} />);
    const o = observers.find((x) => x.el && x.el.contains(screen.getByTestId("hero-search")));
    expect(o, "the hero search zone is observed").toBeTruthy();
    expect(document.documentElement.hasAttribute("data-hero-search-past")).toBe(false);
    report(o, -10, false);
    expect(document.documentElement.hasAttribute("data-hero-search-past")).toBe(true);
    report(o, 200, true);
    expect(document.documentElement.hasAttribute("data-hero-search-past")).toBe(false);
    report(o, -10, false);
    unmount();
    expect(document.documentElement.hasAttribute("data-hero-search-past")).toBe(false);
  });
});
