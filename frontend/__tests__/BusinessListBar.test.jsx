/**
 * MEH-4467: the line above a list of businesses. Its choice (two in a row or one
 * large card) holds for every list and the next visit, the map is one tap away,
 * and the way back from the map is Back only while nothing changed there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import CardPhotoSwipe from "@/components/CardPhotoSwipe";
import ListCount from "@/components/ListCount";
import { CARD_VIEW_KEY, noteLeftListForMap, noteMapOpened, setCardView, useIsLargeCard, useListMap } from "@/lib/card-view";
import { runFlagsScript } from "./helpers/run-flags-script";

const back = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, prefetch: _prefetch, ...rest }) => (
    <a href={href} {...rest} onClick={(event) => { rest.onClick?.(event); event.preventDefault(); }}>{children}</a>
  ),
  useRouter: () => ({ back, push: vi.fn(), prefetch: vi.fn() }),
}));
const products = vi.hoisted(() => ({ data: undefined }));
vi.mock("@/lib/use-api", () => ({
  useApi: (path, { transform }) => ({ data: path === "/search/card-products" && products.data ? transform(products.data) : undefined }),
}));
vi.mock("next/image", () => ({ default: ({ fill: _fill, ...props }) => <img {...props} /> }));

/** @type {{ callback: Function, element?: Element }[]} */
let observers = [];
const show = (ui, messages = he) => render(<NextIntlClientProvider locale="he" messages={messages}>{ui}</NextIntlClientProvider>);
const option = (view) => document.querySelector(`[data-view-option="${view}"]`);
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
  cleanup();
  act(() => setCardView("two"));
  noteMapOpened(); // forgets the test before
  back.mockReset();
  localStorage.clear();
  vi.unstubAllGlobals();
  document.querySelectorAll("footer").forEach((el) => el.remove());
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
    document.body.append(Object.assign(document.createElement("footer"), { id: "f" }));
    document.querySelector("#f").setAttribute("data-site-footer", "");
    show(<BusinessListBar mapHref="/map?category=bread" mapTestId="pill" />);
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

describe("«מפה» in the bottom bar", () => {
  it("opens the map of the list on screen, and the plain map once there is none", () => {
    const Tab = () => <i data-testid="tab">{useListMap() ?? "none"}</i>;
    const page = (bar) => <NextIntlClientProvider locale="he" messages={he}><Tab />{bar}</NextIntlClientProvider>;
    const { rerender } = render(page(<BusinessListBar mapHref="/map?category=bread" />));
    expect(screen.getByTestId("tab")).toHaveTextContent("/map?category=bread");
    rerender(page(<BusinessListBar mapHref="/map?category=honey" />));
    expect(screen.getByTestId("tab")).toHaveTextContent("/map?category=honey");
    rerender(page(<BusinessListBar listHref="/producers" />)); // the map itself
    expect(screen.getByTestId("tab")).toHaveTextContent("none");
  });
});

describe("on the map", () => {
  it("marks the map and links both views to the list", () => {
    show(<BusinessListBar listHref="/producers?category=bread" />);
    expect(screen.getByText(he.nav.map)).toHaveAttribute("aria-current", "page");
    expect(option("two")).toHaveAttribute("href", "/producers?category=bread");
    expect(document.querySelector("[data-floating-map]")).toBeNull();
    fireEvent.click(option("large"));
    expect(back).not.toHaveBeenCalled(); // opened directly: a link to the list
    expect(root).toHaveAttribute("data-card-view", "large");
  });

  it("goes Back to a list whose button opened it, unless the search changed there", () => {
    noteLeftListForMap();
    show(<BusinessListBar listHref="/producers" />);
    fireEvent.click(option("two"));
    expect(back).toHaveBeenCalledTimes(1);
    cleanup();
    noteLeftListForMap();
    show(<BusinessListBar listHref="/producers" />);
    window.history.pushState(null, "", "?category=bread");
    fireEvent.click(option("two"));
    expect(back).toHaveBeenCalledTimes(1);
    window.history.replaceState(null, "", "/");
  });

  it("still goes Back after a business was opened from the map and closed, and the filters were written in another order", () => {
    const navigation = { currentEntry: { key: "map" } };
    Object.assign(window, { navigation });
    window.history.replaceState(null, "", "?a=1&b=1");
    noteLeftListForMap();
    show(<BusinessListBar listHref="/producers" />);
    cleanup();
    window.history.replaceState(null, "", "?b=1&a=1");
    show(<BusinessListBar listHref="/producers" />);
    fireEvent.click(option("two"));
    expect(back).toHaveBeenCalledTimes(1);
    cleanup();
    navigation.currentEntry = { key: "another visit" };
    show(<BusinessListBar listHref="/producers" />);
    fireEvent.click(option("two"));
    expect(back).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(window, "navigation");
    window.history.replaceState(null, "", "/");
  });
});

