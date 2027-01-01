import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-2497: EventEntryRow moved out of EventsClient into components/ so the
// home preview can reuse it. Guard the shared row directly, not only through
// a consumer: 0/1 image, free/paid, the experience branch, and `compact`.
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (/** @type {string} */ key) => key }));
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import EventEntryRow, { toEventEntry } from "@/components/EventEntryRow";

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
// A stub that names its props, so where and for what it renders is checkable.
vi.mock("@/components/SaveButton", () => ({
  default: ({ itemType, itemId, variant }) => (
    <button type="button" data-testid={`save-${itemType}`} data-id={String(itemId)} data-variant={variant} />
  ),
}));

const t = (k, vars) => (k === "organizer_line" ? `מארגן: ${vars.name}` : k);
const EVENT = {
  id: 7,
  title: "שוק גלם בכרמל",
  event_date: "2026-11-07",
  event_time: "09:00:00",
  producer_name: "שוק גלם",
  owner_kind: "organizer",
  city: "חיפה",
  category: "שוק",
  price: 0,
  image_url: null,
};
const EXPERIENCE = {
  id: 9,
  title: "קטיף בגולן",
  event_date: "2026-11-10",
  host: { name: "משק ברק" },
  city: "קצרין",
  is_recurring: true,
  recurring_schedule: " כל יום שישי ",
  price_per_person: 80,
  image_url: "https://res.cloudinary.com/demo/image/upload/a.jpg",
};

