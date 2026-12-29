/**
 * MEH-4467: the connection drops after the order reached the server. The buyer
 * reads that no answer came, tries again, and it stays one order: the second
 * try carries the first one's key, also after she closed the sheet or
 * reloaded. An edited cart is a different order and gets its own key.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import en from "@/messages/en.json";
import he from "@/messages/he.json";

const { push, auth } = vi.hoisted(() => ({
  push: vi.fn(),
  auth: { user: { id: "u1", name: "דנה לוי", phone: "+972501234567", phone_verified: true } },
}));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth }));

import api from "@/lib/api";
import CustomRequestSheet from "@/components/public/CustomRequestSheet";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { SEND_KEY_MAX_AGE_MS, forgetSendMemory, sendOnce } from "@/lib/send-once";
import { addDays } from "@/lib/order-date";
import { israelToday } from "@/lib/israel-date";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const SENT = { data: { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) } };
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678",
  products: [{
    id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
    price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
  }],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false };
const words = he.producer.detail.order_sheet;

/** What each send answers, in order; a quote always answers. */
let answers = [];
const sends = (url = "/product-orders") => vi.mocked(api.post).mock.calls.filter(([to]) => to === url).map(([, body]) => body);

const show = (sheet) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{sheet}</NextIntlClientProvider>);
const openSheet = (qty = 1) => show(<OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: qty }} onClose={() => {}} />);

async function send() {
  await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
  fireEvent.submit(screen.getByTestId("order-sheet"));
}

beforeEach(() => {
  localStorage.clear();
  forgetOrderDrafts();
  forgetSendMemory();
  push.mockReset();
  vi.mocked(api.post).mockReset();
  vi.mocked(api.post).mockImplementation(async (url) => {
    if (url === "/product-orders/quote") return { data: QUOTE };
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  });
});

const dropped = () => new Error("Network Error");
const refused = () => Object.assign(new Error("409"), { response: { status: 409, data: {} } });

describe("an order whose answer got lost", () => {
  it("is sent again with the same key after the sheet was closed and opened", async () => {
    answers = [dropped(), SENT];
    const { unmount } = openSheet();
    await send();
    expect(await screen.findByText(words.no_answer)).toBeTruthy();
    unmount();
    openSheet();
    await send();
    await waitFor(() => expect(push).toHaveBeenCalled());
    const [one, two] = sends();
    expect(two.idempotency_key).toBe(one.idempotency_key);
  });

  it("gets a new key when she changed the cart, so the old order never comes back for it", async () => {
    answers = [dropped(), SENT];
    const { unmount } = openSheet(1);
    await send();
    await screen.findByText(words.no_answer);
    unmount();
    openSheet(2);
    await send();
    await waitFor(() => expect(sends()).toHaveLength(2));
    const [one, two] = sends();
    expect(two.idempotency_key).not.toBe(one.idempotency_key);
  });

  it("stays the first order when she edited it, sent, and changed it back", async () => {
    answers = [dropped(), dropped(), SENT];
    for (const [index, qty] of [1, 2, 1].entries()) {
      const { unmount } = openSheet(qty);
      await send();
      await waitFor(() => expect(sends()).toHaveLength(index + 1));
      if (index < 2) await screen.findByText(words.no_answer);
      unmount();
    }
    const [one, edited, back] = sends();
    expect(back.idempotency_key).toBe(one.idempotency_key);
    expect(edited.idempotency_key).not.toBe(one.idempotency_key);
  });

  it("starts a new order after one that went through, even an equal one", async () => {
    answers = [SENT, SENT];
    const { unmount } = openSheet();
    await send();
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    unmount();
    openSheet();
    await send();
    await waitFor(() => expect(sends()).toHaveLength(2));
    const [one, two] = sends();
    expect(two.idempotency_key).not.toBe(one.idempotency_key);
  });

  it("says «לא נשלחה» only when the server refused it", async () => {
    answers = [refused()];
    openSheet();
    await send();
    expect(await screen.findByText(words.failed)).toBeTruthy();
    expect(screen.queryByText(words.no_answer)).toBeNull();
  });

  it("holds for a custom request too", async () => {
    answers = [dropped(), SENT];
    // eslint-disable-next-line no-restricted-syntax -- a test body, never painted by the server
    const draft = { day: addDays(israelToday(), 5), guests: "10", text: "עוגה ליום הולדת", fulfilment: "pickup" };
    const sheet = () => <CustomRequestSheet producer={{ id: PRODUCER, name: "מאפייה" }} leadDays={2} ways={["pickup"]} draft={draft} onClose={() => {}} />;
    const { unmount } = show(sheet());
    fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    expect(await screen.findByText(words.no_answer)).toBeTruthy();
    unmount();
    show(sheet());
    fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    await waitFor(() => expect(sends("/product-orders/custom")).toHaveLength(2));
    const [one, two] = sends("/product-orders/custom");
    expect(two.idempotency_key).toBe(one.idempotency_key);
  });
});

