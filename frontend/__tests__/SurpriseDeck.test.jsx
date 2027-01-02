/**
 * «הפתיעו אותי» (/surprise): what gets into a round, what the browser keeps,
 * and each state of the page. The swipe itself: SwipeDeck.test.jsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import SurpriseDeck from "@/components/surprise/SurpriseDeck";
import { addLikedCard, LIKED_CARDS_MAX, parseLikedCards, readLikedCards, removeLikedCard } from "@/lib/liked-cards";
import { likedShareText, SHARED_CARDS_MAX } from "@/lib/liked-share-text";
import { showToast } from "@/lib/toast";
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
  it("what fits the answers comes first, its shop's unmarked products are like the rest, and seen waits", () => {
    const of = (key, seller, product) => ({ ...item(key, "product", `b${key}`), sellerId: seller, product });
    const pool = [of("other", "2", { is_vegan: true }), of("shop", "1", {}), of("marked", "1", { is_vegan: true }), of("seen", "1", { is_vegan: true })];
    const deal = (match) => dealRound(pool, { seen: new Set(["seen"]), liked: none, match }).map((card) => card.key);
    const vegan = { diet: "vegan", allergens: [], sellers: new Set(["1"]) };
    expect(deal(vegan)).toEqual(["marked", "other", "shop", "seen"]);
    expect(deal({ ...vegan, sellers: none })).toEqual(["other", "shop", "marked", "seen"]);
    expect(deal(null)).toEqual(["other", "shop", "marked", "seen"]);
  });
  it("a product that declares her allergen goes last, also from a shop that fits; one that says nothing is not put first", () => {
    const of = (key, product, seller = "1") => ({ ...item(key, "product", `b${key}`), sellerId: seller, product });
    const pool = [
      of("sesame", { allergens: ["sesame"] }), of("traces", { allergens: [], may_contain: ["sesame"] }),
      of("other", {}, "2"), of("silent", { allergens: null }), of("free", { allergens: ["milk"] }), of("none", { no_allergens: true }),
    ];
    const match = { diet: "", allergens: ["sesame"], sellers: new Set(["1"]) };
    expect(dealRound(pool, { seen: none, liked: none, match }).map((card) => card.key)).toEqual(["free", "none", "other", "silent", "sesame", "traces"]);
    const seen = new Set(["free", "none", "silent", "other"]);
    expect(dealRound(pool, { seen, liked: none, match }).map((card) => card.key).slice(-2), "last also when the rest was seen").toEqual(["sesame", "traces"]);
  });
  it("«ללא גלוטן» and «ללא לקטוז» put what declares gluten or milk last, though its shop fits", () => {
    const of = (key, product, seller) => ({ ...item(key, "product", `b${key}`), sellerId: seller, product });
    const pool = [of("loaf", { allergens: ["gluten"] }, "1"), of("other", {}, "2"), of("rice", { is_gluten_free: true }, "1"), of("milk", { may_contain: ["milk"], is_lactose_free: true }, "1")];
    const deal = (diet) => dealRound(pool, { seen: none, liked: none, match: { diet, allergens: [], sellers: new Set(["1"]) } }).map((card) => card.key);
    expect(deal("gluten_free")).toEqual(["rice", "other", "milk", "loaf"]);
    expect(deal("lactose_free").at(-1)).toBe("milk");
  });
  it("what she avoids is last also in a short round, after every offer", () => {
    const of = (key, product) => ({ ...item(key, "product", `b${key}`), sellerId: key, product });
    const offers = ["e1", "e2", "e3"].map((key) => item(key, "event"));
    const keys = (pool, diet, allergens) => dealRound(pool, { seen: none, liked: none, match: { diet, allergens, sellers: none } }).map((card) => card.key);
    expect(keys([of("milk", { allergens: ["milk"] }), offers[0]], "lactose_free", [])).toEqual(["e1", "milk"]);
    expect(keys([of("traces", { may_contain: ["sesame"] }), of("silent", { allergens: null }), ...offers], "", ["sesame"])).toEqual(["silent", "e1", "e2", "e3", "traces"]);
  });
  it("an offer she passed waits behind products she did not see, and one that ended since is not dealt", () => {
    const offer = (key, endsAt) => ({ ...item(key, "event", "one"), endsAt });
    const later = new Date("2027-03-01T10:00:00Z");
    const pool = [offer("e1", later), offer("e2", later), item("p1", "product", "one"), item("p2", "product", "one"), item("p3", "product", "two")];
    const now = Date.parse("2027-02-01T10:00:00Z");
    expect(dealRound(pool, { seen: new Set(["e1", "e2"]), liked: none, now }).map((card) => card.key)).toEqual(["p1", "p2", "p3"]);
    expect(dealRound([offer("over", new Date("2027-01-31T10:00:00Z")), item("p")], { seen: none, liked: none, now }).map((card) => card.key)).toEqual(["p"]);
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
  const group = (id, seller, name) => ({ id: uuid(id), title: id, deadline: "2099-01-02T10:00:00", producer_id: seller && uuid(seller), producer_name: name, price_per_unit_group: "60" });
  const event = (id, seller, name) => ({ id: uuid(id), title: id, event_date: "2099-01-02", event_time: "10:00:00", producer_id: seller && uuid(seller), producer_name: name });
  const owners = (round) => round.map((card) => card.business);
  it("one business is one business in every kind: two cards of it, and waiting when she opened it lately", async () => {
    feeds.answers = { [PRODUCTS]: [business("1", ["לחם", "עוגה"]), business("2", ["גבינה"])], "/events/upcoming": [event("סיור", "1", "עסק 1"), event("טעימות", "1", "עסק 1")], "/group-buys": [group("ארגז", "1", "עסק 1")] };
    const pool = await readDeck(null);
    expect(pool).toHaveLength(6);
    const round = dealRound(pool, { seen: none, liked: none });
    expect(owners(round).filter((owner) => owner === uuid("1"))).toHaveLength(2);
    expect(round).toHaveLength(3);
    feeds.answers["/events/upcoming"] = [event("סיור", "1", "עסק 1"), event("טעימות", "3", "עסק 3")];
    const [, first] = dealRound(await readDeck(null), { seen: none, liked: none, known: new Set([uuid("1")]) });
    expect(first.business).toBe(uuid("3"));
  });
  it("two businesses with one name stay two, and an organizer with no business is counted by name", async () => {
    feeds.answers = { [PRODUCTS]: [], "/group-buys": [group("א", "1", "המאפייה"), group("ב", "2", "המאפייה")], "/events/upcoming": [event("ג", null, "המאפייה")] };
    expect(new Set(owners(await readDeck(null)))).toEqual(new Set([uuid("1"), uuid("2"), "name:המאפייה"]));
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
  it("a browser that refuses says so for keeping and for taking off, loses nothing, and the next try works", () => {
    expect(addLikedCard(item("a"))).toBe(true);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(addLikedCard(item("b"))).toBe(false);
    expect(removeLikedCard("b"), "never kept, so nothing failed").toBe(true);
    expect(removeLikedCard("a")).toBe(false);
    full.mockRestore();
    expect(JSON.parse(readLikedCards()).map((one) => one.key)).toEqual(["a"]);
    expect(removeLikedCard("a")).toBe(true);
    expect(addLikedCard(item("b"))).toBe(true);
    expect(JSON.parse(readLikedCards()).map((one) => one.key)).toEqual(["b"]);
  });
});

describe("the page", () => {
  const open = async () => renderHe(<SurpriseDeck />);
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
    expect(readLikedCards()).toBe("[]");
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
    fireEvent.click(screen.getAllByRole("button", { name: /^הסרה/ })[0]);
    fireEvent.click(await screen.findByTestId("surprise-again"));
    expect(await screen.findByTestId("swipe-place"), "what she took off can be dealt again").toHaveTextContent("1 מתוך 1");
  });

  it("the town she answered is the town of the cards, an allergy brings its note, and a failed check is told and can be tried again", async () => {
    saved.city = "תל אביב";
    localStorage.setItem("personal_match_v1", JSON.stringify({ diet: "", allergens: ["sesame"], city: "חיפה", receive: "both" }));
    feeds.answers = { [PRODUCTS]: [business("1", ["לחם"])], "/producers": new Error("down") };
    const told = vi.spyOn(showToast, "error").mockImplementation(() => {});
    await open();
    await screen.findByTestId("swipe-deck");
    expect(feeds.asked).toContainEqual([PRODUCTS, { city: "חיפה" }]);
    expect(feeds.asked).not.toContainEqual([PRODUCTS, { city: "תל אביב" }]);
    expect(screen.getByTestId("surprise-place")).toHaveTextContent("חיפה");
    expect(screen.getByTestId("surprise-allergen-note")).toHaveTextContent("לפי הצהרת בית העסק");
    expect(told, "a visit says nothing").not.toHaveBeenCalled();
    const apply = async () => {
      press("surprise-match");
      fireEvent.click(await screen.findByTestId("personal-match-apply"));
    };
    await apply();
    await waitFor(() => expect(told).toHaveBeenCalledWith("לא הצלחנו לבדוק מה מתאים. אפשר לנסות שוב."));
    const times = () => feeds.asked.filter(([path]) => path === "/producers").length;
    const before = times();
    await apply();
    await waitFor(() => expect(times()).toBe(before + 1));
    told.mockRestore();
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

  it("the kept list goes to WhatsApp as one message: a link for each card, the page itself, and how many were left out", async () => {
    const text = likedShareText(Array.from({ length: SHARED_CARDS_MAX + 2 }, (_, index) => ({ ...item(`c${index}`), who: "עסק" })), "https://site", (key, values) => [key, values?.count].filter(Boolean).join(" "));
    expect(text).toContain("c0, עסק\nhttps://site/c0");
    expect(text).not.toContain(`/c${SHARED_CARDS_MAX}`);
    expect(text).toContain("more 2");
    expect(text.endsWith("https://site/surprise")).toBe(true);

    feeds.answers[PRODUCTS] = [business("1", ["לחם"])];
    const opened = vi.spyOn(window, "open").mockReturnValue(null);
    await open();
    await screen.findByTestId("swipe-deck");
    press("swipe-keep");
    fireEvent.click(await screen.findByTestId("liked-send"));
    const message = new URL(opened.mock.calls[0][0]).searchParams.get("text");
    expect(message).toMatch(/^אהבתי את אלה במהמקור/);
    expect(message).toMatch(/לחם, עסק 1\nhttps?:\/\/\S+shop-1/);
    expect(message).not.toContain("ועוד");
    expect(track).toHaveBeenCalledWith("surprise_shared", { cards: 1 });
    opened.mockRestore();
  });

  it("«התאמה אישית» is here from the first business, and its answers deal a new round that starts with what fits", async () => {
    feeds.answers[PRODUCTS] = [business("1", ["לחם"]), business("2", ["טמפה"], { is_vegan: true })];
    feeds.answers["/producers"] = [{ id: uuid("2") }];
    await open();
    await screen.findByTestId("swipe-deck");
    fireEvent.click(screen.getByRole("button", { name: "התאמה אישית" }));
    fireEvent.click(await screen.findByRole("radio", { name: "טבעוני" }));
    press("personal-match-apply");
    await waitFor(() => expect(feeds.asked).toContainEqual(["/producers", expect.objectContaining({ vegan: true })]));
    expect(await screen.findByTestId("swipe-card")).toHaveTextContent("טמפה");
    expect(screen.getByTestId("swipe-place")).toHaveTextContent("1 מתוך 2");
    expect(screen.getByRole("button", { name: "עריכת ההתאמה" })).toBeInTheDocument();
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
