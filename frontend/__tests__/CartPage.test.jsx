/**
 * MEH-4069 follow-up (14/12/2026) — «העגלות שלי»: the header's cart link and
 * the /cart page read every business cart saved in this browser.
 * Cells: 0 / 1 / many carts on the page; the badge at 0 and after a save in
 * this tab; «לרוקן» removes one card; a line that left the menu; a business
 * whose menu cannot be read (stopped taking orders); the − n + stepper saves
 * and − to 0 takes the cart out; the minimum line (below it, at it, none).
 * Real he.json.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return {
    Link: ({ prefetch: _p, ...rest }) => <NextLink prefetch={false} {...rest} />,
    useRouter: () => ({ push: vi.fn() }),
    usePathname: () => "/",
  };
});

import api from "@/lib/api";
import {
  GetOrderMenuProducersProducerIdOrderMenuGetResponse as MenuSchema,
  GetProducerProducersProducerIdGetResponse as BusinessSchema,
} from "@/lib/generated/api.zod";
import { addToSavedCart, listSavedCarts, saveCart, SAVED_CART_MAX_AGE_MS } from "@/lib/order-cart-saved";
import { lineKey } from "@/lib/product-variants";
import CartClient from "@/app/[locale]/cart/CartClient";
import HeaderCartLink from "@/components/HeaderCartLink";
import { contractRow, uuidFor } from "./helpers/contract-row";

const BAKERY = uuidFor("bakery");
const DAIRY = uuidFor("dairy");
const CLOSED = uuidFor("closed");
const BREAD = uuidFor("bread");
const CHEESE = uuidFor("cheese");
const GONE = uuidFor("gone");

const product = (id, name, agorot) => ({
  id, name, image_url: null, price_min_agorot: agorot, price_max_agorot: agorot, price_unit: "unit",
  price_is_estimate: false, in_stock: true, contains_alcohol: false, variants: [], option_groups: [],
});
const OPEN_SLOT = { start: "2026-12-15T10:00:00+02:00", end: "2026-12-15T11:00:00+02:00", fulfilment: "pickup", alcohol_ok: false };
const menu = (producerId, products, minimum = null, slots = [OPEN_SLOT]) =>
  contractRow(MenuSchema, { producer_id: producerId, products, slots, stock: [], pickup_points: [], min_order_agorot: minimum });
const business = (id, name, slug) => contractRow(BusinessSchema, { id, name, slug });

const READS = {
  [`/producers/${BAKERY}`]: business(BAKERY, "המאפייה של רותי", "rutis-bakery"),
  [`/producers/${BAKERY}/order-menu`]: menu(BAKERY, [product(BREAD, "חלה", 2800)]),
  [`/producers/${DAIRY}`]: business(DAIRY, "המחלבה בגליל", "galil-dairy"),
  [`/producers/${DAIRY}/order-menu`]: menu(DAIRY, [product(CHEESE, "גבינת עיזים", 4500)]),
  [`/producers/${CLOSED}`]: business(CLOSED, "משק סגור", "closed-farm"),
};

const show = (ui) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
    </SWRConfig>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.get).mockReset();
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path in READS) return { data: READS[path] };
    throw Object.assign(new Error("404"), { response: { status: 404 } });
  });
});

describe("saved carts, all at once", () => {
  it("control: the fixtures parse as the contract's menu and business", () => {
    expect(MenuSchema.safeParse(READS[`/producers/${BAKERY}/order-menu`]).success).toBe(true);
    expect(BusinessSchema.safeParse(READS[`/producers/${BAKERY}`]).success).toBe(true);
  });

  it("lists every business's cart, the newest first, and drops one older than a week", () => {
    const now = Date.now();
    saveCart(BAKERY, { [BREAD]: 1 }, now - 1000);
    saveCart(DAIRY, { [CHEESE]: 2 }, now);
    saveCart(CLOSED, { [GONE]: 1 }, now - SAVED_CART_MAX_AGE_MS - 1);
    localStorage.setItem("unrelated", "x");
    expect(listSavedCarts(now).map((c) => c.producerId)).toEqual([DAIRY, BAKERY]);
    expect(Object.keys(localStorage)).not.toContain(`meh_cart_${CLOSED}`);
  });

  it("addToSavedCart adds to what is saved and keeps the per-line limit", () => {
    addToSavedCart(BAKERY, BREAD);
    addToSavedCart(BAKERY, BREAD, 2);
    expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 3 });
    const before = listSavedCarts()[0].picks;
    expect(addToSavedCart(BAKERY, BREAD, 10_000)).toEqual(before);
  });
});

describe("/cart", () => {
  // MEH-4467: no open time: the reason, and the business's own channel as the
  // main button. With no channel at all the page link stays, never a dead end.
  it("every time is full: says so, with the contact button", async () => {
    const read = vi.mocked(api.get).getMockImplementation();
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === `/producers/${BAKERY}/order-menu`) {
        const open = menu(BAKERY, [product(BREAD, "חלה", 2800)], null);
        return { data: { ...open, slots: [], full_slots: open.slots } };
      }
      if (path === `/producers/${BAKERY}`) return { data: contractRow(BusinessSchema, { id: BAKERY, name: "המאפייה של רותי", slug: "rutis-bakery", phone: "0521234567", primary_contact_method: "whatsapp" }) };
      return read(path);
    });
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    expect((await screen.findByTestId("cart-no-slots")).textContent).toBe(he.producer.detail.order_sheet.all_full);
    expect(screen.queryByTestId("cart-continue")).toBeNull();
  });

  it.each([
    ["on vacation, with a phone", { availability_state: "on_vacation", vacation_until: "2099-01-03", phone: "0521234567", primary_contact_method: "whatsapp" }, true, true],
    ["not on vacation, with a phone", { phone: "0521234567", primary_contact_method: "whatsapp" }, false, true],
    ["no contact channel", { phone: null }, false, false],
  ])("no open time, %s", async (_case, extra, away, contact) => {
    const read = vi.mocked(api.get).getMockImplementation();
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === `/producers/${BAKERY}/order-menu`) return { data: menu(BAKERY, [product(BREAD, "חלה", 2800)], null, []) };
      if (path === `/producers/${BAKERY}`) return { data: contractRow(BusinessSchema, { id: BAKERY, name: "המאפייה של רותי", slug: "rutis-bakery", ...extra }) };
      return read(path);
    });
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const line = await screen.findByTestId("cart-no-slots");
    expect(line.textContent).toContain(he.producer.detail.order_sheet.no_slots);
    expect(Boolean(screen.queryByTestId("no-open-times-vacation"))).toBe(away);
    await waitFor(() => expect(Boolean(screen.queryByTestId("primary-contact-button"))).toBe(contact));
    expect(Boolean(screen.queryByTestId("cart-continue"))).toBe(!contact);
  });

  // «סה״כ» leaves out the delivery fee, so a business that delivers says so.
  it.each([
    ["delivers", ["pickup", "delivery"], false, true],
    ["ships a product that can travel", ["pickup", "shipping"], true, true],
    ["ships, but not this product", ["pickup", "shipping"], false, false],
    ["pickup only", ["pickup"], false, false],
  ])("delivery-fee note: the business %s", async (_case, ways, ships, shown) => {
    const read = vi.mocked(api.get).getMockImplementation();
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === `/producers/${BAKERY}/order-menu`) {
        const slots = ways.map((fulfilment) => ({ ...OPEN_SLOT, fulfilment }));
        return { data: menu(BAKERY, [{ ...product(BREAD, "חלה", 2800), ships }], null, slots) };
      }
      return read(path);
    });
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    await screen.findByTestId("cart-total");
    expect(screen.queryByTestId("cart-delivery-later")?.textContent ?? null).toBe(shown ? he.cart.delivery_fee_later : null);
  });

  // The header has no menu: it leaves out what the card's read found gone.
  it.each([
    ["a product gone from the menu", BAKERY, { [BREAD]: 2, [GONE]: 3 }, "2"],
    ["a business that stopped taking orders", CLOSED, { [GONE]: 3 }, null],
  ])("the header's number leaves out %s", async (_case, id, picks, shown) => {
    saveCart(id, picks);
    show(<><HeaderCartLink /><CartClient /></>);
    await waitFor(() => expect(screen.queryByTestId("header-cart-count")?.textContent ?? null).toBe(shown));
    expect(listSavedCarts()[0].picks).toEqual(picks);
  });

  it("the stepper saves the new quantity, and − to 0 takes the cart out", async () => {
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    fireEvent.click(within(card).getByTestId("order-plus"));
    await waitFor(() => expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 2 }));
    await waitFor(() => expect(within(card).getByTestId("order-qty").textContent).toBe("2"));
    fireEvent.click(within(card).getByTestId("order-minus"));
    fireEvent.click(within(card).getByTestId("order-minus"));
    await waitFor(() => expect(listSavedCarts()).toEqual([]));
    expect(await screen.findByText(he.cart.empty_title)).toBeTruthy();
  });

  it.each([
    ["stepper", "setItem", "order-plus", ["2"], false],
    ["clear", "removeItem", "cart-clear-confirm", [], true],
    ["last line", "removeItem", "order-minus", [], true],
  ])("reports storage failure for %s without lying about the cart", async (_case, method, button, expectedQuantities, expectEmpty) => {
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    const opensDialog = button === "cart-clear-confirm";
    const press = async () => {
      if (opensDialog) fireEvent.click(await within(card).findByTestId("cart-clear"));
      fireEvent.click(await screen.findByTestId(button));
    };
    if (!opensDialog) await within(card).findByTestId(button);
    const fault = vi.spyOn(Storage.prototype, method)
      .mockImplementationOnce(() => { throw new DOMException("Test storage rejected", "SecurityError"); });
    try {
      await press();
      expect(fault).toHaveBeenCalledOnce();
      expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 1 });
      expect(within(card).getByRole("status")).toHaveTextContent(he.error.generic);
      await press();
      expect(listSavedCarts().map(({ picks }) => picks)).toEqual(button === "order-plus" ? [{ [BREAD]: 2 }] : []);
      await waitFor(() => expect(screen.queryByText(he.error.generic)).toBeNull());
      await waitFor(() => {
        expect(screen.queryAllByTestId("order-qty").map((quantity) => quantity.textContent)).toEqual(expectedQuantities);
        expect(Boolean(screen.queryByText(he.cart.empty_title))).toBe(expectEmpty);
      });
    } finally {
      fault.mockRestore();
    }
  });

  it("shares the daily product cap across siblings in the cart stepper", async () => {
    const small = uuidFor("small");
    const large = uuidFor("large");
    const variants = [small, large].map((id) => ({
      id, name: id, price_agorot: 2800, price_is_estimate: false, in_stock: true,
    }));
    const slot = {
      start: "2026-12-15T10:00:00+02:00", end: "2026-12-15T11:00:00+02:00",
      fulfilment: "pickup", alcohol_ok: false,
    };
    const data = {
      ...menu(BAKERY, [{ ...product(BREAD, "חלה", 2800), variants }]),
      slots: [slot],
      stock: [{ day: "2026-12-15", product_id: BREAD, left: 2 }],
    };
    const read = vi.mocked(api.get).getMockImplementation();
    vi.mocked(api.get).mockImplementation(async (path) =>
      path === `/producers/${BAKERY}/order-menu` ? { data } : read(path));
    saveCart(BAKERY, { [lineKey(BREAD, small)]: 1, [lineKey(BREAD, large)]: 1 });
    show(<CartClient />);
    const buttons = await screen.findAllByTestId("order-plus");
    expect(buttons).toHaveLength(2);
    buttons.forEach((button) => expect(button).toBeDisabled());
  });

  it("shows a placeholder while the business loads, never «בית עסק» as its name", async () => {
    const read = vi.mocked(api.get).getMockImplementation();
    /** @type {Array<(value?: unknown) => void>} */
    const gate = [];
    const held = new Promise((resolve) => { gate.push(resolve); });
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === `/producers/${BAKERY}`) await held;
      return read(path);
    });
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const card = within(await screen.findByTestId("cart-business"));
    expect(await card.findByTestId("cart-total")).toBeTruthy();
    expect(card.getByTestId("cart-business-loading")).toBeTruthy();
    expect(card.queryByText(he.share.wa_message_business_fallback)).toBeNull();
    act(() => gate[0]());
    expect(await card.findByText("המאפייה של רותי")).toBeTruthy();
    expect(card.getByTestId("cart-continue")).toBeTruthy();
    expect(card.queryByTestId("cart-business-loading")).toBeNull();
  });

  it("keeps the cart after a temporary menu error and restores checkout on retry", async () => {
    const read = vi.mocked(api.get).getMockImplementation();
    let failed = false;
    vi.mocked(api.get).mockImplementation(async (path) => {
      if (path === `/producers/${BAKERY}/order-menu` && !failed) {
        failed = true;
        throw Object.assign(new Error("503"), { response: { status: 503 } });
      }
      return read(path);
    });
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const card = within(await screen.findByTestId("cart-business"));
    const retry = await card.findByRole("button", { name: he.error.retry });
    expect(card.queryByTestId("cart-not-orderable")).toBeNull();
    expect(card.queryByTestId("cart-continue")).toBeNull();
    expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 1 });
    act(() => retry.click());
    expect(await card.findByTestId("cart-continue")).toBeTruthy();
  });

  it("the minimum: how much is missing below it, nothing once it is reached", async () => {
    READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [product(BREAD, "חלה", 2800)], 5000);
    try {
      saveCart(BAKERY, { [BREAD]: 1 });
      show(<CartClient />);
      const card = await screen.findByTestId("cart-business");
      expect((await within(card).findByTestId("cart-min-short")).textContent).toContain("22");
      fireEvent.click(within(card).getByTestId("order-plus"));
      await waitFor(() => expect(within(card).queryByTestId("cart-min-short")).toBeNull());
    } finally {
      READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [product(BREAD, "חלה", 2800)]);
    }
  });

  it("«3 ב-100»: the minimum counts the deal price, as the server does, and the saving is shown", async () => {
    const deal = { ...product(BREAD, "חלה", 2800), multi_buy: { qty: 3, price_agorot: 7500 } };
    READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [deal], 8000);
    try {
      saveCart(BAKERY, { [BREAD]: 3 });
      show(<CartClient />);
      const card = await screen.findByTestId("cart-business");
      // 3 × 28 = 84 at the unit price, but the set costs 75: 5 short of 80.
      expect((await within(card).findByTestId("cart-min-short")).textContent).toContain("5");
      expect(within(card).getByTestId("cart-deal-saving").textContent.replaceAll("\u00A0", " ")).toBe("הנחת כמות−9 ₪");
      expect(within(card).getByTestId("cart-total").textContent).toContain("75");
      fireEvent.click(within(card).getByTestId("order-minus"));
      await waitFor(() => expect(within(card).queryByTestId("cart-deal-saving")).toBeNull());
    } finally {
      READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [product(BREAD, "חלה", 2800)]);
    }
  });

  it("the total rolls to the new sum (23/12)", async () => {
    const rolled = [];
    Element.prototype.animate = function animate() { rolled.push(this); return { finished: new Promise(() => {}) }; };
    Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 8, height: 20 });
    try {
      saveCart(BAKERY, { [BREAD]: 1 });
      show(<CartClient />);
      const total = await screen.findByTestId("cart-total");
      expect(rolled).toHaveLength(0);
      fireEvent.click(screen.getByTestId("order-plus"));
      await waitFor(() => expect(rolled.length).toBeGreaterThan(0));
      expect(rolled.every((el) => total.contains(el))).toBe(true);
    } finally {
      delete Element.prototype.animate;
      delete Range.prototype.getBoundingClientRect;
    }
  });

  it("0 carts: the empty state, with a way to the businesses", async () => {
    show(<CartClient />);
    expect(await screen.findByText(he.cart.empty_title)).toBeTruthy();
    // One way on, at the end of the page (the message itself has no button).
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/producers"]);
    expect(screen.getByRole("link", { name: he.empty_pages.all })).toBeTruthy();
    expect(screen.queryByTestId("cart-list")).toBeNull();
    // One explanation: the empty state's own (Sapir 29/12).
    expect(screen.queryByText(he.cart.intro)).toBeNull();
  });

  it("1 cart: its lines, total and «להמשך ההזמנה» to the business page", async () => {
    saveCart(BAKERY, { [BREAD]: 2 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    expect(screen.getByText(he.cart.intro)).toBeTruthy();
    await within(card).findByText("חלה");
    expect(within(card).getByTestId("order-qty").textContent).toBe("2");
    // MEH-4467: nothing in this cart has a photo, so the line is text only.
    expect(within(within(card).getByTestId("order-sheet-line")).queryByTestId("product-thumb")).toBeNull();
    expect(within(card).getByTestId("cart-total").textContent).toBe(he.producer.detail.order_sheet.total_label + he.producer.detail.order_sheet.amount.replace("{amount}", "56"));
    // 22/12: the line says what its price is per, and the stepper is the outlined one.
    expect(within(card).getByTestId("order-sheet-line-price").textContent).toBe(`${he.producer.detail.order_sheet.line_price.replace("{price}", "28")} ${he.price_unit.unit}`);
    expect(within(card).getByTestId("order-stepper").className).toContain("border");
    expect(within(card).getByTestId("cart-business-link").getAttribute("href")).toBe("/rutis-bakery");
    expect(within(card).queryByTestId("cart-min-short")).toBeNull(); // no minimum set
    expect(within(card).getByTestId("cart-continue").getAttribute("href")).toBe("/rutis-bakery?order=open");
    expect(screen.queryByText(he.cart.empty_title)).toBeNull();
  });

  it("many carts: one card each; «לרוקן» removes that one only", async () => {
    saveCart(BAKERY, { [BREAD]: 1 }, Date.now() - 1000);
    saveCart(DAIRY, { [CHEESE]: 1 });
    show(<CartClient />);
    await waitFor(() => expect(screen.getAllByTestId("cart-business")).toHaveLength(2));
    const dairy = screen.getAllByTestId("cart-business")[0];
    expect(dairy.getAttribute("data-producer-id")).toBe(DAIRY);
    fireEvent.click(within(dairy).getByTestId("cart-clear"));
    // The bin asks first, naming the business; «ביטול» keeps the cart.
    const dialog = await screen.findByTestId("cart-clear-dialog");
    expect(within(dialog).getByText(he.cart.clear_confirm_title.replace("{name}", "\u2068המחלבה בגליל\u2069"))).toBeTruthy();
    // The name is isolated, so a name ending in Latin or digits cannot reorder «» and «?».
    // Focus starts on the safe answer, so Enter never empties a cart.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: he.cart.clear_confirm_no })).toHaveFocus());
    fireEvent.click(within(dialog).getByRole("button", { name: he.cart.clear_confirm_no }));
    expect(screen.queryByTestId("cart-clear-dialog")).toBeNull();
    expect(screen.getAllByTestId("cart-business")).toHaveLength(2);
    expect(listSavedCarts()).toHaveLength(2);
    fireEvent.click(within(dairy).getByTestId("cart-clear"));
    fireEvent.click(await screen.findByTestId("cart-clear-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("cart-business")).toHaveLength(1));
    expect(screen.getByTestId("cart-business").getAttribute("data-producer-id")).toBe(BAKERY);
    // The bin that opened the dialog is gone with its card: focus lands on the page title.
    await waitFor(() => expect(document.activeElement?.id).toBe("cart-title"));
  });

  it("a line sold by the pack says so, and a total with an estimate reads «עד»", async () => {
    const PACK = uuidFor("pack");
    const WEIGHED = uuidFor("weighed");
    const saved = READS[`/producers/${BAKERY}/order-menu`];
    const savedBusiness = READS[`/producers/${BAKERY}`];
    READS[`/producers/${BAKERY}`] = { ...savedBusiness, logo_url: "https://res.cloudinary.com/demo/image/upload/logo.png" };
    READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [
      { ...product(PACK, "עוגיות", 4500), price_unit: "pack" },
      { ...product(WEIGHED, "גבינה במשקל", 3000), price_unit: "kg", price_is_estimate: true },
    ]);
    try {
      saveCart(BAKERY, { [PACK]: 1, [WEIGHED]: 1 });
      show(<CartClient />);
      const card = await screen.findByTestId("cart-business");
      await within(card).findByTestId("cart-total");
      const prices = within(card).getAllByTestId("order-sheet-line-price").map((el) => el.textContent);
      expect(prices).toContain(`${he.producer.detail.order_sheet.line_price.replace("{price}", "45")} ${he.price_unit.pack}`);
      expect(within(card).getByTestId("cart-total").textContent).toContain(he.producer.detail.order_sheet.amount_estimate.replace("{amount}", "75"));
      // A logo is drawn whole (BusinessLogo, never cropped), not as a product photo.
      const link = await within(card).findByTestId("cart-business-link");
      expect(within(link).getByTestId("business-logo")).toBeTruthy();
      expect(within(link).queryByTestId("product-thumb")).toBeNull();
    } finally {
      READS[`/producers/${BAKERY}`] = savedBusiness;
      READS[`/producers/${BAKERY}/order-menu`] = saved;
    }
  });

  it("a line that left the menu is left out, and the card says so", async () => {
    saveCart(BAKERY, { [BREAD]: 1, [GONE]: 3 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    await within(card).findByTestId("cart-some-gone");
    expect(within(card).getByTestId("cart-total").textContent).toContain(he.producer.detail.order_sheet.amount.replace("{amount}", "28"));
  });

  it("a business that stopped taking orders: a line and «לרוקן», no «להמשך ההזמנה»", async () => {
    saveCart(CLOSED, { [GONE]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    expect((await within(card).findByTestId("cart-not-orderable")).textContent).toBe(he.cart.not_taking);
    expect(within(card).queryByTestId("cart-continue")).toBeNull();
    expect(within(card).queryByTestId("primary-contact-button")).toBeNull(); // no channel on file
    expect(within(card).getByTestId("cart-clear")).toBeTruthy();
  });

  it("a business that stopped taking orders, with a phone: the way on is to write to it", async () => {
    const read = vi.mocked(api.get).getMockImplementation();
    vi.mocked(api.get).mockImplementation(async (path) => (path === `/producers/${CLOSED}`
      ? { data: contractRow(BusinessSchema, { id: CLOSED, name: "משק סגור", slug: "closed-farm", phone: "0521234567", primary_contact_method: "whatsapp" }) }
      : read(path)));
    saveCart(CLOSED, { [GONE]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    await within(card).findByTestId("cart-not-orderable");
    expect(await within(card).findByTestId("primary-contact-button")).toBeTruthy();
  });
});

describe("the header's cart link", () => {
  it("is drawn with no carts, with no badge, and links to /cart", () => {
    show(<HeaderCartLink />);
    const link = screen.getByTestId("header-cart-link");
    expect(link.getAttribute("href")).toBe("/cart");
    expect(screen.queryByTestId("header-cart-count")).toBeNull();
  });

  it("counts the items of every cart, and follows a save made in this tab", async () => {
    saveCart(BAKERY, { [BREAD]: 2 });
    show(<HeaderCartLink />);
    expect((await screen.findByTestId("header-cart-count")).textContent).toBe("2");
    act(() => saveCart(DAIRY, { [CHEESE]: 3 }));
    await waitFor(() => expect(screen.getByTestId("header-cart-count").textContent).toBe("5"));
    expect(screen.getByRole("link", { name: "העגלות שלי, 5 פריטים" })).toBe(screen.getByTestId("header-cart-link"));
    // The name is hidden text, so no aria-label can drift from the visible badge (axe label-content-name-mismatch).
    expect(screen.getByTestId("header-cart-link").hasAttribute("aria-label")).toBe(false);
  });
});
