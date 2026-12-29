/**
 * «כרטיסייה ללקוחות» (Sapir 26/12/2026): the owner's settings page, the gift
 * line on an order card, and the customer's card.
 *
 * Cells: settings × (never set · on · on with gifts owed · off · read fails ·
 * save refused · no orders on the site · organizer); the order card × (no
 * card · not full · full on a live order · full on another handed order ·
 * marked · undone · failed); the customer × (0 · 1 · many cards) × (one left ·
 * many left · full · stopped). Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { punchCardsOf, withChangedOrder } from "@/lib/punch-card";
import PunchCard from "@/components/public/PunchCard";
import OrderPunchGift from "@/components/dashboard/orders/OrderPunchGift";
import PunchCardPage from "@/app/[locale]/producer/dashboard/punch-card/page";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const { AUTH, ROUTER } = vi.hoisted(() => ({
  AUTH: { user: { id: "u1", role: "producer", producer_kind: "producer" }, loading: false },
  ROUTER: { push: () => {}, replace: () => {} },
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ROUTER,
  usePathname: () => "/producer/dashboard/punch-card",
}));

const T = he.dashboard.producer.punch_card;
/** A field's name, with or without the star or «(לא חובה)» after it. @param {string} name */
const starts = (name) => (/** @type {string} */ text) => text.startsWith(name);
// The page isolates names and gifts in bidi marks; a reader sees none.
const text = (el) => el.textContent.replace(/[\u2066-\u2069]/g, "");
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>,
  );

const NEVER = { active: false, needed: null, reward: null, started_at: null, stopped_at: null, gifts_owed: 0 };
const ON = { active: true, needed: 10, reward: "לחם מחמצת", started_at: "2026-12-01T08:00:00Z", stopped_at: null, gifts_owed: 0 };

function serve({ card = NEVER, enabled = true, fails = false } = {}) {
  api.get.mockImplementation(async (path) => {
    if (path === "/producers/me/punch-card") {
      if (fails) throw new Error("down");
      return { data: card };
    }
    if (path === "/producers/me") return { data: { name: "מאפיית הדוגמה" } };
    return { data: { enabled } };
  });
}
const openPage = async () => {
  const view = wrap(<PunchCardPage />);
  await screen.findByTestId("punch-card-form");
  return view;
};

beforeEach(() => {
  vi.clearAllMocks();
  AUTH.user.producer_kind = "producer";
  ROUTER.replace = vi.fn();
});