describe("the site she orders on", () => {
  // Her order emails come in this language, so a form that forgets to say it sends Hebrew ones.
  const forms = {
    "/product-orders": () => <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />,
    "/product-orders/custom": () => (
      <CustomRequestSheet
        producer={{ id: PRODUCER, name: "Bakery" }}
        leadDays={2}
        ways={["pickup"]}
        // eslint-disable-next-line no-restricted-syntax -- a test body, never painted by the server
        draft={{ day: addDays(israelToday(), 5), guests: "10", text: "Birthday cake", fulfilment: "pickup" }}
        onClose={() => {}}
      />
    ),
  };

  it.each([
    ["/product-orders", "en", { params: { locale: "en" } }],
    ["/product-orders", "he", {}],
    ["/product-orders/custom", "en", { params: { locale: "en" } }],
    ["/product-orders/custom", "he", {}],
  ])("%s on /%s is sent with %j", async (form, locale, options) => {
    answers = [SENT];
    render(
      <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : he} timeZone="Asia/Jerusalem">
        {forms[form]()}
      </NextIntlClientProvider>,
    );
    if (form === "/product-orders") await send();
    else fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const orders = vi.mocked(api.post).mock.calls.filter(([to]) => to === form);
    expect(orders.map(([, , sentWith]) => sentWith)).toEqual([options]);
  });
});