describe("the count", () => {
  it.each([[1, "בית עסק אחד"], [2, "2 בתי עסק"], [34, "34 בתי עסק"]])("says %i once when all are shown", (total, text) => {
    const { container } = show(<ListCount loaded={total} total={total} />);
    expect(container.querySelector("span")).toBeNull();
    expect(container.textContent).toBe(text);
  });
  it("is short on a phone and says how many are shown from md up", () => {
    show(<ListCount loaded={24} total={34} />);
    expect(screen.getByText("34 בתי עסק")).toHaveClass("md:hidden");
    expect(screen.getByText(/24/)).toHaveClass("max-md:hidden");
  });
});

describe("the photos of a large card", () => {
  const SHOP = "11111111-1111-4111-8111-111111111111";
  const product = (name, file, extra = {}) => ({ name, image_url: `https://x.test/${file}`, price_min: "25", variants: [], ...extra });
  const swipe = (images, props = {}) => (
    <NextIntlClientProvider locale="he" messages={he}>
      <CardPhotoSwipe producerId={SHOP} images={images.map((file) => `https://x.test/${file}`)} name="מאפייה" {...props} />
    </NextIntlClientProvider>
  );
  const files = () => screen.getAllByRole("img").map((img) => img.getAttribute("src").split("/").pop());
  const labels = () => screen.queryAllByTestId("card-photo-product").map((label) => label.textContent);
  afterEach(() => { products.data = undefined; });

  it("after the card's own photo come two products with name and price, and no fourth photo", () => {
    products.data = [{ producer_id: SHOP, products: [
      product("לחם מחמצת", "p1.jpg"),
      product("דבש", "p2.jpg", { price_min: null, variants: [{ id: SHOP, name: "קטן", price_agorot: 2500, in_stock: true }, { id: SHOP, name: "גדול", price_agorot: 6000, in_stock: true }] }),
    ] }];
    render(swipe(["a.jpg", "b.jpg", "c.jpg"]));
    fireEvent.touchStart(screen.getByTestId("card-photo-swipe"));
    expect(files()).toEqual(["p1.jpg", "p2.jpg"]);
    expect(labels()[0]).toMatch(/לחם מחמצת.*25/);
    expect(labels()[1]).toMatch(/דבש.*מ-.*25/);
    expect(screen.getAllByRole("img")[0]).toHaveAccessibleName("לחם מחמצת");
  });

  it("one product is followed by the business's other photo, and the cover is not shown twice", () => {
    products.data = [{ producer_id: SHOP, products: [product("לחם", "a.jpg"), product("עוגה", "p.jpg")] }];
    render(swipe(["a.jpg", "b.jpg"]));
    fireEvent.touchStart(screen.getByTestId("card-photo-swipe"));
    expect(files()).toEqual(["p.jpg", "b.jpg"]);
    expect(labels()).toHaveLength(1);
  });

  it("a business with one photo turns once it has a product, and stays still with none", () => {
    const { rerender } = render(swipe(["a.jpg"]));
    expect(screen.queryByTestId("card-photo-swipe")).toBeNull();
    products.data = [{ producer_id: SHOP, products: [product("עוגה", "p.jpg")] }];
    rerender(swipe(["a.jpg"], { aboveBadges: true }));
    expect(screen.getByTestId("card-photo-dots").children).toHaveLength(2);
    expect(screen.getByTestId("card-photo-product")).toHaveClass("bottom-12");
  });

  it("an answer that comes after the first touch does not change the photos under the finger", () => {
    const { rerender } = render(swipe(["a.jpg", "b.jpg"]));
    fireEvent.touchStart(screen.getByTestId("card-photo-swipe"));
    products.data = [{ producer_id: SHOP, products: [product("עוגה", "p.jpg")] }];
    rerender(swipe(["a.jpg", "b.jpg"]));
    expect(files()).toEqual(["b.jpg"]);
  });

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
