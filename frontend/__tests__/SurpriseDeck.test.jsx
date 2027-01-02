/**
 * «הפתיעו אותי» (/surprise): what gets into a round, what the browser keeps,
 * and each state of the page. The swipe itself: SwipeDeck.test.jsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import { addLikedCard, LIKED_CARDS_KEY, LIKED_CARDS_MAX, parseLikedCards, readLikedCards } from "@/lib/liked-cards";
import { dealRound, readDeck, ROUND_SIZE } from "@/lib/surprise-deck";

const feeds = vi.hoisted(() => ({ answers: {}, asked: [] }));
const track = vi.hoisted(() => vi.fn());
const saved = vi.hoisted(() => ({ city: null }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original()),
  default: {
    get: vi.fn(async (path, config) => {
      feeds.asked.push([path, config?.params ?? null]);
      const answer = feeds.answers[path.split("?")[0]];
      if (answer instanceof Error) throw answer;
      return { data: typeof answer === "function" ? answer(config?.params) : (answer ?? []) };
    }),
  },
}));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent: track }));
vi.mock("@/lib/use-user-city", async (original) => ({ ...(await original()), useUserCityInRender: () => saved.city }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/surprise",
}));

const PRODUCTS = "/search/card-products";
const uuid = (text) => `00000000-0000-4000-8000-${[...text].map((letter) => letter.codePointAt(0).toString(16)).join("").slice(-12).padStart(12, "0")}`;
const business = (id, names, more = {}) => ({
  producer_id: uuid(id), producer_name: `עסק ${id}`, producer_slug: `shop-${id}`, producer_city: "חיפה",
  products: names.map((name) => ({ id: uuid(name), name, image_url: "https://res.cloudinary.com/demo/image/upload/a.jpg", price_min: "25", variants: [], contains_alcohol: false, ...more })),
});
const item = (key, type = "product", owner = key) => ({ key, type, title: key, href: `/${key}`, image: null, who: owner, city: null, business: owner });
const none = new Set();

beforeEach(() => {
  feeds.answers = {};
  feeds.asked.length = 0;
  saved.city = null;
  track.mockClear();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("dealRound", () => {
  it("is twelve cards at most, two of a business, offers among them", () => {
    const pool = [
      ...Array.from({ length: 30 }, (_, index) => item(`p${index}`, "product", `b${index % 10}`)),
      ...Array.from({ length: 8 }, (_, index) => item(`o${index}`, "groupBuy", `g${index}`)),
    ];
    const round = dealRound(pool, { seen: none, liked: none });
    expect(round).toHaveLength(ROUND_SIZE);
    expect(round.flatMap((card, index) => (card.type === "product" ? [] : [index]))).toEqual([1, 4, 7, 10]);
    const counts = Object.values(Object.groupBy(round, (card) => card.business)).map((cards) => cards.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(2);
  });
  it("starts with what was not seen, and never repeats what was liked", () => {
    const pool = ["a", "b", "c"].map((key) => item(key));
    expect(dealRound(pool, { seen: new Set(["a"]), liked: new Set(["b"]) }).map((card) => card.key)).toEqual(["c", "a"]);
  });
  it("a business she opened lately waits behind the others, and the offer that ends first comes first", () => {
    const ends = (key, day) => ({ ...item(key, "groupBuy"), endsAt: new Date(`2027-02-0${day}T10:00:00Z`) });
    const round = dealRound([item("met"), item("new"), ends("late", 5), ends("soon", 1)], { seen: none, liked: none, known: new Set(["met"]) });
    expect(round.map((card) => card.key)).toEqual(["new", "soon", "met", "late"]);
  });
  it("only offers, or nothing, is still a round", () => {
    expect(dealRound([item("x", "event"), item("y", "rescue")], { seen: none, liked: none })).toHaveLength(2);
    expect(dealRound([], { seen: none, liked: none })).toEqual([]);
  });
});

describe("readDeck", () => {
  it("asks for her town, leads to the shop, and leaves alcohol out", async () => {
    feeds.answers[PRODUCTS] = [business("1", ["לחם"]), business("2", ["יין"], { contains_alcohol: true })];
    const deck = await readDeck("חיפה");
    expect(feeds.asked).toContainEqual([PRODUCTS, { city: "חיפה" }]);
    expect(deck).toHaveLength(1);
    expect(deck[0]).toMatchObject({ key: `product-${uuid("לחם")}`, type: "product", who: "עסק 1", city: "חיפה" });
    expect(deck[0].href).toContain("shop-1");
  });
  it("an offer list that fails does not take the products with it; the products' own failure is told", async () => {
    feeds.answers = { [PRODUCTS]: [business("1", ["לחם"])], "/events": new Error("down"), "/experiences": new Error("down"), "/group-buys": new Error("down") };
    await expect(readDeck(null)).resolves.toHaveLength(1);
    feeds.answers[PRODUCTS] = new Error("down");
    await expect(readDeck(null)).rejects.toThrow("down");
  });
});

describe("liked cards", () => {
  const now = Date.parse("2027-01-02T10:00:00Z");
  const card = { key: "k", type: "rescue", title: "סל", href: "/rescue/1" };
  it("an offer leaves when it ends; a garbled or foreign one is never drawn", () => {
    const read = (list) => parseLikedCards(JSON.stringify(list), now).map((kept) => kept.key);
    expect(read([{ ...card, until: "2027-01-02T09:00:00Z" }, { ...card, key: "later", until: "2027-01-02T11:00:00Z" }])).toEqual(["later"]);
    expect(read([{ ...card, href: "https://evil.example" }, { ...card, href: "//evil.example" }, { ...card, href: "javascript:alert(1)" }, null, 3])).toEqual([]);
    expect(parseLikedCards("{not json", now)).toEqual([]);
    expect(parseLikedCards('{"a":1}', now)).toEqual([]);
  });
  it("keeps the newest fifty, each once, and says when the browser refused", () => {
    for (let index = 0; index < LIKED_CARDS_MAX + 2; index += 1) addLikedCard(item(`c${index}`));
    addLikedCard(item("c10"));
    const kept = JSON.parse(readLikedCards());
    expect(kept).toHaveLength(LIKED_CARDS_MAX);
    expect(kept[0].key).toBe("c10");
    expect(new Set(kept.map((one) => one.key)).size).toBe(LIKED_CARDS_MAX);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(addLikedCard(item("z"))).toBe(false);
    full.mockRestore();
  });
});

describe("the page", () => {
  const open = async () => {
    const { default: SurpriseDeck } = await import("@/components/surprise/SurpriseDeck");
    return renderHe(<SurpriseDeck />);
  };
  const press = (id) => fireEvent.click(screen.getByTestId(id));

  it("right keeps the card under the deck, undo takes it back, and each is counted", async () => {
    feeds.answers[PRODUCTS] = [business("1", ["לחם"]), business("2", ["גבינה"])];
    await open();
    await screen.findByTestId("swipe-deck");
    expect(track).toHaveBeenCalledWith("surprise_viewed", { cards: 2, in_city: false });
    press("swipe-keep");
    const list = await screen.findByTestId("liked-cards");
    expect(within(list).getAllByTestId("liked-card")).toHaveLength(1);
    expect(track).toHaveBeenCalledWith("surprise_swiped", { direction: "right", kind: "product", place: 1 });
    press("swipe-undo");
    await waitFor(() => expect(screen.queryByTestId("liked-cards")).toBeNull());
    press("swipe-pass");
    expect(localStorage.getItem(LIKED_CARDS_KEY)).toBe("[]");
  });

  it("a vegan product says so beside its price; gluten and lactose are not said here", async () => {
    feeds.answers[PRODUCTS] = [business("1", ["טמפה"], { is_vegan: true, is_vegetarian: true, is_gluten_free: true })];
    await open();
    const card = await screen.findByTestId("swipe-card");
    expect(card).toHaveTextContent("טבעוני");
    expect(card).not.toHaveTextContent("צמחוני");
    expect(card).not.toHaveTextContent("גלוטן");
  });

  it("a workshop with two places left says it, and a full one does not come", async () => {
    const workshop = (id, spots) => ({ id: uuid(id), title: id, event_date: "2099-01-02", event_time: "10:00:00", spots_left: spots, max_participants: 10 });
    feeds.answers["/experiences"] = [workshop("נשאר", 2), workshop("מלא", 0)];
    await open();
    expect(await screen.findByTestId("swipe-place")).toHaveTextContent("1 מתוך 1");
    expect(screen.getByTestId("swipe-card")).toHaveTextContent("נשארו 2 מקומות");
  });

  it("the end offers another round, which does not bring back what was kept", async () => {
    feeds.answers[PRODUCTS] = [business("1", ["לחם"]), business("2", ["גבינה"])];
    await open();
    await screen.findByTestId("swipe-deck");
    press("swipe-keep");
    press("swipe-pass");
    fireEvent.click(await screen.findByTestId("surprise-again"));
    expect(await screen.findByTestId("swipe-place")).toHaveTextContent("1 מתוך 1");
    press("swipe-keep");
    fireEvent.click(await screen.findByTestId("surprise-again"));
    expect(await screen.findByText("כבר שמרתם את כל מה שיש כאן")).toBeInTheDocument();
  });

  it("a town with few cards offers the whole country at the end, and can be left at once", async () => {
    saved.city = "חיפה";
    feeds.answers[PRODUCTS] = (params) => (params ? [business("1", ["לחם"])] : [business("1", ["לחם"]), business("2", ["גבינה"])]);
    await open();
    await screen.findByTestId("swipe-deck");
    expect(screen.getByTestId("surprise-place")).toHaveTextContent("חיפה");
    press("swipe-pass");
    fireEvent.click(await screen.findByTestId("surprise-everywhere"));
    await waitFor(() => expect(screen.getByTestId("swipe-place")).toHaveTextContent("1 מתוך 2"));
    expect(screen.getByTestId("surprise-place")).toHaveTextContent("מכל הארץ");
  });

  it("nothing to show leads to the businesses; a failed read can be tried again", async () => {
    const { unmount } = await open();
    expect(await screen.findByText("אין כרגע מה להציג")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לכל בתי העסק" })).toHaveAttribute("href", "/producers");
    unmount();
    feeds.answers[PRODUCTS] = new Error("down");
    await open();
    const failed = await screen.findByTestId("surprise-error");
    feeds.answers[PRODUCTS] = [business("1", ["לחם"])];
    fireEvent.click(within(failed).getByRole("button"));
    expect(await screen.findByTestId("swipe-deck")).toBeInTheDocument();
  });
});
