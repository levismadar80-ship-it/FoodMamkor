/**
 * MEH-4467: the line above a list of businesses. Its choice (two in a row or one
 * large card) holds for every list and the next visit, the map is one tap away,
 * and the map links back to the list with its filters.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { within, act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import CardPhotoSwipe from "@/components/CardPhotoSwipe";
import ListCount from "@/components/ListCount";
import { CARD_VIEW_KEY, setCardView, useIsLargeCard, useListMap } from "@/lib/card-view";
import { runFlagsScript } from "./helpers/run-flags-script";
import { stored } from "./helpers/stored";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
const products = vi.hoisted(() => ({ data: undefined }));
vi.mock("@/lib/use-api", () => ({
  useApi: (path, { transform }) => ({ data: path === "/search/card-products" && products.data ? transform(products.data) : undefined }),
}));

const show = (ui, messages = he) => render(<NextIntlClientProvider locale="he" messages={messages}>{ui}</NextIntlClientProvider>);
const option = (view) => screen.getByLabelText(he.list_view[view]);
const root = document.documentElement;

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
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
    const toggle = screen.getByTestId("list-view-toggle");
    // One button, and its name is what a tap does (Sapir 31/12).
    expect(toggle).toHaveAccessibleName(he.list_view.large);
    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleName(he.list_view.two);
    expect(root).toHaveAttribute("data-card-view", "large");
    // The next visit: the inline script reads the same key before the first paint.
    delete root.dataset.cardView;
    runFlagsScript();
    expect(root).toHaveAttribute("data-card-view", "large");
    fireEvent.click(toggle);
    expect(stored(CARD_VIEW_KEY)).toBeNull();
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

  it("shows one button, named in both languages", () => {
    for (const messages of [he, en]) {
      const { unmount } = show(<BusinessListBar mapHref="/map" />, messages);
      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.getByRole("button", { name: messages.list_view.large })).toBeInTheDocument();
      // The map is «מפה» in the bottom bar and nowhere else on a phone.
      expect(within(screen.getByTestId("list-view-switch")).queryByRole("link")).toBeNull();
      unmount();
    }
  });
});

describe("the floating map button", () => {
  it("is on wide screens alone: a phone has «מפה» in the line and in the bottom bar", () => {
    show(<BusinessListBar mapHref="/map?category=bread" mapTestId="pill" />);
    expect(screen.getByTestId("pill")).toHaveClass("hidden", "md:inline-flex");
    expect(screen.getByTestId("pill")).toHaveAttribute("href", "/map?category=bread");
  });

  it("is not added where the page had none", () => {
    show(<BusinessListBar mapHref="/map" mapTestId="pill" noFloatingMap />);
    expect(screen.queryByTestId("pill")).toBeNull();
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
  it("links back to the list", () => {
    show(<BusinessListBar listHref="/producers?category=bread" />);
    expect(screen.getByRole("link", { name: he.map.applied.list_view })).toHaveAttribute("href", "/producers?category=bread");
    expect(screen.queryByRole("link", { name: he.nav.map })).toBeNull();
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
  const SHOP = "11111111-1111-4111-8111-111111111111";
  const product = (name, file, extra = {}) => ({ id: "44444444-4444-4444-8444-444444444444", name, image_url: `https://x.test/${file}`, price_min: "25", variants: [], ...extra });
  const swipe = (images) => (
    <NextIntlClientProvider locale="he" messages={he}>
      <CardPhotoSwipe producerId={SHOP} images={images.map((file) => `https://x.test/${file}`)} name="מאפייה" />
    </NextIntlClientProvider>
  );
  const files = () => screen.getAllByRole("img").map((img) => decodeURIComponent(img.getAttribute("src")).split(/[/&?]/).find((part) => part.endsWith(".jpg")));
  const labels = () => screen.queryAllByTestId("card-photo-product").map((label) => label.textContent);
  afterEach(() => { products.data = undefined; });

  it("after the card's own photo come two products with name and price, and no fourth photo", () => {
    products.data = [{ producer_id: SHOP, producer_name: "מאפייה", products: [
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
    products.data = [{ producer_id: SHOP, producer_name: "מאפייה", products: [product("לחם", "a.jpg"), product("עוגה", "p.jpg")] }];
    render(swipe(["a.jpg", "b.jpg"]));
    fireEvent.touchStart(screen.getByTestId("card-photo-swipe"));
    expect(files()).toEqual(["p.jpg", "b.jpg"]);
    expect(labels()).toHaveLength(1);
  });

  it("a business with one photo turns once it has a product, and stays still with none", () => {
    const { rerender } = render(swipe(["a.jpg"]));
    expect(screen.queryByTestId("card-photo-swipe")).toBeNull();
    products.data = [{ producer_id: SHOP, producer_name: "מאפייה", products: [product("עוגה", "p.jpg")] }];
    rerender(swipe(["a.jpg"]));
    expect(screen.getByTestId("card-photo-dots")).toHaveProperty("childElementCount", 2);
    // Over a product the card hides the business's badges; its own photo has them.
    const strip = screen.getByTestId("card-photo-swipe");
    expect(strip).not.toHaveAttribute("data-shows-product");
    Object.defineProperties(strip, { clientWidth: { value: 100 }, scrollLeft: { value: -100 } });
    fireEvent.scroll(strip);
    expect(strip).toHaveAttribute("data-shows-product");
  });

  it("a product whose photo fails under the finger leaves the dot and the badges with the photo that is left", () => {
    products.data = [{ producer_id: SHOP, producer_name: "מאפייה", products: [product("לחם", "p1.jpg"), product("עוגה", "p2.jpg")] }];
    render(swipe(["a.jpg"]));
    const strip = screen.getByTestId("card-photo-swipe");
    fireEvent.touchStart(strip);
    Object.defineProperties(strip, { clientWidth: { value: 100 }, scrollLeft: { value: -200 } });
    fireEvent.scroll(strip);
    // The browser puts the shorter strip on its last photo, «לחם», and may say so a frame later.
    fireEvent.error(screen.getAllByRole("img")[1]);
    expect(screen.getAllByTestId("card-photo-dot").map((dot) => !dot.className.includes("opacity-50"))).toEqual([false, true]);
    expect(strip).toHaveAttribute("data-shows-product");
    expect(labels()).toEqual([expect.stringContaining("לחם")]);
  });

  it("an answer that comes after the first touch does not change the photos under the finger", () => {
    const { rerender } = render(swipe(["a.jpg", "b.jpg"]));
    fireEvent.touchStart(screen.getByTestId("card-photo-swipe"));
    products.data = [{ producer_id: SHOP, producer_name: "מאפייה", products: [product("עוגה", "p.jpg")] }];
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
    const lit = screen.getAllByTestId("card-photo-dot").map((dot) => !dot.className.includes("opacity-50"));
    expect(lit).toEqual([false, true, false]);
    // A photo that does not load leaves the strip, with its dot.
    fireEvent.error(screen.getAllByRole("img")[0]);
    expect(screen.getAllByRole("img")).toHaveLength(1);
    fireEvent.error(screen.getAllByRole("img")[0]);
    expect(screen.queryByTestId("card-photo-dots")).toBeNull();
  });
});