describe("EventEntryRow", () => {
  // MEH-2546: no row is left without a picture — event photo → the owner's
  // first photo (marked with the owner's initial) → a category tile.
  it("an event with no photo and an owner with none gets the category tile", () => {
    const { container } = render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    const tile = screen.getByTestId("event-row-image");
    expect(tile.getAttribute("data-kind")).toBe("category");
    expect(tile.style.backgroundImage).toBe("");
    expect(tile.querySelector("svg")).toBeTruthy();
    expect(container.querySelector("a").className).toContain("grid-cols-[64px_1fr_auto]");
    expect(screen.getByText("חינם")).toBeTruthy();
    expect(screen.getByText("מארגן: שוק גלם")).toBeTruthy();
    expect(screen.getByText("חיפה")).toBeTruthy();
    expect(container.querySelector("a").getAttribute("href")).toBe("/events/7");
  });

  it("an experience with a photo shows the thumbnail, host, schedule and price", () => {
    const { container } = render(
      <EventEntryRow entry={toEventEntry(EXPERIENCE, "experiences", t)} freeLabel="חינם" />,
    );
    const img = screen.getByTestId("event-row-image");
    expect(img.className).not.toContain("lg:hidden");
    for (const fact of ["משק ברק", "קצרין", "כל יום שישי"]) expect(screen.getByText(fact)).toBeTruthy();
    expect(screen.queryByText("חינם")).toBeNull();
    expect(container.querySelector("a").getAttribute("href")).toBe("/experiences/9");
    expect(container.querySelector("a").className).not.toContain("lg:grid-cols-[104px_1fr]");
  });

  it("an event with no photo falls back to the owner's first photo, marked with the owner's initial", () => {
    const owned = { ...EVENT, owner_image_url: "https://res.cloudinary.com/demo/image/upload/owner.jpg" };
    render(<EventEntryRow entry={toEventEntry(owned, "events", t)} freeLabel="חינם" />);
    const img = screen.getByTestId("event-row-image");
    expect(img.getAttribute("data-kind")).toBe("owner");
    expect(img.style.backgroundImage).toContain("owner.jpg");
    expect(screen.getByTestId("event-row-owner-initial").textContent).toBe("ש");
  });

  it("an owner photo with no owner name shows the photo but no empty initial badge", () => {
    const nameless = {
      ...EVENT,
      producer_name: "  ",
      owner_image_url: "https://res.cloudinary.com/demo/image/upload/owner.jpg",
    };
    render(<EventEntryRow entry={toEventEntry(nameless, "events", t)} freeLabel="חינם" />);
    expect(screen.getByTestId("event-row-image").getAttribute("data-kind")).toBe("owner");
    expect(screen.queryByTestId("event-row-owner-initial")).toBeNull();
  });

  it("a photo URL with a quote or parenthesis stays inside one quoted url()", () => {
    const odd = { ...EVENT, image_url: 'https://cdn.example.com/a b)"c.jpg' };
    render(<EventEntryRow entry={toEventEntry(odd, "events", t)} freeLabel="חינם" />);
    const bg = screen.getByTestId("event-row-image").style.backgroundImage;
    expect(bg).toContain("a b)");
    expect(bg.startsWith('url("')).toBe(true);
  });

  // MEH-3009: the initial marks every picture row, the event's own photo too.
  it("the event's own photo wins over the owner's, still marked with the owner's initial", () => {
    const both = {
      ...EVENT,
      image_url: "https://res.cloudinary.com/demo/image/upload/event.jpg",
      owner_image_url: "https://res.cloudinary.com/demo/image/upload/owner.jpg",
    };
    render(<EventEntryRow entry={toEventEntry(both, "events", t)} freeLabel="חינם" />);
    const img = screen.getByTestId("event-row-image");
    expect(img.getAttribute("data-kind")).toBe("event");
    expect(img.style.backgroundImage).toContain("event.jpg");
    expect(screen.getByTestId("event-row-owner-initial").textContent).toBe("ש");
  });

  it("an experience photo is marked with the host business's initial", () => {
    const hosted = { ...EXPERIENCE, host: { name: "דנה", producer_name: "משק ברק" } };
    render(<EventEntryRow entry={toEventEntry(hosted, "experiences", t)} freeLabel="חינם" />);
    expect(screen.getByTestId("event-row-owner-initial").textContent).toBe("מ");
  });

  it("an experience host with only a personal name gives that initial", () => {
    render(<EventEntryRow entry={toEventEntry(EXPERIENCE, "experiences", t)} freeLabel="חינם" />);
    expect(screen.getByTestId("event-row-owner-initial").textContent).toBe("מ");
  });

  it("a category tile (no picture at all) carries no initial", () => {
    render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    expect(screen.getByTestId("event-row-image").getAttribute("data-kind")).toBe("category");
    expect(screen.queryByTestId("event-row-owner-initial")).toBeNull();
  });

  it("compact moves the picture to a top band from lg instead of dropping it", () => {
    const { container } = render(
      <EventEntryRow entry={toEventEntry(EXPERIENCE, "experiences", t)} freeLabel="חינם" compact />,
    );
    expect(screen.getByTestId("event-row-image").className).toContain("lg:hidden");
    const band = screen.getByTestId("event-row-band");
    expect(band.className).toContain("lg:grid");
    expect(band.style.backgroundImage).toContain("a.jpg");
    expect(container.querySelector("a").className).toContain("lg:grid-cols-[104px_1fr]");
  });

  it("compact with no picture anywhere still gets a category band, not an empty strip", () => {
    render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" compact />);
    const band = screen.getByTestId("event-row-band");
    expect(band.style.backgroundImage).toBe("");
    expect(band.querySelector("svg")).toBeTruthy();
  });

  // MEH-2802: in the home 3-up grid (lg+) a compact row fills its grid cell —
  // wrapper and link h-full, band = row 1, rail+body = row 2, the chip+price
  // row pinned to the bottom. jsdom cannot measure the heights; the geometric
  // half lives in e2e/flows/45-card-grid-equal-height.spec.ts.
  const FILL = {
    wrapper: ["lg:h-full"],
    link: ["lg:h-full", "lg:grid-rows-[auto_1fr]"],
    body: ["lg:flex", "lg:flex-col"],
    title: ["lg:line-clamp-2"],
    footer: ["lg:mt-auto", "lg:pt-3"],
  };
  // The chip row is found by its test id when compact; a full-width row has
  // none, so there it is the body's last child (which is what it is today).
  const partsOf = (container) => {
    const link = container.querySelector("a");
    const body = container.querySelector("h3").parentElement;
    return {
      wrapper: link.parentElement,
      link,
      body,
      title: container.querySelector("h3"),
      footer: container.querySelector("[data-testid='event-row-footer']") ?? body.lastElementChild,
    };
  };

  it("compact fills its grid cell from lg: wrapper, link, body column and a bottom-pinned chip row", () => {
    const { container } = render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" compact />);
    const parts = partsOf(container);
    for (const [part, classes] of Object.entries(FILL)) {
      for (const cls of classes) expect(parts[part].classList.contains(cls), `${part} has ${cls}`).toBe(true);
    }
    expect(parts.footer.getAttribute("data-testid")).toBe("event-row-footer");
    expect(parts.wrapper.getAttribute("data-testid")).toBe("event-row-compact");
    // The phone list keeps its spacing: mt-3 stays as the base class.
    expect(parts.footer.classList.contains("mt-3")).toBe(true);
  });

  it("a full-width row (not compact) carries none of the fill classes or the compact test ids", () => {
    const { container } = render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    const parts = partsOf(container);
    for (const [part, classes] of Object.entries(FILL)) {
      for (const cls of classes) expect(parts[part].classList.contains(cls), `${part} lacks ${cls}`).toBe(false);
    }
    expect(parts.wrapper.className).toBe(
      "relative [container:event-row/inline-size] max-md:mb-3 max-md:overflow-hidden max-md:rounded-xl max-md:bg-surface-card",
    );
    // The container-query classes make the title go around the heart at enlarged text.
    const classes = parts.title.className.split(" ");
    expect(classes.filter((c) => c.startsWith("[@container_event-row_(max-width:14rem)]:before:"))).toHaveLength(3);
    expect(classes.slice(3).join(" ")).toBe("font-headline-md text-lg md:text-2xl font-bold text-text leading-snug");
    expect(container.querySelector("[data-testid='event-row-footer']")).toBeNull();
    expect(container.querySelector("[data-testid='event-row-compact']")).toBeNull();
  });

  // MEH-2804 / ADR-039: one price token for both states — free reads as an
  // offer, not as a footnote. Same class set, Frank Ruhl bold, no italic.
  it("free and paid render the SAME price token (ADR-039)", () => {
    const priceCls = (container) =>
      container.querySelector('[data-testid="event-row-price"]').className.split(/\s+/).sort();
    const free = render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="כניסה חופשית" />);
    const freeCls = priceCls(free.container);
    expect(free.container.querySelector('[data-testid="event-row-price"]').textContent).toBe("כניסה חופשית");
    free.unmount();
    const paid = render(<EventEntryRow entry={toEventEntry({ ...EVENT, price: 60 }, "events", t)} freeLabel="כניסה חופשית" />);
    const paidEl = paid.container.querySelector('[data-testid="event-row-price"]');
    // No forced direction: ₪ sits where it does in every price (24/12).
    expect(paidEl.hasAttribute("dir")).toBe(false);
    expect(paidEl.className.split(/\s+/).sort()).toEqual(freeCls);
    for (const want of ["font-headline-display", "font-bold", "text-base", "md:text-lg", "text-text"]) {
      expect(freeCls, want).toContain(want);
    }
    // MEH-4821: the row spreads chip and price; a price alone stands at its start.
    // An ms-auto on the price left «כניסה חופשית» floating at the far side.
    expect(freeCls).not.toContain("ms-auto");
    expect(paidEl.parentElement.className).toContain("justify-between");
    for (const banned of ["italic", "font-english", "text-sm"]) expect(freeCls, banned).not.toContain(banned);
    paid.unmount();
  });

  it("a description that only repeats the title is not said twice; any other is", () => {
    const text = (description) => {
      const { container, unmount } = render(<EventEntryRow entry={toEventEntry({ ...EVENT, description }, "events", t)} freeLabel="חינם" />);
      const found = container.textContent;
      unmount();
      return found;
    };
    expect(text(EVENT.title).split(EVENT.title)).toHaveLength(2);
    expect(text("טעימות ומוזיקה")).toContain("טעימות ומוזיקה");
  });

  it("a priced workshop says the price is per person; an event and a free workshop do not", () => {
    const price = (row, kind) => {
      const { container, unmount } = render(<EventEntryRow entry={toEventEntry(row, kind, t)} freeLabel="חינם" />);
      const text = container.querySelector('[data-testid="event-row-price"]').textContent;
      unmount();
      return text;
    };
    expect(price(EXPERIENCE, "experiences")).toBe("80\u00A0₪ person");
    expect(price({ ...EXPERIENCE, price_per_person: 0 }, "experiences")).toBe("חינם");
    expect(price({ ...EVENT, price: 60 }, "events")).toBe("60\u00A0₪");
  });

  // MEH-4467: on the desktop list the price follows its chip; in the narrow
  // home cards it stays at the row's end.
  it("the price stands beside the chip on a wide row, at the end in a home card", () => {
    const price = (compact) => {
      const { container, unmount } = render(
        <EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="כניסה חופשית" compact={compact} />,
      );
      const cls = container.querySelector('[data-testid="event-row-price"]').parentElement.className.split(/\s+/);
      unmount();
      return cls;
    };
    expect(price(false)).toContain("md:justify-start");
    expect(price(true)).not.toContain("md:justify-start");
  });

  // MEH-4487 (Sapir 08/12): the time on the date rail is upright Frank Ruhl
  // in the row's accent; Cormorant's thin italic «10:00» read as a fault.
  it("the time is upright Frank Ruhl in the row's accent, never Cormorant italic", () => {
    render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    const time = screen.getByTestId("event-row-time");
    expect(time.textContent).toBe("09:00");
    const cls = time.className.split(/\s+/);
    expect(cls).toContain("font-headline-display");
    expect(cls).toContain("text-primary");
    expect(cls).not.toContain("italic");
    expect(cls).not.toContain("font-english");
  });

  // MEH-2559: the heart rides every row, typed by the row's species, and sits
  // OUTSIDE the row link — a button inside an <a> would follow the link.
  it("an event row carries an event heart beside the link, not inside it", () => {
    const { container } = render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    const heart = screen.getByTestId("save-event");
    expect(heart.getAttribute("data-id")).toBe("7");
    expect(heart.getAttribute("data-variant")).toBe("row");
    expect(container.querySelector("a").contains(heart)).toBe(false);
    expect(screen.queryByTestId("save-experience")).toBeNull();
  });

  it("an experience row carries an experience heart", () => {
    render(<EventEntryRow entry={toEventEntry(EXPERIENCE, "experiences", t)} freeLabel="חינם" />);
    expect(screen.getByTestId("save-experience").getAttribute("data-id")).toBe("9");
    expect(screen.queryByTestId("save-event")).toBeNull();
  });

  it("prints the month, except under a heading that names it (26/12)", () => {
    const entry = toEventEntry(EVENT, "events", t);
    const { unmount } = render(<EventEntryRow entry={entry} freeLabel="free" />);
    expect(screen.getByText("נובמבר")).not.toHaveClass("sr-only");
    unmount();
    render(<EventEntryRow entry={entry} freeLabel="free" underMonth />);
    expect(screen.getByText("נובמבר")).toHaveClass("sr-only");
  });

  // Sapir 01/01/2027: under its own heading the label was printed twice.
  it("a by-arrangement row says so, except under the heading that already did", () => {
    const entry = toEventEntry({ ...EXPERIENCE, by_arrangement: true }, "experiences", t);
    const { unmount } = render(<EventEntryRow entry={entry} freeLabel="free" />);
    expect(screen.getByTestId("event-row-by-arrangement")).toBeTruthy();
    unmount();
    const { container } = render(<EventEntryRow entry={entry} freeLabel="free" underMonth />);
    expect(screen.queryByTestId("event-row-by-arrangement")).toBeNull();
    expect(container.querySelector("a").className).toContain("grid-cols-[1fr_auto]");
  });

  it("a price with no chip before it opens the line", () => {
    render(<EventEntryRow entry={toEventEntry({ ...EVENT, category: "אחר" }, "events", t)} freeLabel="free" />);
    const price = screen.getByTestId("event-row-price");
    expect(price.parentElement.firstElementChild).toBe(price);
    // Nothing pushes it to the far end, where it would stand alone.
    expect(price.className).not.toMatch(/\bms-auto\b/);
  });

  it("draws no tag for «אחר», and still draws a real category", () => {
    const { unmount } = render(<EventEntryRow entry={toEventEntry({ ...EVENT, category: "אחר" }, "events", t)} freeLabel="free" />);
    expect(screen.queryByText("אחר")).toBeNull();
    unmount();
    render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="free" />);
    expect(screen.getByText("שוק")).toBeTruthy();
  });
});

