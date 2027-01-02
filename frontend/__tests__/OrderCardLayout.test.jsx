/**
 * MEH-4518 — the order card as Sapir approved it (09/12, «לבנות כמו בהדמיה»):
 * the product photo beside the lines, the status pill and its meta line, the
 * contact icons, and the footer bar that opens one panel at a time.
 *
 * 5-state rule: the photo for 0 / 1 / many lines with a photo; the meta line
 * for 0 / 1 / many facts; the footer for closed / one open / switched.
 * Rendered with the real he.json.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, isInaccessible, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})), post: vi.fn(), put: vi.fn() } }));

import OrderCard from "@/components/dashboard/orders/OrderCard";

const O = he.dashboard.producer.orders;
const PHOTO_A = "https://res.cloudinary.com/demo/image/upload/v1/a.jpg";
const PHOTO_B = "https://res.cloudinary.com/demo/image/upload/v1/b.jpg";

const line = (name, image_url = null) => ({
  name, qty: 1, unit_price_agorot: 2000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, image_url,
});

function order(over = {}) {
  const start = new Date(Date.now() + 3600 * 1000).toISOString();
  return {
    id: "o-1", status: "confirmed", fulfilment: "pickup", slot_start: start, slot_end: start,
    items: [line("חלה")], estimated_total_agorot: 2000, final_total_agorot: null, delivery_fee_agorot: 0,
    customer_name: "דנה לוי", customer_phone: "972501234567", delivery_address: null, note: null,
    expires_at: null, age_declared: false, has_estimate: false, paid_at: null, ...over,
  };
}

const renderCard = (over) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ul><OrderCard order={order(over)} onChanged={() => {}} /></ul>
    </NextIntlClientProvider>,
  );

describe("the photo beside each line", () => {
  const thumbs = () => screen.queryAllByTestId("product-thumb");
  // next/image wraps the Cloudinary URL (with its width transform) in ?url=.
  const fileOf = (thumb) => {
    const src = new URL(within(thumb).getByRole("presentation", { hidden: true }).getAttribute("src"), "https://x.test");
    return (src.searchParams.get("url") ?? src.href).split("/").pop();
  };

  it("0 lines with a photo: text only, no empty boxes", () => {
    renderCard({ items: [line("חלה"), line("עוגה מיוחדת")] });
    expect(thumbs()).toHaveLength(0);
  });

  it("1 of 2 with a photo: the other gets its letter, so the names stay in one line", () => {
    renderCard({ items: [line("עוגה מיוחדת"), line("חלה", PHOTO_A)] });
    expect(thumbs()).toHaveLength(2);
    expect(within(thumbs()[0]).queryByRole("presentation", { hidden: true })).toBeNull();
    expect(fileOf(thumbs()[1])).toBe("a.jpg");
  });

  it("many with a photo: each its own, and an http URL is not loaded", () => {
    renderCard({ items: [line("א", "http://x/a.jpg"), line("ב", PHOTO_B), line("ג", PHOTO_A)] });
    expect(within(thumbs()[0]).queryByRole("presentation", { hidden: true })).toBeNull();
    expect(thumbs().slice(1).map(fileOf)).toEqual(["b.jpg", "a.jpg"]);
  });
});

describe("status pill and the meta line", () => {
  it("a new order: a warm pill, and no meta line when nothing else is true", () => {
    renderCard({ status: "pending" });
    const pill = screen.getByTestId("order-status");
    expect(pill.textContent).toBe(O.status.pending);
    expect(pill.className).toContain("bg-warning-50");
    expect(screen.queryByTestId("order-meta")).toBeNull();
  });

  it("«לא שולם» is its own tag beside the status, not a word in the grey line (MEH-4467)", () => {
    renderCard({ status: "confirmed", owed: true });
    expect(screen.getByTestId("order-status").textContent).toBe(O.status.confirmed);
    expect(screen.getByText(O.paid.unpaid)).toBeVisible();
    expect(screen.queryByTestId("order-meta")).toBeNull();
  });

  it("the usual states are a word with no fill; «מוכנה לאיסוף» is a green pill", () => {
    for (const status of ["confirmed", "handed"]) {
      const { unmount } = renderCard({ status });
      expect(screen.getByTestId("order-status").className).not.toMatch(/\bbg-/);
      unmount();
    }
    renderCard({ status: "ready" });
    expect(screen.getByTestId("order-status").className).toContain("bg-green-50");
  });

  it("many facts: joined by « · », in a fixed order", () => {
    renderCard({ status: "confirmed", owed: true, source: "owner", repeat: "active" });
    expect(screen.getByTestId("order-meta").textContent).toBe(
      [he.order_repeat.badge, O.manual_badge].join(" · "),
    );
  });

  // MEH-2109: an order an AI app sent on the customer's behalf names the app.
  it("an order sent through an AI app names the app; a site order does not", () => {
    renderCard({ status: "pending", via_app: "Claude" });
    expect(screen.getByTestId("order-meta").textContent).toBe(O.via_app_badge.replace("{app}", "Claude"));
  });

  it("no app: no via-app fact", () => {
    renderCard({ status: "pending", via_app: null });
    expect(screen.queryByTestId("order-via-app")).toBeNull();
  });

  it("an ended order: a quiet pill", () => {
    renderCard({ status: "cancelled" });
    expect(screen.getByTestId("order-status").className).toContain("bg-background-alt");
  });
});

describe("contact and the footer bar", () => {
  it("closed: three cells, every panel hidden", () => {
    renderCard();
    const cells = screen.getByTestId("order-card-footer").querySelectorAll("button");
    expect([...cells].map((cell) => cell.textContent)).toEqual([O.card.foot_pay, O.card.foot_messages, O.card.foot_more]);
    expect([...cells].every((cell) => cell.getAttribute("aria-expanded") === "false")).toBe(true);
    expect(screen.getByTestId("order-quick-replies").querySelector("ul").hidden).toBe(true);
  });

  it("one open, then another: the first closes", () => {
    renderCard();
    fireEvent.click(screen.getByTestId("order-quick-replies-toggle"));
    expect(screen.getByTestId("order-quick-replies").querySelector("ul").hidden).toBe(false);
    fireEvent.click(screen.getByTestId("order-more-toggle"));
    expect(screen.getByTestId("order-quick-replies").querySelector("ul").hidden).toBe(true);
    expect(screen.getByTestId("order-quick-replies-toggle").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByTestId("owner-note-add"));
    // The field is above the bar, away from the tap: the cursor follows.
    expect(screen.getByTestId("owner-note-input")).toHaveFocus();
    fireEvent.click(screen.getByTestId("owner-note-add"));
    expect(screen.queryByTestId("owner-note-input")).toBeNull();
    fireEvent.click(screen.getByTestId("owner-note-add"));
    fireEvent.click(screen.getByTestId("owner-note-cancel"));
    expect(screen.getByTestId("order-more-toggle")).toHaveFocus();
    expect(screen.queryByTestId("owner-note-input")).toBeNull();
    expect(screen.getByTestId("owner-note-add").getAttribute("aria-expanded")).toBe("false");
  });

  it("no phone (the buyer deleted her account): no contact icons and no quick replies cell", () => {
    renderCard({ customer_phone: null });
    expect(screen.queryByTestId("order-whatsapp")).toBeNull();
    expect(screen.queryByTestId("order-quick-replies-toggle")).toBeNull();
    expect(screen.getByTestId("order-card-footer").querySelectorAll("button")).toHaveLength(2);
  });

  // Design pass 10/12: the bar's divider colours every side of a bare
  // button's transparent border, which boxed «הערה פנימית». Each cell is a
  // wrapper holding one button, with and without the quick replies cell.
  it.each([["with a phone", {}, 3], ["without a phone", { customer_phone: null }, 2]])(
    "%s: every cell is a wrapper around one button, never a bare button",
    (_label, over, count) => {
      renderCard(over);
      const cells = [...screen.getByTestId("order-card-footer").children];
      expect(cells).toHaveLength(count);
      expect(cells.map((cell) => cell.tagName)).toEqual(Array(count).fill("DIV"));
      expect(cells.map((cell) => cell.querySelectorAll("button").length)).toEqual(Array(count).fill(1));
    },
  );
});

// Sapir 26/12: too many buttons at once. One next step beside the contact
// icons; the rest waits under the word it belongs to.
describe("one next step in view", () => {
  const PAST = "2020-01-01T08:00:00Z";
  const LATER = "2099-01-01T08:00:00Z";
  const inRow = () => within(screen.getByTestId("order-actions")).queryAllByTestId(/^order-action-/).map((b) => b.dataset.testid.replace("order-action-", ""));
  const visible = (id) => !isInaccessible(screen.getByTestId(id));

  it.each([
    ["pending", {}, ["confirm", "propose", "decline"]],
    ["confirmed", {}, ["ready"]],
    ["confirmed", { fulfilment: "delivery" }, ["handed"]],
    ["confirmed", { slot_start: PAST, slot_end: PAST }, ["ready", "handed", "no_show"]],
    ["confirmed", { slot_start: PAST, slot_end: LATER }, ["ready", "handed"]],
    ["ready", {}, ["handed"]],
    ["change_proposed", {}, []],
  ])("%s %j", (status, over, keys) => {
    renderCard({ status, ...over });
    expect(inRow()).toEqual(keys);
    expect(screen.getByTestId("order-actions").contains(screen.getByTestId("order-whatsapp"))).toBe(true);
  });

  it("closed: paying, the note, the history and cancelling are out of view; each opens under its word", () => {
    renderCard();
    const more = ["order-action-handed", "order-action-cancel", "owner-note-add", "order-history"];
    for (const id of ["order-paid-mark", ...more]) expect(visible(id), id).toBe(false);
    fireEvent.click(screen.getByTestId("order-pay-toggle"));
    expect(visible("order-paid-mark")).toBe(true);
    fireEvent.click(screen.getByTestId("order-more-toggle"));
    for (const id of more) expect(visible(id), id).toBe(true);
    expect(visible("order-paid-mark")).toBe(false);
  });

  it("nothing to do (declined, no phone): no row at all", () => {
    renderCard({ status: "declined", customer_phone: null });
    expect(screen.queryByTestId("order-actions")).toBeNull();
  });
});

describe("the status buttons", () => {
  it("cancel is a quiet text button in the danger tone; the next step is the filled one", () => {
    renderCard();
    const cancel = screen.getByTestId("order-action-cancel");
    expect(cancel.className).toContain("text-danger-700");
    expect(cancel.className).not.toContain("quiet-fill");
    expect(screen.getByTestId("order-action-ready").className).toContain("bg-action-primary");
  });
});

describe("what the business offered instead (MEH-4467)", () => {
  const START = "2026-11-20T07:00:00Z";
  const END = "2026-11-20T08:00:00Z";
  const offered = (over) => {
    renderCard({ status: "change_proposed", proposal: { slot_start: START, slot_end: END, total_agorot: null, note: null }, ...over });
    return screen.getByTestId("order-proposed").textContent.replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\u00a0/g, " ");
  };

  it("a delivery's sum carries its fee, as the buyer reads it", () => {
    expect(offered({ fulfilment: "delivery", delivery_fee_agorot: 2000, proposal: { slot_start: null, slot_end: null, total_agorot: 10000, note: null } })).toContain("120 ₪");
  });

  it("a day order names the hour it carries, not the whole window", () => {
    const text = offered({ time_coordinated: true, handover_start: "2026-11-20T10:00:00Z", handover_end: "2026-11-20T10:30:00Z" });
    expect(text).toContain("12:00–12:30");
    expect(text).not.toContain("09:00");
  });

  it("a parcel names the day it leaves and no hour", () => {
    const text = offered({ fulfilment: "shipping" });
    expect(text).toContain("20.11");
    expect(text).not.toMatch(/\d:\d/);
  });
});
