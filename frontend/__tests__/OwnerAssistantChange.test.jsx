/**
 * MEH-2109 — a change the dashboard assistant prepared with an owner tool.
 * No change: no button. A change: «אישור השינוי» sends exactly the preview the
 * server handed back to /chat/owner/confirm and shows the server's line; «לא עכשיו»
 * sends nothing; a refused change shows the server's line and the
 * buttons go away either way.
 */
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/producer/dashboard",
  Link: ({ href, children, onClick, ...rest }) => createElement("a", { href, onClick, ...rest }, children),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: 7, role: "producer", producer_id: 3 } }) }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
const { default: OwnerAssistant } = await import("@/components/owner-assistant/OwnerAssistant");

const C = he.owner_assistant.change;
const CHANGE = {
  tool: "update_business_profile",
  arguments: { short_description: "לחם מחמצת" },
  confirm_token: "1734700000.abc",
};

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OwnerAssistant />
    </NextIntlClientProvider>,
  );
const ask = async (data) => {
  api.post.mockResolvedValueOnce({ data });
  renderIt();
  fireEvent.click(screen.getByTestId("owner-assistant-open"));
  fireEvent.change(screen.getByTestId("owner-assistant-input"), { target: { value: "תשני את התיאור" } });
  fireEvent.submit(screen.getByTestId("owner-assistant-input").form);
  await screen.findByText(data.reply);
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("a change the assistant prepared", () => {
  it("an answer with no change shows no button", async () => {
    await ask({ reply: "סתם תשובה" });
    expect(screen.queryByTestId("owner-assistant-change")).toBeNull();
  });

  it("names the kind of change from the tool, not from the assistant's words", async () => {
    await ask({ reply: "משהו שלא קשור", change: { ...CHANGE, tool: "decline_order" } });
    expect(screen.getByTestId("owner-assistant-change-kind").textContent).toBe(he.owner_assistant.change.tools.decline_order);
  });

  it("names the exact mark of an order-status change", async () => {
    await ask({ reply: "סימנתי שמוכנה", change: { ...CHANGE, tool: "update_order_status", arguments: { action: "cancel" } } });
    expect(screen.getByTestId("owner-assistant-change-kind").textContent).toBe(C.tools.update_order_status_cancel);
    // A «ביטול» button here would read as doing the cancel.
    expect(screen.getByTestId("owner-assistant-change-drop").textContent).toBe(he.reviews.invite_later);
  });

  it.each([
    ["save_faq", { question: "יש חניה?", answer: "כן" }, "save_faq_new"],
    ["save_faq", { faq_id: "a", answer: "לא" }, "save_faq_edit"],
    ["save_faq", { faq_id: "a" }, "save_faq_still_right"],
    ["set_page_video", { url: "https://youtu.be/x" }, "set_page_video"],
    ["set_page_video", { remove: true }, "set_page_video_remove"],
    ["save_location", { kind: "pickup", city: "חיפה" }, "save_location_pickup"],
    ["save_location", { kind: "branch", city: "חיפה" }, "save_location_branch"],
    ["save_location", { kind: "market_stand", city: "חיפה" }, "save_location_market_stand"],
    ["save_location", { location_id: "a", label: "הדוכן" }, "save_location"],
    ["save_sections", { sections: [], remove: [] }, "save_sections"],
    ["save_sections", { sections: [], remove: ["b"] }, "save_sections_remove"],
    ["arrange_products", { product_ids: ["a"], section_id: "s" }, "arrange_products_section"],
    ["arrange_products", { product_ids: ["a"], no_section: true }, "arrange_products_none"],
    ["arrange_products", { product_ids: ["a"], to_top: true }, "arrange_products_top"],
    ["answer_holiday_hours", { choice: "as_usual" }, "answer_holiday_hours_as_usual"],
    ["answer_holiday_hours", { choice: "closed" }, "answer_holiday_hours_closed"],
    ["set_group_buy_status", { status: "cancelled" }, "set_group_buy_status_cancelled"],
    ["set_group_buy_status", { status: "fulfilled" }, "set_group_buy_status_fulfilled"],
    ["set_availability", { state: "on_vacation" }, "set_availability_on_vacation"],
    ["set_availability", { state: "accepting_orders" }, "set_availability_accepting_orders"],
    ["update_event", { event_id: "a", is_active: false }, "update_event_cancel"],
    ["update_event", { event_id: "a", title: "קטיף" }, "update_event"],
    ["update_workshop", { workshop_id: "a", is_active: false }, "update_workshop_cancel"],
  ])("%s with %o says exactly what it does", async (tool, args, key) => {
    await ask({ reply: "הכנתי", change: { ...CHANGE, tool, arguments: args } });
    expect(screen.getByTestId("owner-assistant-change-kind").textContent).toBe(C.tools[key]);
  });

  it("an unknown mark falls back to the tool's own line", async () => {
    await ask({ reply: "עדכון", change: { ...CHANGE, tool: "update_order_status", arguments: { action: "x.y" } } });
    expect(screen.getByTestId("owner-assistant-change-kind").textContent).toBe(C.tools.update_order_status);
  });

  const rowsOf = () => within(screen.getByTestId("owner-assistant-change-values")).getAllByRole("listitem").map((li) => li.textContent);

  it("shows the values the button will save, whatever the answer above says", async () => {
    const args = {
      phone: "0501234567", instagram: "sapir_bakery", free_delivery_above_ils: 200, final_total_agorot: 12050,
      clear: ["website", "payment"], product_id: "7d6a2c1e-0f3b-4a55-9a77-0d6a2c1e0f3b", note: "עד גמר המלאי",
    };
    await ask({ reply: "רק תיאור", change: { ...CHANGE, arguments: args } });
    const gone = (/** @type {string} */ field) => C.cleared.replace("{field}", field);
    expect(rowsOf()).toEqual([
      `${C.fields.phone}: 0501234567`,
      `${C.fields.instagram}: sapir_bakery`,
      `${C.fields.free_delivery_above_ils}: 200`,
      `${C.fields.final_total_agorot}: 120.5`,
      gone(C.fields.website),
      gone(C.fields.payment),
      "עד גמר המלאי",
    ]);
    expect(screen.queryByTestId("owner-assistant-change-more")).toBeNull();
  });

  it.each([{ price_on_request: true }, { order_days_ahead: 3 }, { primary_contact_method: "phone" }, { clear: ["storage_info"] }])(
    "says there is more when %j has no row of its own",
    async (args) => {
      await ask({ reply: "שינוי", change: { ...CHANGE, arguments: args } });
      expect(screen.getByTestId("owner-assistant-change-more").textContent).toBe(C.more);
      expect(screen.queryByTestId("owner-assistant-change-values")).toBeNull();
    },
  );

  it.each([{ special_hours: [] }, { order_window: {} }, { payment: { methods: ["bit"] } }])(
    "an emptied list or a code (%j) says there is more",
    async (args) => {
      await ask({ reply: "שינוי", change: { ...CHANGE, arguments: args } });
      expect(screen.getByTestId("owner-assistant-change-more").textContent).toBe(C.more);
    },
  );

  it("hours with no day beside them say there is more", async () => {
    await ask({ reply: "שעות", change: { ...CHANGE, arguments: { order_window: { sunday: [{ open: "09:00", close: "13:00" }] } } } });
    expect(rowsOf()).toEqual(["09:00", "13:00"]);
    expect(screen.getByTestId("owner-assistant-change-more")).toBeTruthy();
  });

  it("a change with nothing but an id shows no empty list", async () => {
    await ask({ reply: "אמחק", change: { ...CHANGE, tool: "delete_recipe", arguments: { recipe_id: "7d6a2c1e-0f3b-4a55-9a77-0d6a2c1e0f3b" } } });
    expect(screen.queryByTestId("owner-assistant-change-values")).toBeNull();
  });

  it("a network error keeps the card, so she can press again", async () => {
    await ask({ reply: "התיאור ישתנה", change: CHANGE });
    api.post.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(screen.getByRole("button", { name: C.apply }));
    expect((await screen.findByTestId("owner-assistant-change-error")).textContent).toBe(C.failed);
    expect(screen.getByTestId("owner-assistant-change")).toBeTruthy();
    api.post.mockResolvedValueOnce({ data: { ok: true, reply: "השינוי נשמר." } });
    fireEvent.click(screen.getByRole("button", { name: C.apply }));
    expect((await screen.findByTestId("owner-assistant-change-line")).textContent).toBe("השינוי נשמר.");
    expect(api.post).toHaveBeenCalledTimes(3);
  });

  it("an answer that arrives after «שיחה חדשה» does not touch the new chat's card", async () => {
    await ask({ reply: "התיאור ישתנה", change: CHANGE });
    let release;
    api.post.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: C.apply }));
    fireEvent.click(screen.getByTestId("owner-assistant-new-chat"));
    api.post.mockResolvedValueOnce({ data: { reply: "שינוי חדש", change: CHANGE } });
    fireEvent.change(screen.getByTestId("owner-assistant-input"), { target: { value: "עוד שינוי" } });
    fireEvent.submit(screen.getByTestId("owner-assistant-input").form);
    await screen.findByText("שינוי חדש");
    release({ data: { ok: true, reply: "השינוי נשמר." } });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByTestId("owner-assistant-change")).toBeTruthy();
    expect(screen.queryByTestId("owner-assistant-change-line")).toBeNull();
  });

  it("a tool with no label still says it is a change to the page", async () => {
    await ask({ reply: "תשובה", change: { ...CHANGE, tool: "brand_new_tool" } });
    expect(screen.getByTestId("owner-assistant-change-kind").textContent).toBe(he.owner_assistant.change.tools.other);
  });

  it("«אישור השינוי» sends the preview as it came and shows the saved line", async () => {
    await ask({ reply: "התיאור ישתנה", change: CHANGE });
    api.post.mockResolvedValueOnce({ data: { ok: true, reply: "השינוי נשמר." } });
    fireEvent.click(screen.getByRole("button", { name: C.apply }));
    expect((await screen.findByTestId("owner-assistant-change-line")).textContent).toBe("השינוי נשמר.");
    expect(api.post).toHaveBeenLastCalledWith("/chat/owner/confirm", { ...CHANGE, locale: "he" });
    expect(screen.queryByTestId("owner-assistant-change")).toBeNull();
  });

  it("«לא עכשיו» sends nothing", async () => {
    await ask({ reply: "התיאור ישתנה", change: CHANGE });
    fireEvent.click(screen.getByRole("button", { name: he.reviews.invite_later }));
    expect(screen.getByTestId("owner-assistant-change-line").textContent).toBe(C.dropped);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("owner-assistant-change")).toBeNull();
  });

  it("a refused change shows the server's line", async () => {
    await ask({ reply: "התיאור ישתנה", change: CHANGE });
    api.post.mockResolvedValueOnce({ data: { ok: false, reply: "השינוי הזה כבר לא בתוקף." } });
    fireEvent.click(screen.getByRole("button", { name: C.apply }));
    expect((await screen.findByTestId("owner-assistant-change-line")).textContent).toBe("השינוי הזה כבר לא בתוקף.");
  });
});
