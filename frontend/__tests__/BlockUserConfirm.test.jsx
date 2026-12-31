import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "@/messages/he.json";
import BlockUserConfirm from "@/components/admin/BlockUserConfirm";
import { heFmt } from "./helpers/he-format";

// MEH-3375 — before an admin blocks a user, the confirm shows what the block
// takes down. The cells that matter: no business · business × 0 / 1 / many
// open bookings · the read failing (the block must not be reachable then,
// or the admin blocks blind — the bug this card exists for).

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

vi.mock("next-intl", () => ({
  // The real he.json strings, with {name}-style placeholders filled in.
  useTranslations: (scope) => (key, values = {}) => {
    const raw = `${scope}.${key}`.split(".").reduce((o, k) => o?.[k], he) ?? key;
    return heFmt(String(raw), values);
  },
}));

const USER = { id: "u1", name: "נועה" };

function renderWith(impact, props = {}) {
  if (impact === "fail") apiMock.get.mockRejectedValue({ response: { status: 500 } });
  else apiMock.get.mockResolvedValue({ data: impact });
  const onConfirm = vi.fn();
  render(
    <BlockUserConfirm user={USER} busy={false} onConfirm={onConfirm} onClose={() => {}} {...props} />
  );
  return { onConfirm };
}

const submit = () => screen.getByTestId("block-confirm-submit");

describe("BlockUserConfirm (MEH-3375)", () => {


  it("asks the impact endpoint for this user", async () => {
    renderWith({ business_name: null, open_bookings: 0, own_orders: 0, own_repeats: 0 });
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith("/admin/users/u1/block-impact"));
  });

  it("a user with no live business: the plain sentence, no bookings line", async () => {
    renderWith({ business_name: null, open_bookings: 0, own_orders: 0, own_repeats: 0 });
    expect(await screen.findByText(/לא תהיה אפשרות להתחבר לחשבון/)).toBeTruthy();
    expect(screen.queryByTestId("block-confirm-bookings")).toBeNull();
    expect(screen.queryByText(/"הפעל"/)).toBeNull();
  });

  it("a business with no open bookings", async () => {
    renderWith({ business_name: "מאפיית הגליל", open_bookings: 0, own_orders: 0, own_repeats: 0 });
    expect(await screen.findByText(/בית העסק "מאפיית הגליל" יוסתר מהאתר/)).toBeTruthy();
    expect(screen.getByTestId("block-confirm-bookings").textContent).toBe("אין בו הזמנות פתוחות.");
    expect(screen.getByText("הפעל").tagName).toBe("STRONG");
  });

  it("one open booking", async () => {
    renderWith({ business_name: "מאפיית הגליל", open_bookings: 1, own_orders: 0, own_repeats: 0 });
    await screen.findByTestId("block-confirm-bookings");
    expect(screen.getByTestId("block-confirm-bookings").textContent).toBe(
      "הזמנה פתוחה אחת תבוטל, ומי שהזמינה תקבל מייל."
    );
  });

  it("many open bookings name the count", async () => {
    renderWith({ business_name: "מאפיית הגליל", open_bookings: 7, own_orders: 0, own_repeats: 0 });
    await screen.findByTestId("block-confirm-bookings");
    expect(screen.getByTestId("block-confirm-bookings").textContent).toBe(
      "7 הזמנות פתוחות יבוטלו, וכל מי שהזמינה תקבל מייל."
    );
  });

  it("the block button waits for the count, then confirms", async () => {
    const { onConfirm } = renderWith({ business_name: "מאפיית הגליל", open_bookings: 2, own_orders: 0, own_repeats: 0 });
    expect(submit().disabled).toBe(true);
    await screen.findByTestId("block-confirm-bookings");
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("a failed read says so and keeps the block out of reach", async () => {
    const { onConfirm } = renderWith("fail");
    expect(await screen.findByText(/לא הצלחנו לבדוק אם יש הזמנות פתוחות/)).toBeTruthy();
    // «נסו שוב» stands in its place (MEH-4467), so there is no block to press.
    expect(screen.queryByTestId("block-confirm-submit")).toBeNull();
    fireEvent.click(screen.getByTestId("block-confirm-retry"));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("a reply of an unexpected shape counts as a failed read", async () => {
    const { onConfirm } = renderWith({ business_name: "מאפיית הגליל", open_bookings: "two", own_orders: 0, own_repeats: 0 });
    expect(await screen.findByText(/לא הצלחנו לבדוק אם יש הזמנות פתוחות/)).toBeTruthy();
    // «נסו שוב» stands in its place (MEH-4467), so there is no block to press.
    expect(screen.queryByTestId("block-confirm-submit")).toBeNull();
    fireEvent.click(screen.getByTestId("block-confirm-retry"));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // MEH-4467 — what the account itself still has open as a customer:
  // 0 / 1 / many orders × left alone / ticked, and weekly repeats.
  const own = (own_orders, own_repeats = 0) => ({
    business_name: null,
    open_bookings: 0,
    own_orders,
    own_repeats,
  });

  it("no open orders: no tick to offer, and the block cancels nothing", async () => {
    const { onConfirm } = renderWith(own(0));
    await screen.findByText(/לא תהיה אפשרות להתחבר לחשבון/);
    expect(screen.queryByTestId("block-cancel-orders")).toBeNull();
    expect(screen.queryByTestId("block-confirm-repeats")).toBeNull();
    fireEvent.click(submit());
    expect(onConfirm).toHaveBeenCalledWith({ cancelOrders: false });
  });

  it.each([
    [1, "לחשבון הזה יש הזמנה אחת פתוחה אצל בית עסק."],
    [2, "לחשבון הזה יש שתי הזמנות פתוחות אצל בתי עסק."],
    [5, "לחשבון הזה יש 5 הזמנות פתוחות אצל בתי עסק."],
  ])("%i open orders are named, and stay unless ticked", async (count, line) => {
    const { onConfirm } = renderWith(own(count));
    expect(await screen.findByText(line)).toBeTruthy();
    expect(screen.getByTestId("block-cancel-orders").checked).toBe(false);
    fireEvent.click(submit());
    expect(onConfirm).toHaveBeenCalledWith({ cancelOrders: false });
  });

  it("ticked: the block asks to cancel them too", async () => {
    const { onConfirm } = renderWith(own(3));
    fireEvent.click(await screen.findByTestId("block-cancel-orders"));
    fireEvent.click(submit());
    expect(onConfirm).toHaveBeenCalledWith({ cancelOrders: true });
  });

  it("weekly repeats stop with the block, with nothing to tick", async () => {
    renderWith(own(0, 2));
    expect((await screen.findByTestId("block-confirm-repeats")).textContent).toBe(
      "שתי הזמנות קבועות ייעצרו."
    );
    expect(screen.queryByTestId("block-cancel-orders")).toBeNull();
  });
});