describe("sendOnce", () => {
  const body = { producer_id: PRODUCER, phone: "0501234567", customer_name: "דנה", code: "111111", items: [{ product_id: "a", qty: 1 }, { product_id: "b", qty: 2 }] };
  const fails = (status) => Object.assign(new Error("x"), status ? { response: { status } } : {});
  /** Send and give back the key the server saw; `error` is what it answered. */
  async function keyOf(change = {}, { error = fails(), now } = {}) {
    let key = "";
    const post = async (sent) => {
      key = sent.idempotency_key;
      if (error) throw error;
    };
    await sendOnce({ kind: "order", body: { ...body, ...change }, now }, post).catch(() => {});
    return key;
  }
  beforeEach(forgetSendMemory);

  it("matches the same order with a fresh code, the phone written another way, or the products picked in another order", async () => {
    const first = await keyOf();
    expect(await keyOf({ code: "222222" })).toBe(first);
    expect(await keyOf({ phone: "+972 50-123-4567" })).toBe(first);
    expect(await keyOf({ items: body.items.toReversed() })).toBe(first);
    expect(await keyOf({ customer_name: "רות" })).not.toBe(first);
  });

  it("matches the same order after its price changed, so a lost answer is still found (MEH-3216)", async () => {
    const first = await keyOf({ expected_total_agorot: 5600 });
    expect(await keyOf({ expected_total_agorot: 8000 })).toBe(first);
  });

  it("sends from a browser without Array.toSorted (Chrome before 110, Firefox before 115)", async () => {
    const own = Object.getOwnPropertyDescriptor(Array.prototype, "toSorted");
    delete Array.prototype.toSorted;
    try {
      expect(await keyOf()).not.toBe("");
    } finally {
      Object.defineProperty(Array.prototype, "toSorted", own);
    }
  });

  it("survives a reload", async () => {
    const first = await keyOf();
    forgetSendMemory();
    expect(await keyOf()).toBe(first);
  });

  it("still matches when the browser blocks storage", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    const spies = ["getItem", "setItem", "removeItem"].map((name) => vi.spyOn(Storage.prototype, name).mockImplementation(blocked));
    const first = await keyOf();
    expect(await keyOf()).toBe(first);
    for (const spy of spies) spy.mockRestore();
  });

  it("still matches when the storage is full and holds an older order", async () => {
    await keyOf({ customer_name: "רות" });
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const first = await keyOf();
    expect(await keyOf()).toBe(first);
    full.mockRestore();
  });

  it("keeps the key past the server's ten minutes, so the server can say «already sent»; a day later it is a new order", async () => {
    const now = Date.UTC(2026, 10, 20, 8);
    const first = await keyOf({}, { now });
    expect(await keyOf({}, { now: now + 11 * 60_000 })).toBe(first);
    expect(await keyOf({}, { now: now + SEND_KEY_MAX_AGE_MS })).not.toBe(first);
  });

  it("drops the key after an answer or a 409, and keeps it after any other failure", async () => {
    const first = await keyOf();
    for (const status of [401, 422, 429, 500]) expect(await keyOf({}, { error: fails(status) })).toBe(first);
    expect(await keyOf({}, { error: fails(409) })).toBe(first);
    const second = await keyOf({}, { error: null });
    expect(second).not.toBe(first);
    expect(await keyOf()).not.toBe(second);
  });

  it("does not drop the key of a newer order that another tab is waiting on", async () => {
    let settled = "";
    await sendOnce({ kind: "order", body }, async () => {
      settled = await keyOf({ customer_name: "רות" });
    });
    expect(await keyOf({ customer_name: "רות" })).toBe(settled);
  });

  /** A server that saves by key; `answers: false` saves and loses the answer. */
  function server() {
    const saved = new Map();
    const post = (answers) => async (sent) => {
      if (!saved.has(sent.idempotency_key)) saved.set(sent.idempotency_key, sent.customer_name);
      if (!answers) throw fails();
      return saved.get(sent.idempotency_key);
    };
    return { saved, send: (name, answers) => sendOnce({ kind: "order", body: { ...body, customer_name: name } }, post(answers)).catch(() => null) };
  }

  it("three orders with lost answers, each sent again in any order, stay three", async () => {
    const { saved, send: sendTo } = server();
    for (const name of ["א", "ב", "ג"]) await sendTo(name, false);
    for (const name of ["ב", "א", "ג"]) expect(await sendTo(name, true)).toBe(name);
    expect([...saved.values()]).toEqual(["א", "ב", "ג"]);
    // Settled: the same basket again is an order she wants, a fourth one.
    await sendTo("א", true);
    expect(saved.size).toBe(4);
  });

  it.each([
    ["is full", ["setItem"]],
    ["is blocked", ["getItem", "setItem", "removeItem"]],
  ])("counts the same when the storage %s", async (_, names) => {
    const spies = names.map((name) =>
      vi.spyOn(Storage.prototype, name).mockImplementation(() => {
        throw new Error("refused");
      }),
    );
    const { saved, send: sendTo } = server();
    for (const [who, answers] of [["א", false], ["ב", false], ["א", true], ["ב", true], ["א", true]]) await sendTo(who, answers);
    for (const spy of spies) spy.mockRestore();
    expect([...saved.values()]).toEqual(["א", "ב", "א"]);
  });

  it("two tabs with two carts keep both keys, and a tab that settles leaves the other's", async () => {
    vi.resetModules();
    const otherTab = await import("@/lib/send-once");
    const { saved } = server();
    const lose = async (sent) => {
      saved.set(sent.idempotency_key, sent.customer_name);
      throw fails();
    };
    const answer = async (sent) => saved.set(sent.idempotency_key, sent.customer_name);
    const order = (name) => ({ kind: "order", body: { ...body, customer_name: name } });
    await sendOnce(order("א"), lose).catch(() => {});
    await otherTab.sendOnce(order("ב"), lose).catch(() => {});
    await sendOnce(order("א"), answer);
    await otherTab.sendOnce(order("ב"), answer);
    expect([...saved.values()]).toEqual(["א", "ב"]);
  });

  it("two tabs that send at the same moment keep both keys, also when their writes interleave", async () => {
    vi.resetModules();
    const otherTab = await import("@/lib/send-once");
    const { saved } = server();
    const order = (name) => ({ kind: "order", body: { ...body, customer_name: name } });
    const record = async (sent) => saved.set(sent.idempotency_key, sent.customer_name);
    const lose = async (sent) => {
      await record(sent);
      throw fails();
    };
    // The other tab sends between this tab's read and its write: the worst order there is.
    const realSet = Storage.prototype.setItem;
    let other = null;
    let started = false;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function set(...args) {
      if (!started) {
        started = true;
        other = otherTab.sendOnce(order("ב"), lose).catch(() => {});
      }
      return realSet.apply(this, args);
    });
    await sendOnce(order("א"), record);
    await other;
    spy.mockRestore();
    // Only the second tab's answer was lost; its second try is the same order.
    await otherTab.sendOnce(order("ב"), record);
    expect([...saved.values()].toSorted()).toEqual(["א", "ב"]);
  });

  /** What the browser's Web Locks do: one holder for each name, the rest wait. */
  function webLocks() {
    const queues = new Map();
    const request = (name, run) => {
      const mine = (queues.get(name) ?? Promise.resolve()).then(run);
      queues.set(name, mine.catch(() => {}));
      return mine;
    };
    return { request };
  }

  it("two tabs that send the same cart at the same moment make one order", async () => {
    vi.stubGlobal("navigator", { locks: webLocks() });
    vi.resetModules();
    const otherTab = await import("@/lib/send-once");
    const { saved } = server();
    const lose = async (sent) => {
      saved.set(sent.idempotency_key, sent.customer_name);
      throw fails();
    };
    // The other tab starts after this one read that nothing is kept, and before it wrote.
    const realSet = Storage.prototype.setItem;
    let other = null;
    let started = false;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function set(...args) {
      if (!started) {
        started = true;
        other = otherTab.sendOnce({ kind: "order", body }, lose).catch(() => {});
      }
      return realSet.apply(this, args);
    });
    await sendOnce({ kind: "order", body }, lose).catch(() => {});
    await other;
    spy.mockRestore();
    vi.unstubAllGlobals();
    expect(saved.size).toBe(1);
  });

  it("still sends, with one key, where the browser refuses the lock", async () => {
    vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(new Error("refused")) } });
    const first = await keyOf();
    const again = await keyOf();
    vi.unstubAllGlobals();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(again).toBe(first);
  });

  it.each([
    ["an older shape", '{"key":"x"}'],
    ["null", "null"],
    ["a list with a missing member", "[null]"],
    ["an empty key", '{"key":"","at":9999999999999}'],
    ["cut text", '{"key":'],
  ])("sends, and keeps a key, over a stored value it cannot use: %s", async (_, value) => {
    const first = await keyOf();
    const [name] = Object.keys(localStorage);
    localStorage.setItem(name, value);
    localStorage.setItem(`meh_send_order_${PRODUCER}`, value);
    const second = await keyOf();
    expect(second).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    expect(await keyOf()).toBe(second);
  });

  it("keeps ten unsettled orders at a business, and drops the oldest", async () => {
    const now = Date.UTC(2026, 10, 20, 8);
    const keys = [];
    for (let i = 0; i < 11; i += 1) keys.push(await keyOf({ customer_name: `לקוחה ${i}` }, { now: now + i }));
    expect(Object.keys(localStorage)).toHaveLength(10);
    expect(await keyOf({ customer_name: "לקוחה 10" }, { now: now + 20 })).toBe(keys[10]);
    expect(await keyOf({ customer_name: "לקוחה 0" }, { now: now + 21 })).not.toBe(keys[0]);
  });

  it("keeps nothing personal in the browser", async () => {
    await keyOf();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/0501234567|דנה|111111/);
  });
});