describe("the settings page", () => {
  it("never set: waits for a gift, previews it, and saves the card switched on", async () => {
    serve();
    api.put.mockResolvedValue({ data: ON });
    await openPage();
    // No card yet, so nothing to switch: the button switches it on.
    expect(screen.queryByTestId("punch-card-active")).toBeNull();
    expect(screen.getByTestId("punch-card-save").textContent).toContain(T.turn_on);
    expect(screen.getByTestId("punch-card-save").disabled).toBe(true);
    expect(screen.queryByTestId("punch-card-preview")).toBeNull();
    fireEvent.change(screen.getByLabelText(starts(T.reward)), { target: { value: " לחם מחמצת " } });
    expect(text(screen.getByTestId("punch-card-preview"))).toContain("עוד 5 הזמנות למילוי הכרטיסייה. ההטבה: לחם מחמצת");
    fireEvent.click(screen.getByTestId("punch-card-save"));
    await screen.findByTestId("punch-card-since");
    expect(api.put).toHaveBeenCalledWith("/producers/me/punch-card", { active: true, needed: 10, reward: "לחם מחמצת" });
    expect(screen.getByTestId("punch-card-save").disabled).toBe(true);
  });

  it.each(["1", "21", "abc", ""])("«%s» is not a number of orders: says the range and locks the save", async (value) => {
    serve({ card: ON });
    await openPage();
    fireEvent.change(screen.getByLabelText(starts(T.needed)), { target: { value } });
    expect(screen.getByText("מספר בין 2 ל-20")).toBeTruthy();
    expect(screen.getByTestId("punch-card-save").disabled).toBe(true);
  });

  it("while on: says the number only goes down, and warns when the gift changes", async () => {
    serve({ card: ON });
    await openPage();
    expect(screen.getByText(T.needed_down_only)).toBeTruthy();
    expect(screen.queryByText(T.reward_changes_all)).toBeNull();
    fireEvent.change(screen.getByLabelText(starts(T.reward)), { target: { value: "עוגה" } });
    expect(screen.getByText(T.reward_changes_all)).toBeTruthy();
  });

  it("a lower number: says who gets the gift right away", async () => {
    serve({ card: ON });
    await openPage();
    fireEvent.change(screen.getByLabelText(starts(T.needed)), { target: { value: "5" } });
    expect(screen.getByText(T.needed_lowered)).toBeTruthy();
    expect(screen.getByTestId("punch-card-save").disabled).toBe(false);
  });

  it("a higher number: locked while on, and once off says everyone starts a new card", async () => {
    serve({ card: ON });
    await openPage();
    fireEvent.change(screen.getByLabelText(starts(T.needed)), { target: { value: "12" } });
    expect(screen.getByText(T.needed_down_only)).toBeTruthy();
    expect(screen.getByTestId("punch-card-save").disabled).toBe(true);
    fireEvent.click(screen.getByTestId("punch-card-active"));
    expect(screen.getByText(T.needed_raised)).toBeTruthy();
    expect(screen.queryByTestId("punch-card-off-note")).toBeNull();
    expect(screen.getByTestId("punch-card-save").disabled).toBe(false);
  });

  it("switching off says what happens to customers' cards", async () => {
    serve({ card: ON });
    await openPage();
    expect(screen.queryByTestId("punch-card-off-note")).toBeNull();
    fireEvent.click(screen.getByTestId("punch-card-active"));
    expect(screen.getByTestId("punch-card-off-note")).toBeTruthy();
    expect(screen.queryByTestId("punch-card-preview")).toBeNull();
  });

  it.each([[1, "לקוח אחד מילא"], [2, "שני לקוחות מילאו"], [5, "5 לקוחות מילאו"]])("%i gifts owed", async (gifts_owed, says) => {
    serve({ card: { ...ON, gifts_owed } });
    await openPage();
    expect(screen.getByTestId("punch-card-owed").textContent).toContain(says);
  });

  it("no gift owed: no line about it", async () => {
    serve({ card: ON });
    await openPage();
    expect(screen.queryByTestId("punch-card-owed")).toBeNull();
  });

  it("a refused save says why, keeps what was typed, and shows no «saved»", async () => {
    serve({ card: ON });
    api.put.mockRejectedValue({ response: { data: { detail: "אי אפשר להעלות" } } });
    await openPage();
    fireEvent.change(screen.getByLabelText(starts(T.needed)), { target: { value: "8" } });
    fireEvent.click(screen.getByTestId("punch-card-save"));
    expect((await screen.findByTestId("punch-card-error")).textContent).toContain("אי אפשר להעלות");
    expect(screen.getByLabelText(starts(T.needed)).value).toBe("8");
  });

  it("orders on the site are off: says so with a link to switch them on", async () => {
    serve({ card: ON, enabled: false });
    await openPage();
    expect(screen.getByRole("link", { name: "הזמנות באתר" }).getAttribute("href")).toBe("/producer/dashboard/orders");
  });

  it("a failed read shows an error whose button reads again", async () => {
    serve({ fails: true });
    wrap(<PunchCardPage />);
    await screen.findByTestId("punch-card-load-error");
    serve({ card: ON });
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByTestId("punch-card-form")).toBeTruthy();
  });

  it("an organizer is sent to «כלים» and nothing is read", () => {
    AUTH.user.producer_kind = "organizer";
    wrap(<PunchCardPage />);
    expect(ROUTER.replace).toHaveBeenCalledWith("/producer/dashboard/tools");
    expect(api.get).not.toHaveBeenCalled();
  });
});

const O1 = "0a000000-0000-4000-8000-000000000001";
const O2 = "0a000000-0000-4000-8000-000000000002";
// What the server answers: the mark, and the customer's next card.
const ANSWER = {
  order_id: O1, punch_gift_at: "2026-12-27T08:00:00Z", already_given: false,
  punch_card: { stamps: 0, needed: 10, reward: "לחם", gift_order_id: null, last_gift_order_id: O1 },
};
const live = (over = {}) => ({
  id: O2, status: "ready", punch_gift_at: null,
  punch_card: { stamps: 10, needed: 10, reward: "לחם", gift_order_id: O1 }, ...over,
});