// MEH-4467: a full event is said on its row, by the rule of its sign-up button.
describe("«no places» on a row", () => {
  const FULL = { max_participants: 10, spots_left: 0 };
  it.each([
    ["an event with no place left", "events", { ...EVENT, ...FULL }, true],
    ["a workshop with no place left", "experiences", { ...EXPERIENCE, ...FULL }, true],
    ["every date of a workshop is full", "experiences", { ...EXPERIENCE, max_participants: 10, spots_left: null, sessions: [{ spots_left: 0 }, { spots_left: 0 }] }, true],
    ["one date still has a place", "experiences", { ...EXPERIENCE, max_participants: 10, spots_left: null, sessions: [{ spots_left: 0 }, { spots_left: 1 }] }, false],
    ["one place left", "events", { ...EVENT, max_participants: 10, spots_left: 1 }, false],
    ["no limit", "events", { ...EVENT, max_participants: null, spots_left: null }, false],
    ["nobody signs up, people just come", "events", { ...EVENT, ...FULL, registration_method: "none" }, false],
    ["by arrangement, no date", "experiences", { ...EXPERIENCE, ...FULL, by_arrangement: true }, false],
    ["cancelled", "experiences", { ...EXPERIENCE, ...FULL, is_active: false }, false],
  ])("%s", (_name, tab, row, shown) => {
    render(<EventEntryRow entry={toEventEntry(row, tab, t)} freeLabel="חינם" />);
    expect(Boolean(screen.queryByTestId("event-row-full"))).toBe(shown);
  });
});

