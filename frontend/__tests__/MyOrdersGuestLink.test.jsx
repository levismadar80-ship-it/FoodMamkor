// MEH-4070: on «ההזמנות שלי», an account whose phone is not verified is offered
// the way to see orders sent as a guest from that phone. Cells: phone verified
// (no card) · phone on the account, unverified (the WhatsApp code card) · no
// phone (a field first) × the list empty / with rows, and the page still
// loading or failing (no card). After a code is confirmed the lists are read
// again and the menu link's cache is dropped.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import MyOrdersClient from "@/app/[locale]/my-orders/MyOrdersClient";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/my-orders" }));
const authRef = { current: null };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authRef.current, useOptionalAuth: () => authRef.current }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
const clearGate = vi.fn();
vi.mock("@/lib/my-orders-nav-cache", async (actual) => ({ ...(await actual()), clearMyOrdersNavGate: () => clearGate() }));

const copy = he.my_orders.guest_link;
const P = "7d1f5f3e-1c2b-4e5a-9f00-000000000001";
const NOW = new Date().toISOString();
const order = {
  id: "11111111-1111-4111-8111-111111111111", status: "pending", producer_id: P, producer_name: "מאפיית הכפר",
  created_at: NOW, can_cancel: true, customer_name: "דנה", delivery_city: null, delivery_fee_agorot: 0,
  estimated_total_agorot: 5000, expires_at: null, final_total_agorot: null, fulfilment: "pickup", items: [],
  note: null, phone_masked: "05x-xxx-4567", pickup_code: null, proposal: null, slot_start: NOW, slot_end: NOW,
};

/** @param {{ orders?: any[] | number }} lists a number answers that HTTP error for every source */
function serve({ orders = [] } = {}) {
  api.get.mockImplementation(async (path) => {
    if (typeof orders === "number") throw { response: { status: orders } };
    if (path === "/users/me/product-orders") return { data: { orders } };
    if (path === "/users/me/group-buys") return { data: { group_buys: [] } };
    return { data: [] };
  });
}

function signIn(over = {}) {
  authRef.current = {
    user: { id: "u1", phone: null, phone_verified: false, ...over },
    loading: false,
    updateProfile: vi.fn(async (patch) => { authRef.current.user = { ...authRef.current.user, ...patch }; }),
    refreshUser: vi.fn(async () => {}),
  };
  return authRef.current;
}

const mount = () => render(
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <MyOrdersClient />
  </NextIntlClientProvider>,
);

/** The row is closed until its button is tapped. */
async function openRow() {
  const card = await screen.findByTestId("my-orders-guest-link");
  fireEvent.click(within(card).getByTestId("my-orders-guest-toggle"));
  return card;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  clearGate.mockReset();
  sessionStorage.clear();
});