describe("the gift on the business's order card", () => {
  it.each([
    ["no card", live({ punch_card: null })],
    ["a card that is not full", live({ punch_card: { stamps: 3, needed: 10, reward: "לחם", gift_order_id: null } })],
    ["an earlier order already handed over", live({ status: "handed" })],
    ["a cancelled order", live({ status: "cancelled" })],
  ])("%s: nothing to do", (_, order) => {
    wrap(<OrderPunchGift order={order} onChanged={() => {}} />);
    expect(screen.queryByTestId("order-punch-gift")).toBeNull();
  });

  it("the handed order that filled the card still asks", () => {
    wrap(<OrderPunchGift order={live({ id: O1, status: "handed" })} onChanged={() => {}} />);
    expect(screen.getByTestId("punch-gift-mark")).toBeTruthy();
  });

  it("marks the order that filled the card, offers an undo, and puts no mark on the order on screen", async () => {
    const onChanged = vi.fn();
    api.post.mockResolvedValue({ data: ANSWER });
    wrap(<OrderPunchGift order={live()} onChanged={onChanged} />);
    expect(text(screen.getByTestId("order-punch-gift"))).toContain("מגיע ללקוח: לחם");
    fireEvent.click(screen.getByTestId("punch-gift-mark"));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/producers/me/product-orders/${O1}/punch-gift`, { given: true }));
    fireEvent.click(await screen.findByTestId("punch-gift-undo"));
    expect(await screen.findByTestId("punch-gift-mark")).toBeTruthy();
    expect(api.post).toHaveBeenLastCalledWith(`/producers/me/product-orders/${O1}/punch-gift`, { given: false });
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: O2, punch_gift_at: null, punch_card: ANSWER.punch_card }));
  });

  it("already marked from another device: says not to give it again, with no undo", async () => {
    api.post.mockResolvedValue({ data: { ...ANSWER, already_given: true } });
    wrap(<OrderPunchGift order={live()} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId("punch-gift-mark"));
    expect(await screen.findByText(T.order.already)).toBeTruthy();
    expect(screen.queryByTestId("punch-gift-undo")).toBeNull();
  });

  it("the customer's other open order stops asking; another customer's does not change", () => {
    const [a, b, c] = [live({ id: "a", customer_phone: "1" }), live({ id: "b", customer_phone: "1" }), live({ id: "c", customer_phone: "2" })];
    const after = withChangedOrder([a, b, c], { ...a, punch_card: ANSWER.punch_card });
    expect(after.map((o) => o.punch_card.gift_order_id)).toEqual([null, null, O1]);
  });

  it("marked on the very order that filled the card: the board gets the answer", async () => {
    const onChanged = vi.fn();
    api.post.mockResolvedValue({ data: ANSWER });
    wrap(<OrderPunchGift order={live({ id: O1, status: "handed" })} onChanged={onChanged} />);
    fireEvent.click(screen.getByTestId("punch-gift-mark"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: O1, status: "handed", punch_gift_at: ANSWER.punch_gift_at })));
  });

  it("a mark that fails says so and keeps the button", async () => {
    api.post.mockRejectedValue(new Error("offline"));
    wrap(<OrderPunchGift order={live()} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId("punch-gift-mark"));
    expect(await screen.findByText(he.dashboard.producer.orders.actions.failed)).toBeTruthy();
    expect(screen.getByTestId("punch-gift-mark")).toBeTruthy();
  });

  it.each([[O1, true], [O2, false]])("a gift already given, the newest mark on %s: undo %s", (last, undo) => {
    wrap(<OrderPunchGift order={live({ id: O1, status: "handed", punch_card: { ...ANSWER.punch_card, last_gift_order_id: last }, punch_gift_at: "2026-12-20T08:00:00Z" })} onChanged={() => {}} />);
    expect(screen.getByTestId("punch-gift-given")).toBeTruthy();
    expect(screen.queryByTestId("punch-gift-undo") !== null).toBe(undo);
  });
});

describe("the customer's card", () => {
  const card = (over = {}) => ({ stamps: 6, needed: 10, reward: "לחם", full: false, active: true, ...over });
  it.each([
    [card(), "עוד 4 הזמנות למילוי הכרטיסייה. ההטבה: לחם"],
    [card({ stamps: 8 }), "עוד שתי הזמנות למילוי הכרטיסייה. ההטבה: לחם"],
    [card({ stamps: 9 }), "עוד הזמנה אחת למילוי הכרטיסייה. ההטבה: לחם"],
    [card({ stamps: 10, full: true }), "הכרטיסייה מלאה. בהזמנה הבאה תקבלו: לחם"],
  ])("%#: says what is left", (c, says) => {
    wrap(<PunchCard name="מאפייה" card={c} />);
    expect(text(screen.getByTestId("punch-card-line"))).toBe(says);
    expect(screen.getByText(`${c.stamps} מתוך 10 הזמנות`)).toBeTruthy();
  });

  it("a stopped card says new orders do not count; a full one is still owed, so it does not", () => {
    const { unmount } = wrap(<PunchCard name="מאפייה" card={card({ active: false })} />);
    expect(screen.getByTestId("punch-card-stopped")).toBeTruthy();
    unmount();
    wrap(<PunchCard name="מאפייה" card={card({ active: false, full: true, stamps: 10 })} />);
    expect(screen.queryByTestId("punch-card-stopped")).toBeNull();
  });

  it("one card for each business, a full one first: 0 · 1 · many", () => {
    const order = (producer_id, punch_card) => ({ producer_id, producer_name: producer_id, punch_card });
    expect(punchCardsOf([])).toEqual([]);
    expect(punchCardsOf([order("a", null)])).toEqual([]);
    expect(punchCardsOf([order("a", card()), order("a", card())])).toHaveLength(1);
    const many = punchCardsOf([order("a", card()), order("b", card({ full: true })), order("c", null)]);
    expect(many.map((c) => c.id)).toEqual(["b", "a"]);
  });
});
