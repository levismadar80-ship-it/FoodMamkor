/**
 * MEH-4467: the line above a list of businesses. Its choice (two in a row or one
 * large card) holds for every list and the next visit, the map is one tap away,
 * and the map links back to the list with its filters.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import CardPhotoSwipe from "@/components/CardPhotoSwipe";
import ListCount from "@/components/ListCount";
import { CARD_VIEW_KEY, setCardView, useIsLargeCard } from "@/lib/card-view";
import { runFlagsScript } from "./helpers/run-flags-script";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

/** @type {{ callback: Function, element?: Element }[]} */
let observers = [];
const show = (ui, messages = he) => render(<NextIntlClientProvider locale="he" messages={messages}>{ui}</NextIntlClientProvider>);
const option = (view) => screen.getByLabelText(he.list_view[view]);
const root = document.documentElement;

beforeEach(() => {
  observers = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { this.entry = { callback }; observers.push(this.entry); }
    observe(element) { this.entry.element = element; }
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", (query) => ({ matches: query.includes("max-width"), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  act(() => setCardView("two"));
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("the choice of view", () => {
  it("is two in a row until the visitor asks for the large card, and is kept", () => {
    show(<BusinessListBar mapHref="/map">34</BusinessListBar>);
    expect(option("two")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(option("large"));
    expect(option("large")).toHaveAttribute("aria-pressed", "true");
    expect(option("two")).toHaveAttribute("aria-pressed", "false");
    expect(root).toHaveAttribute("data-card-view", "large");
    // The next visit: the inline script reads the same key before the first paint.
    root.removeAttribute("data-card-view");
    runFlagsScript();
    expect(root).toHaveAttribute("data-card-view", "large");
    fireEvent.click(option("two"));
    expect(localStorage.getItem(CARD_VIEW_KEY)).toBeNull();
    expect(root).not.toHaveAttribute("data-card-view");
  });

  it("reaches a card inside a list, and no card on a shelf", () => {
    const Card = () => <i>{useIsLargeCard() ? "large" : "small"}</i>;
    show(<><BusinessCardGrid data-testid="list"><Card /></BusinessCardGrid><div data-testid="shelf"><Card /></div></>);
    expect(screen.getByTestId("list")).toHaveTextContent("small");
    act(() => setCardView("large"));
    expect(screen.getByTestId("list")).toHaveTextContent("large");
    expect(screen.getByTestId("shelf")).toHaveTextContent("small");
  });

  it("names its buttons in both languages", () => {
    for (const messages of [he, en]) {
      const { unmount } = show(<BusinessListBar mapHref="/map" />, messages);
      expect(screen.getByRole("button", { name: messages.list_view.two })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: messages.list_view.large })).toBeInTheDocument();
      expect(screen.getByTestId("list-view-map")).toHaveAccessibleName(messages.nav.map);
      expect(screen.getByTestId("list-view-map")).toHaveAttribute("href", "/map");
      unmount();
    }
  });
});

describe("the floating map button on a phone", () => {
  const scrolled = (top, isIntersecting = false) =>
    act(() => observers[0].callback([{ isIntersecting, boundingClientRect: { top } }]));
  const pill = () => screen.getByTestId("pill");

  it("shows only while the line is above the screen and the footer is not on it", () => {
    show(<><footer data-site-footer="" /><BusinessListBar mapHref="/map?category=bread" mapTestId="pill" /></>);
    expect(pill()).toHaveClass("hidden");
    scrolled(900); // still below the screen
    expect(pill()).toHaveClass("hidden");
    scrolled(-40);
    expect(pill()).toHaveClass("inline-flex");
    expect(pill()).toHaveAttribute("href", "/map?category=bread");
    act(() => observers[1].callback([{ isIntersecting: true }]));
    expect(pill()).toHaveClass("hidden");
    act(() => observers[1].callback([{ isIntersecting: false }]));
    scrolled(200, true);
    expect(pill()).toHaveClass("hidden");
  });

  it("is not added to a wide screen where the page had none", () => {
    show(<BusinessListBar mapHref="/map" mapTestId="pill" phoneOnlyMap />);
    expect(pill()).toHaveClass("md:hidden");
  });
});

describe("on the map", () => {
  it("marks the map and links both views to the list", () => {
    show(<BusinessListBar listHref="/producers?category=bread" />);
    expect(screen.getByText(he.nav.map)).toHaveAttribute("aria-current", "page");
    expect(option("two")).toHaveAttribute("href", "/producers?category=bread");
    expect(screen.queryByRole("link", { name: he.nav.map })).toBeNull();
    fireEvent.click(option("large"));
    expect(root).toHaveAttribute("data-card-view", "large");
  });
});

describe("the count", () => {
  it.each([[1, "בית עסק אחד"], [2, "2 בתי עסק"], [34, "34 בתי עסק"]])("says %i once when all are shown", (total, text) => {
    const { container } = show(<ListCount loaded={total} total={total} />);
    expect(container.innerHTML).toBe(text); // the words alone, no phone and wide pair
  });
  it("is short on a phone and says how many are shown from md up", () => {
    show(<ListCount loaded={24} total={34} />);
    expect(screen.getByText("34 בתי עסק")).toHaveClass("md:hidden");
    expect(screen.getByText(/24/)).toHaveClass("max-md:hidden");
  });
});

describe("the photos of a large card", () => {
  it("loads another photo only once a finger is on the card, and marks where it is", () => {
    show(<CardPhotoSwipe images={["https://x.test/a.jpg", "https://x.test/b.jpg", "https://x.test/c.jpg"]} name="מאפייה" />);
    const strip = screen.getByTestId("card-photo-swipe");
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    fireEvent.touchStart(strip);
    expect(screen.getAllByRole("img")).toHaveLength(2);
    Object.defineProperties(strip, { clientWidth: { value: 100 }, scrollLeft: { value: -100 } });
    fireEvent.scroll(strip);
    const lit = [...screen.getByTestId("card-photo-dots").children].map((dot) => !dot.className.includes("opacity-50"));
    expect(lit).toEqual([false, true, false]);
    // A photo that does not load leaves the strip, with its dot.
    fireEvent.error(screen.getAllByRole("img")[0]);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    fireEvent.error(screen.getAllByRole("img")[0]);
    expect(screen.queryByTestId("card-photo-dots")).toBeNull();
  });
});
