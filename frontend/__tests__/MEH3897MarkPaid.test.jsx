/**
 * MEH-3897 — «סמנו כשולם»: a business that takes payment ahead marks it by
 * hand, and the buyer stops seeing a pay button once it did.
 *
 * Keys resolve against the real messages/he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

import he from "../messages/he.json";
import { israelToday } from "@/lib/israel-date";

function lookup(key) {
  return key.split(".").reduce((o, k) => (o == null ? o : o[k]), he);
}
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, values = {}) => {
    const raw = lookup(ns ? `${ns}.${key}` : key);
    return typeof raw === "string" ? raw.replace(/\{(\w+)\}/g, (_m, k) => String(values[k] ?? `{${k}}`)) : raw;
  },
}));

const get = vi.fn();
const post = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), post: (...a) => post(...a), put: vi.fn(() => Promise.resolve({ data: {} })) },
}));

const { default: RescueTab } = await import("@/components/dashboard/RescueTab");
const { default: RescueConfirmation } = await import("@/components/rescue/RescueConfirmation");

const HOUR = 3_600_000;
const order = (over = {}) => ({
  id: "o1",
  offer_id: "of1",
  date: israelToday(),
  qty: 1,
  pickup_code: "0431",
  status: "reserved",
  handed_at: null,
  paid_at: null,
  prepay: true,
  price_agorot: 1500,
  pickup_start: new Date(Date.now() - HOUR).toISOString(),
  pickup_end: new Date(Date.now() + HOUR).toISOString(),
  cancel_until: new Date(Date.now() + HOUR).toISOString(),
  ...over,
});
function serve(rows) {
  get.mockImplementation((url) => {
    if (url.includes("typical-items")) return Promise.resolve({ data: { items: [] } });
    if (url === "/producers/me/locations") return Promise.resolve({ data: [] });
    return Promise.resolve({ data: rows });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: {} });
});

// MEH-4821: the payment mark sits in the row's ⋮.
const openMenu = (row) =>
  fireEvent.click((row ? within(row) : screen).getByRole("button", { name: /^אפשרויות/ }));

describe("the business's order row", () => {
  it("offers «סמנו כשולם» on a prepay reservation and posts paid:true", async () => {
    serve([order()]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-not-paid")).textContent).toBe("לא סומן כשולם");
    openMenu();
    const btn = screen.getByTestId("rescue-order-mark-paid");
    expect(btn.textContent).toBe("סמנו כשולם");
    fireEvent.click(btn);
    await waitFor(() => expect(post).toHaveBeenCalledWith("/rescue/orders/o1/paid", { paid: true }));
  });

  it("a paid row says «שולם» and undo posts paid:false", async () => {
    serve([order({ paid_at: new Date().toISOString() })]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-paid")).textContent.trim()).toBe("שולם");
    openMenu();
    expect(screen.queryByTestId("rescue-order-mark-paid")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-order-unpaid"));
    await waitFor(() => expect(post).toHaveBeenCalledWith("/rescue/orders/o1/paid", { paid: false }));
  });

  it("a handed bag can still be marked; a cancelled or no-show one cannot", async () => {
    serve([
      order({ id: "h", status: "handed", pickup_code: "0001", handed_at: new Date().toISOString() }),
      order({ id: "c", status: "cancelled", pickup_code: "0002" }),
      order({ id: "n", status: "no_show", pickup_code: "0003" }),
    ]);
    render(<RescueTab />);
    const rows = await screen.findAllByTestId("rescue-order-row");
    const withMark = rows.filter((r) => within(r).queryByRole("button", { name: /^אפשרויות/ }));
    expect(withMark.map((r) => r.querySelector('[data-testid="rescue-order-code"]').textContent)).toEqual(["0001"]);
    openMenu(withMark[0]);
    expect(screen.getByTestId("rescue-order-mark-paid")).toBeTruthy();
  });

  it("a mark made before the link was removed still shows, and can be undone", async () => {
    serve([order({ prepay: false, paid_at: new Date().toISOString() })]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-paid")).textContent.trim()).toBe("שולם");
    openMenu();
    expect(screen.getByTestId("rescue-order-unpaid")).toBeTruthy();
  });

  it("a business that is paid at the counter sees no payment control", async () => {
    serve([order({ prepay: false })]);
    render(<RescueTab />);
    await screen.findAllByTestId("rescue-order-row");
    expect(screen.queryByTestId("rescue-order-not-paid")).toBeNull();
    expect(screen.queryByRole("button", { name: /^אפשרויות/ })).toBeNull();
  });
});

describe("a deposit on the business's order row (MEH-4467)", () => {
  const paid = { prepay_timing: "deposit", paid_at: new Date().toISOString() };
  it("the mark is about the deposit, not the whole bag", async () => {
    serve([order({ prepay_timing: "deposit" })]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-not-paid")).textContent).toBe("המקדמה לא סומנה");
    openMenu();
    expect(screen.getByTestId("rescue-order-mark-paid").textContent).toBe("סמנו שהמקדמה התקבלה");
  });
  it("a marked deposit says the balance is still to collect", async () => {
    serve([order(paid)]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-paid")).textContent.trim()).toBe("המקדמה התקבלה · את היתרה גובים באיסוף");
  });
  it("once handed, only that the deposit arrived", async () => {
    serve([order({ ...paid, status: "handed", handed_at: new Date().toISOString() })]);
    render(<RescueTab />);
    expect((await screen.findByTestId("rescue-order-paid")).textContent.trim()).toBe("המקדמה התקבלה");
  });
});

describe("the buyer's confirmation", () => {
  const BIT = "https://www.bitpay.co.il/app/me/ABCD-1234";
  it("before the mark: the pay button, no confirmation line", () => {
    render(<RescueConfirmation order={order()} prepay={{ link: BIT, timing: "advance" }} />);
    expect(screen.getByTestId("rescue-prepay")).toBeTruthy();
    expect(screen.queryByTestId("rescue-paid-confirmed")).toBeNull();
  });

  it("after the mark: the line replaces the button", () => {
    render(<RescueConfirmation order={order({ paid_at: new Date().toISOString() })} prepay={{ link: BIT, timing: "advance" }} />);
    expect(screen.queryByTestId("rescue-prepay")).toBeNull();
    expect(screen.getByTestId("rescue-paid-confirmed").textContent).toBe("בית העסק אישר שהתשלום התקבל");
    // The price line keeps saying the bag was paid ahead, never «לשלם באיסוף».
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("שולם מראש: 15\u00A0₪");
  });

  it("a handed bag that was marked paid says «שולם מראש», never «לשלם באיסוף»", () => {
    render(<RescueConfirmation order={order({ status: "handed", paid_at: new Date().toISOString() })} prepay={{ link: BIT, timing: "advance" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("שולם מראש: 15\u00A0₪");
  });

  it("the link was removed after the mark: still «שולם מראש»", () => {
    render(<RescueConfirmation order={order({ paid_at: new Date().toISOString() })} prepay={{ link: null, timing: "pickup" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("שולם מראש: 15\u00A0₪");
    expect(screen.getByTestId("rescue-paid-confirmed")).toBeTruthy();
  });

  it("no mark, no link: the counter line as before", () => {
    render(<RescueConfirmation order={order()} prepay={{ link: null, timing: null }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("לשלם באיסוף: 15\u00A0₪");
  });

  it("a deposit stays a deposit after the mark: the rest is still paid at the counter", () => {
    render(<RescueConfirmation order={order({ paid_at: new Date().toISOString() })} prepay={{ link: BIT, timing: "deposit" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("מחיר הסל: 15\u00A0₪ · את היתרה משלמים באיסוף");
    expect(screen.getByTestId("rescue-paid-confirmed").textContent).toBe("בית העסק אישר שהמקדמה התקבלה");
  });

  // MEH-4467: the reservation's own terms win over the business's settings of
  // today, and a link taken away never brings the whole price back.
  it.each([
    ["the link was removed", { link: null, timing: null }],
    ["the business now takes the whole price ahead", { link: BIT, timing: "advance" }],
  ])("a paid deposit keeps the balance when %s", (_why, prepay) => {
    render(<RescueConfirmation order={order({ paid_at: new Date().toISOString(), prepay_timing: "deposit" })} prepay={prepay} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("מחיר הסל: 15\u00A0₪ · את היתרה משלמים באיסוף");
    expect(screen.getByTestId("rescue-paid-confirmed").textContent).toBe("בית העסק אישר שהמקדמה התקבלה");
  });
  it("a bag paid in full stays paid when the business now asks for a deposit", () => {
    render(<RescueConfirmation order={order({ paid_at: new Date().toISOString(), prepay_timing: "advance" })} prepay={{ link: BIT, timing: "deposit" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("שולם מראש: 15\u00A0₪");
  });
  it("before the mark too: her own terms, not what the business asks today", () => {
    const { unmount } = render(<RescueConfirmation order={order({ prepay_timing: "deposit" })} prepay={{ link: BIT, timing: "advance" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("מחיר הסל: 15\u00A0₪ · את היתרה משלמים באיסוף");
    unmount();
    render(<RescueConfirmation order={order({ prepay_timing: "advance" })} prepay={{ link: BIT, timing: "deposit" }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("לתשלום מראש: 15\u00A0₪");
  });
  it.each(["advance", "deposit"])("%s, not marked, the link removed: only what is not paid yet", (prepay_timing) => {
    render(<RescueConfirmation order={order({ prepay_timing })} prepay={{ link: null, timing: null }} />);
    expect(screen.getByTestId("rescue-confirmation-price").textContent).toBe("מחיר הסל: 15\u00A0₪ · באיסוף משלמים רק את מה שעוד לא שילמתם");
  });
});

// MEH-4467: the text a friend gets asked for the whole price also when the
// bag was already paid.
describe("the message to a friend who collects the bag", () => {
  const BIT = "https://www.bitpay.co.il/app/me/ABCD-1234";
  const SAY = "אומרים את הקוד באיסוף";
  const paid_at = new Date().toISOString();
  /** @type {[string, object, object, string][]} */
  const rows = [
    ["paid ahead", { prepay_timing: "advance", paid_at }, { link: BIT, timing: "advance" }, `${SAY} ומקבלים את הסל`],
    ["asked to pay ahead", { prepay_timing: "advance" }, { link: BIT, timing: "advance" }, `${SAY}. הסל עולה 15\u00A0₪, ומשלמים רק את מה שעוד לא שולם`],
    ["a paid deposit", { prepay_timing: "deposit", paid_at }, { link: BIT, timing: "deposit" }, `${SAY} ומשלמים את היתרה`],
    ["a deposit nobody confirmed", { prepay_timing: "deposit" }, { link: BIT, timing: "deposit" }, `${SAY}. הסל עולה 15\u00A0₪, ומשלמים רק את מה שעוד לא שולם`],
    ["the link removed", { prepay_timing: "advance" }, { link: null, timing: null }, `${SAY}. הסל עולה 15\u00A0₪, ומשלמים רק את מה שעוד לא שולם`],
    ["paid at the counter", {}, { link: null, timing: null }, `${SAY} ומשלמים 15\u00A0₪`],
    ["two bags at the counter", { qty: 2 }, { link: null, timing: null }, `${SAY} ומשלמים 30\u00A0₪`],
  ];
  it.each(rows)("%s", async (_name, over, prepay, line) => {
    const share = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, share, canShare: () => true });
    render(<RescueConfirmation order={order(over)} prepay={prepay} />);
    fireEvent.click(screen.getByTestId("rescue-share-code"));
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(share.mock.calls[0][0].text.split("\n").at(-1)).toBe(line);
    vi.unstubAllGlobals();
  });
});
