// MEH-3734 — after joining, the member card says what happens next, how she
// pays, and how to leave: the «לא יודעת למה נרשמתי, לא יודעת איך לבטל» report
// (Sapir 23/11). Renders the panel the detail page uses.
import { beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import GroupBuyMemberPanel from "@/components/group-buy/GroupBuyMemberPanel";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => Object.assign((key, p) => (p ? `${key} ${Object.values(p).join(" ")}` : key), { rich: (key) => key }),
}));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "1 בינואר 2099", formatDate: () => "1 בינואר 2099" }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api", () => ({ default: { patch: vi.fn() } }));


const GB = {
  id: "gb-1", status: "open", deadline: "2099-01-01T00:00:00", unit: "ק\"ג",
  price_per_unit_group: 13, producer_name: "טחנת אבן", units_left: null,
  pickup_starts_at: null, pickup_ends_at: null,
  user_committed: true, user_commit: { quantity: 1 },
};
const onCancel = vi.fn();
const panel = (over = {}, joinable = true) =>
  render(<GroupBuyMemberPanel gb={{ ...GB, ...over }} joinable={joinable} full={false} cancelling={false} onCancel={onCancel} onChanged={() => {}} />);
const text = (id) => screen.queryByTestId(id)?.textContent ?? null;

describe("member card: what happens next (MEH-3734)", () => {
  it("open group: email when it reaches the goal, no commitment if it misses by the deadline", () => {
    panel();
    expect(text("group-buy-member-next")).toMatch(/^member_next_open /);
  });

  it("funded with a pickup time: says the group reached its goal and when to pick up", () => {
    panel({ status: "funded", pickup_starts_at: "2099-01-02T08:00:00", pickup_ends_at: "2099-01-02T10:00:00" });
    expect(text("group-buy-member-next")).toMatch(/^member_next_funded_pickup /);
  });

  it("funded with no pickup time: no line (the page header already says to contact the business)", () => {
    panel({ status: "funded" });
    expect(text("group-buy-member-next")).toBeNull();
  });

  it("a delivery-only group never shows a pickup time, even if one was saved", () => {
    panel({ status: "funded", delivery_note: "משלוח עד הבית", pickup_starts_at: "2099-01-02T08:00:00", pickup_ends_at: "2099-01-02T10:00:00" });
    expect(text("group-buy-member-next")).toBeNull();
  });

  it("shows her the note she wrote, and nothing when there is none or the group is off (MEH-4467)", () => {
    const { unmount } = panel({ user_commit: { quantity: 1, note: "אלרגיה לאגוזים" } });
    expect(text("group-buy-my-note")).toMatch(/^my_note .*אלרגיה לאגוזים/);
    unmount();
    const { unmount: closePlain } = panel();
    expect(text("group-buy-my-note")).toBeNull();
    closePlain();
    panel({ status: "cancelled", user_commit: { quantity: 1, note: "אלרגיה לאגוזים" } }, false);
    expect(text("group-buy-my-note")).toBeNull();
  });

  it("says nothing is paid now, with the page's existing pay line", () => {
    panel();
    expect(text("group-buy-member-pay")).toBe("pay_line");
  });

  it("leaving is a real button, and the card links to all her groups", () => {
    panel();
    const cancel = screen.getByTestId("group-buy-member-cancel");
    expect(cancel.tagName).toBe("BUTTON");
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("group-buy-my-groups").getAttribute("href")).toBe("/my-group-buys");
  });

  it("not joinable (deadline passed or group cancelled): no leave button and no «next» line, the link stays", () => {
    panel({}, false);
    expect(screen.queryByTestId("group-buy-member-cancel")).toBeNull();
    expect(text("group-buy-member-next")).toBeNull();
    expect(screen.getByTestId("group-buy-my-groups")).toBeTruthy();
  });

  it.each(["cancelled", "expired", "fulfilled"])("a %s group drops the pay line: nothing is left to arrange", (status) => {
    panel({ status }, false);
    expect(text("group-buy-member-pay")).toBeNull();
  });

  it("a cancelled group no longer says she joined", () => {
    panel({ status: "cancelled" }, false);
    expect(text("group-buy-member-off")).toBe("member_off");
    expect(document.body.textContent).not.toContain("committed_confirm");
  });

  it("a member who may have paid ahead is told whom to ask, others are not", () => {
    panel({ status: "cancelled", refund_note: true }, false);
    expect(text("group-buy-refund-note")).toContain("refund_note");
    cleanup();
    panel({ status: "cancelled", refund_note: false }, false);
    expect(screen.queryByTestId("group-buy-refund-note")).toBeNull();
  });

  it("a funded group past its deadline (not joinable, pickup still ahead) keeps the pay line", () => {
    panel({ status: "funded" }, false);
    expect(text("group-buy-member-pay")).toBe("pay_line");
  });

  it("an open group with no deadline shows no «next» line rather than «…עד ,…»", () => {
    panel({ deadline: null });
    expect(text("group-buy-member-next")).toBeNull();
  });
});

// MEH-4467: what she typed is what is asked for. Past the room left the server
// refuses and says how much there is; nothing smaller is saved in its place.
describe("member card: changing the quantity", () => {
  const LEFT = "נשארו רק שתי יחידות בקבוצה הזאת";
  const save = async (typed, over = {}) => {
    panel({ units_left: 2, user_commit: { quantity: 1 }, ...over });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: typed } });
    fireEvent.click(screen.getByTestId("group-buy-qty-save"));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
  };
  beforeEach(() => vi.clearAllMocks());

  it("more than the room left: asks for that number, shows the server's reason, no «updated»", async () => {
    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { detail: LEFT } } });
    await save("9");
    expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: 9 });
    expect(await screen.findByText(LEFT)).toBeInTheDocument();
    expect(showToast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("spinbutton")).toHaveValue(9);
  });

  it("room that opened since the page loaded is used", async () => {
    api.patch.mockResolvedValueOnce({ data: {} });
    await save("5");
    expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: 5 });
    await waitFor(() => expect(showToast.success).toHaveBeenCalledWith("quantity_updated_toast"));
  });

  it.each([["", 0], ["250", 250]])("«%s» is not turned into another number", async (typed, sent) => {
    api.patch.mockRejectedValueOnce({ response: { status: 422, data: {} } });
    await save(typed, { units_left: null });
    expect(api.patch).toHaveBeenCalledWith("/group-buys/gb-1/commit", { quantity: sent });
    expect(await screen.findByText("errors.action_failed")).toBeInTheDocument();
  });
});