describe("guest orders on «ההזמנות שלי»", () => {
  it("a verified phone: no card, with an empty list", async () => {
    signIn({ phone: "0501234567", phone_verified: true });
    serve();
    mount();
    await screen.findByText(he.my_orders.empty);
    expect(screen.queryByTestId("my-orders-guest-link")).toBeNull();
  });

  it("a verified phone: no card, with rows", async () => {
    signIn({ phone: "0501234567", phone_verified: true });
    serve({ orders: [order] });
    mount();
    await screen.findByTestId("my-orders-active");
    expect(screen.queryByTestId("my-orders-guest-link")).toBeNull();
  });

  it.each([["with a phone", "0501234567"], ["without one", null]])("closed first, %s: the question and its button only; its close button closes it again", async (_, phone) => {
    signIn({ phone });
    serve({ orders: [order] });
    mount();
    const card = await screen.findByTestId("my-orders-guest-link");
    const toggle = within(card).getByTestId("my-orders-guest-toggle");
    const closed = () => {
      expect(within(card).getByText(copy.title)).toBeInTheDocument();
      expect(toggle).toHaveTextContent(copy.open);
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(within(card).getAllByRole("button")).toHaveLength(1);
      expect(within(card).queryByRole("textbox")).toBeNull();
    };
    closed();
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent(he.common.date_field.cancel);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(card).getAllByText(copy.title)).toHaveLength(1);
    expect(within(card).getAllByRole("button")).toHaveLength(2);
    fireEvent.click(toggle);
    closed();
  });

  it("a code already sent, then the page reloads: the row opens on the code box", async () => {
    signIn({ phone: "0501234567" });
    serve();
    api.post.mockResolvedValue({ data: {} });
    const { unmount } = mount();
    await openRow();
    fireEvent.click(within(screen.getByTestId("user-phone-verify-card")).getByRole("button"));
    await within(screen.getByTestId("user-phone-verify-card")).findByRole("textbox");
    unmount();
    mount();
    const card = await screen.findByTestId("my-orders-guest-link");
    expect(within(card).getByTestId("my-orders-guest-toggle")).toHaveAttribute("aria-expanded", "true");
    expect(await within(card).findByRole("textbox")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("an unverified phone and an empty list: the code card under the empty state", async () => {
    signIn({ phone: "0501234567" });
    serve();
    mount();
    const card = await openRow();
    expect(within(card).getByTestId("user-phone-verify-card")).toBeInTheDocument();
    expect(within(card).getByText(copy.title)).toBeInTheDocument();
    expect(within(card).getByText(copy.verify_description)).toBeInTheDocument();
    expect(screen.getByText(he.my_orders.empty)).toBeInTheDocument();
  });

  it("an unverified phone with rows: the card comes after the list", async () => {
    signIn({ phone: "0501234567" });
    serve({ orders: [order] });
    mount();
    const card = await screen.findByTestId("my-orders-guest-link");
    const list = screen.getByTestId("my-orders-active");
    expect(list.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("confirming the code reads the lists again and drops the menu cache", async () => {
    const auth = signIn({ phone: "0501234567" });
    serve();
    mount();
    await openRow();
    const card = screen.getByTestId("user-phone-verify-card");
    api.post.mockResolvedValue({ data: {} });
    fireEvent.click(within(card).getByRole("button"));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/users/me/verify-phone"));
    const reads = api.get.mock.calls.length;
    // Verified from the confirm on: the read on opening still finds it unverified.
    auth.refreshUser.mockImplementation(async () => { authRef.current = { ...auth, user: { ...auth.user, phone_verified: true } }; });
    serve({ orders: [order] });
    fireEvent.change(await within(card).findByRole("textbox"), { target: { value: "123456" } });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/users/me/verify-phone/confirm", { code: "123456" }));
    await waitFor(() => expect(clearGate).toHaveBeenCalledTimes(1));
    expect(auth.refreshUser).toHaveBeenCalled();
    await screen.findByTestId("my-orders-active");
    expect(api.get.mock.calls.length).toBeGreaterThan(reads);
    expect(screen.queryByTestId("my-orders-guest-link")).toBeNull();
  });

  it("no phone: a field; its button says what is missing, and saves a valid number", async () => {
    const auth = signIn();
    serve();
    mount();
    const card = await openRow();
    expect(within(card).getByText(copy.add_phone_description)).toBeInTheDocument();
    const save = within(card).getByTestId("my-orders-guest-phone-save");
    const field = within(card).getByTestId("my-orders-guest-phone");
    for (const typed of ["", "123"]) {
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.click(save);
      expect(within(card).getByText(he.forms.missing.phone)).toBeInTheDocument();
      expect(field).toHaveFocus();
    }
    expect(auth.updateProfile).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: " 050-123-4567 " } });
    expect(within(card).queryByText(he.forms.missing.phone)).toBeNull();
    fireEvent.click(save);
    await waitFor(() => expect(auth.updateProfile).toHaveBeenCalledWith({ phone: "050-123-4567" }));
    // The account now has a phone: the field gives way to the code card.
    expect(await screen.findByTestId("user-phone-verify-card")).toBeInTheDocument();
    expect(screen.queryByTestId("my-orders-guest-phone")).toBeNull();
  });

  it("no phone: a failed save says so and keeps the number typed", async () => {
    const auth = signIn();
    auth.updateProfile.mockRejectedValueOnce(new Error("422"));
    serve();
    mount();
    const card = await openRow();
    fireEvent.change(within(card).getByTestId("my-orders-guest-phone"), { target: { value: "0501234567" } });
    fireEvent.click(within(card).getByTestId("my-orders-guest-phone-save"));
    expect(await within(card).findByText(copy.save_error)).toBeInTheDocument();
    expect(within(card).getByTestId("my-orders-guest-phone")).toHaveValue("0501234567");
  });

  it("while the lists load, and when every list fails: no card", async () => {
    signIn({ phone: "0501234567" });
    api.get.mockReturnValue(new Promise(() => {}));
    const { unmount } = mount();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByTestId("my-orders-guest-link")).toBeNull();
    unmount();
    serve({ orders: 500 });
    mount();
    await screen.findByTestId("my-orders-error");
    expect(screen.queryByTestId("my-orders-guest-link")).toBeNull();
  });
});

it("MEH-4467: a phone proved elsewhere since the page loaded counts: the account is read again once", async () => {
  serve();
  const auth = signIn({ phone: "0501234567" });
  mount();
  await screen.findByTestId("my-orders-guest-link");
  await waitFor(() => expect(auth.refreshUser).toHaveBeenCalledTimes(1));
});
