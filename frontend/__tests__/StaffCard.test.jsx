/**
 * MEH-3526 — «צוות להזמנות» on the owner's tools tab.
 * 0 / 1 / many rows, the cap (expired invites do not count), invite, remove,
 * and no card at all while on-site ordering is off (settings 404 → null).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import StaffCard from "@/components/dashboard/staff/StaffCard";
import { confirmAsked } from "./helpers/ask-first";

const loadSettings = vi.fn();
const loadWindows = vi.fn();
vi.mock("@/lib/product-orders", () => ({ loadSettings: (...a) => loadSettings(...a), loadWindows: () => loadWindows() }));
const listStaff = vi.fn();
const inviteStaff = vi.fn();
const removeStaff = vi.fn();
const changeStaffOrders = vi.fn();
vi.mock("@/lib/staff", () => ({
  listStaff: (...a) => listStaff(...a),
  inviteStaff: (...a) => inviteStaff(...a),
  removeStaff: (...a) => removeStaff(...a),
  changeStaffOrders: (...a) => changeStaffOrders(...a),
}));

const row = (n, extra = {}) => ({ id: `id-${n}`, email: `p${n}@example.com`, status: "active", expired: false, created_at: "2026-11-24T10:00:00Z", ...extra });
const card = (
  <NextIntlClientProvider locale="he" messages={he}>
    <StaffCard />
  </NextIntlClientProvider>
);
const renderCard = () => render(card);

beforeEach(() => {
  loadSettings.mockReset().mockResolvedValue({});
  listStaff.mockReset();
  inviteStaff.mockReset();
  removeStaff.mockReset();
  changeStaffOrders.mockReset().mockResolvedValue({});
  loadWindows.mockReset().mockResolvedValue({ windows: [], pickupPoints: [] });
});

describe("MEH-3526 StaffCard", () => {
  it("renders nothing while on-site ordering is off", async () => {
    loadSettings.mockResolvedValue(null);
    const { container } = renderCard();
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    expect(listStaff).not.toHaveBeenCalled();
  });

  it.each([["#staff", 1], ["", 0]])("address hash %j: scrolls to the card %i times once it mounts", async (hash, times) => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.location.hash = hash;
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    const { rerender } = renderCard();
    expect(await screen.findByTestId("tools-group-staff")).toHaveAttribute("id", "staff");
    // The card is in the DOM before React runs the effect that scrolls to it;
    // on a loaded runner the query answers in between. React runs a waiting
    // effect before it renders again, so after this line it has run.
    rerender(card);
    expect(scroll).toHaveBeenCalledTimes(times);
    // MEH-4821: one closed row; the link that leads to it opens it.
    expect(screen.getByTestId("staff-card").open).toBe(Boolean(times));
    window.location.hash = "";
    delete Element.prototype.scrollIntoView;
  });

  // MEH-4031: its own «צוות» group, so it no longer reads as part of «תוכן».
  // The heading is inside the component, so the «ordering off» case above
  // (empty DOM) also proves the heading never stands alone.
  it("sits in its own «צוות» group: h2 for the group, h3 for the card", async () => {
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    renderCard();
    const group = await screen.findByTestId("tools-group-staff");
    const h2 = group.querySelector("h2");
    expect(h2).toHaveTextContent(/^צוות$/);
    const card = screen.getByTestId("staff-card");
    expect(group.contains(card)).toBe(true);
    expect(card.querySelector("h3")).toHaveTextContent("צוות להזמנות");
    expect(card.contains(h2)).toBe(false);
  });

  it("0 rows: the empty line and the invite form", async () => {
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    renderCard();
    expect(await screen.findByTestId("staff-empty")).toBeInTheDocument();
    expect(screen.getByTestId("staff-invite-form")).toBeInTheDocument();
    expect(screen.getByTestId("staff-count")).toHaveTextContent("0 מתוך 5");
  });

  it("1 row: its address and status, and removing it reloads", async () => {
    listStaff.mockResolvedValueOnce({ staff: [row(1)], max_staff: 5 }).mockResolvedValueOnce({ staff: [], max_staff: 5 });
    removeStaff.mockResolvedValue(undefined);
    renderCard();
    expect(await screen.findByText("p1@example.com")).toBeInTheDocument();
    expect(screen.getByTestId("staff-row-status")).toHaveTextContent("בצוות");
    fireEvent.click(screen.getByTestId("staff-remove"));
    expect(screen.getByTestId("ask-first")).toHaveTextContent("p1@example.com");
    confirmAsked(removeStaff);
    await waitFor(() => expect(removeStaff).toHaveBeenCalledWith("id-1"));
    expect(await screen.findByTestId("staff-empty")).toBeInTheDocument();
  });

  it("many rows at the cap: the form gives way to «הצוות מלא»", async () => {
    listStaff.mockResolvedValue({ staff: [1, 2, 3, 4, 5].map((n) => row(n)), max_staff: 5 });
    renderCard();
    expect(await screen.findByTestId("staff-full")).toBeInTheDocument();
    expect(screen.queryByTestId("staff-invite-form")).toBeNull();
    expect(screen.getAllByTestId("staff-row")).toHaveLength(5);
  });

  it("an expired invite does not count, and offers «שליחה מחדש»", async () => {
    const rows = [1, 2, 3, 4].map((n) => row(n)).concat(row(5, { status: "pending", expired: true }));
    listStaff.mockResolvedValue({ staff: rows, max_staff: 5 });
    inviteStaff.mockResolvedValue(row(5, { status: "pending" }));
    renderCard();
    expect(await screen.findByTestId("staff-invite-form")).toBeInTheDocument();
    expect(screen.getByTestId("staff-count")).toHaveTextContent("4 מתוך 5");
    fireEvent.click(screen.getByTestId("staff-resend"));
    await waitFor(() => expect(inviteStaff).toHaveBeenCalledWith("p5@example.com", undefined));
  });

  it("an owner whose address is not confirmed gets the button that sends the mail again", async () => {
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    inviteStaff.mockRejectedValueOnce({ response: { status: 403, data: { detail: { code: "email_unverified", message: "צריך לאמת את כתובת המייל" } } } });
    renderCard();
    const field = await screen.findByTestId("staff-email");
    fireEvent.change(field, { target: { value: "new@example.com" } });
    fireEvent.submit(screen.getByTestId("staff-invite-form"));
    expect(await screen.findByTestId("unverified-email-notice")).toHaveTextContent(he.auth.verify.resend);
    expect(screen.queryByTestId("staff-message")).toBeNull();
  });

  it("an invite sends the address and confirms; a 409 shows the server's reason", async () => {
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    inviteStaff.mockResolvedValueOnce(row(9, { status: "pending" })).mockRejectedValueOnce({ response: { status: 409, data: { detail: "הכתובת הזאת כבר בצוות של בית העסק." } } });
    renderCard();
    const field = await screen.findByTestId("staff-email");
    fireEvent.change(field, { target: { value: "new@example.com" } });
    fireEvent.submit(screen.getByTestId("staff-invite-form"));
    expect(await screen.findByTestId("staff-message")).toHaveTextContent("new@example.com");
    fireEvent.change(field, { target: { value: "new@example.com" } });
    fireEvent.submit(screen.getByTestId("staff-invite-form"));
    await waitFor(() => expect(screen.getByTestId("staff-message")).toHaveTextContent("הכתובת הזאת כבר בצוות של בית העסק."));
  });
});

// Sapir 26/12: a branch's worker saw, and was alerted about, every branch.
describe("MEH-4467 which orders each person gets", () => {
  const S = he.dashboard.producer.orders.scope;
  const NORTH = { id: "00000000-0000-4000-8000-0000000000a1", label: "צפון", city: "חיפה" };
  const split = () => loadWindows.mockResolvedValue({ windows: [{ fulfilment: "delivery" }], pickupPoints: [NORTH] });

  it("nothing to choose: no field on the row or the form", async () => {
    listStaff.mockResolvedValue({ staff: [row(1)], max_staff: 5 });
    renderCard();
    await screen.findByTestId("staff-row");
    expect(screen.queryByTestId("staff-scope")).toBeNull();
    expect(screen.queryByTestId("staff-invite-scope")).toBeNull();
  });

  it("an invite carries the choice, and the form goes back to every order", async () => {
    split();
    listStaff.mockResolvedValue({ staff: [], max_staff: 5 });
    inviteStaff.mockResolvedValue({});
    renderCard();
    const which = await screen.findByTestId("staff-invite-scope");
    fireEvent.change(which, { target: { value: NORTH.id } });
    fireEvent.change(screen.getByTestId("staff-email"), { target: { value: "n@example.com" } });
    fireEvent.submit(screen.getByTestId("staff-invite-form"));
    await waitFor(() => expect(inviteStaff).toHaveBeenCalledWith("n@example.com", { orders_scope: "point", pickup_location_id: NORTH.id }));
    await waitFor(() => expect(screen.getByTestId("staff-invite-scope").value).toBe("all"));
  });

  it("a member's choice is saved at once, and a refused one goes back", async () => {
    split();
    listStaff.mockResolvedValue({ staff: [row(1)], max_staff: 5 });
    renderCard();
    const which = await screen.findByTestId("staff-scope");
    fireEvent.change(which, { target: { value: "deliveries" } });
    await waitFor(() => expect(changeStaffOrders).toHaveBeenCalledWith("id-1", { orders_scope: "deliveries" }));
    expect(await screen.findByTestId("staff-scope-saved")).toBeTruthy();
    changeStaffOrders.mockRejectedValue({});
    fireEvent.change(which, { target: { value: NORTH.id } });
    expect(await screen.findByTestId("staff-message")).toBeTruthy();
    expect(which.value).toBe("all");
    expect(screen.queryByTestId("staff-scope-saved")).toBeNull();
  });

  it("her point was deleted: says no orders come, even with nothing left to split", async () => {
    listStaff.mockResolvedValue({ staff: [row(1, { orders_scope: "point", pickup_location_id: null })], max_staff: 5 });
    renderCard();
    const which = await screen.findByTestId("staff-scope");
    expect(which.selectedOptions[0].textContent).toBe(S.lost);
    expect(screen.getByTestId("staff-row").textContent).toContain(S.lost_hint);
  });
});