// Sapir 28/12/2026: said on the row, as Eventbrite, Meetup and Luma do.
describe("EventEntryRow — few places, and today or tomorrow", () => {
  const TODAY = "2026-11-06";
  const row = (over, tab = "events") =>
    render(<EventEntryRow entry={toEventEntry({ ...(tab === "events" ? EVENT : EXPERIENCE), ...over }, tab, t, TODAY)} freeLabel="חינם" />);

  it.each([
    ["1 left", { max_participants: 10, spots_left: 1 }, true],
    ["3 left", { max_participants: 10, spots_left: 3 }, true],
    ["4 left", { max_participants: 10, spots_left: 4 }, false],
    ["none left", { max_participants: 10, spots_left: 0 }, false],
    ["no limit", { max_participants: null, spots_left: null }, false],
    ["no sign-up", { max_participants: 10, spots_left: 2, registration_method: "none" }, false],
    ["cancelled", { max_participants: 10, spots_left: 2, is_active: false }, false],
  ])("few places: %s", (_, over, said) => {
    row(over);
    expect(Boolean(screen.queryByTestId("event-row-few"))).toBe(said);
  });

  it("a workshop with dates leaves the count to its page", () => {
    row({ max_participants: 10, spots_left: 2, sessions: [{ event_date: "2026-11-10", spots_left: 2 }] }, "experiences");
    expect(screen.queryByTestId("event-row-few")).toBeNull();
  });

  it.each([
    ["2026-11-06", "list.when_today"],
    ["2026-11-07", "list.when_tomorrow"],
    ["2026-11-08", null],
    ["2026-11-05", null],
  ])("the day %s is named %s", (event_date, name) => {
    row({ event_date });
    const near = screen.queryByTestId("event-row-near");
    expect(near?.textContent ?? null).toBe(name);
  });

  it("a recurring workshop with no dates keeps the weekday", () => {
    row({ event_date: TODAY }, "experiences");
    expect(screen.queryByTestId("event-row-near")).toBeNull();
  });

  it("a caller that gives no day (a page made on the server) keeps the weekday", () => {
    render(<EventEntryRow entry={toEventEntry(EVENT, "events", t)} freeLabel="חינם" />);
    expect(screen.queryByTestId("event-row-near")).toBeNull();
  });
});
