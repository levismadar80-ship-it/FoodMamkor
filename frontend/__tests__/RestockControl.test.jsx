import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// MEH-4000 follow-up (Sapir 29/11): «לעדכן אותי» on a product the owner
// marked out. Cells: signed out → login and back · signed in, not waiting →
// PUT, then «נשלח לכם מייל כשהמוצר יחזור למלאי» · waiting → «ביטול» sends DELETE · the row
// shows it only for in_stock false, not for daily stock sold out (left 0).

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
const auth = { current: null };
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.current }));
vi.mock("@/lib/use-resend-verification", () => ({ useResendVerification: () => ({ resendSent: false, resendSending: false, resendError: "", handleResend: () => {} }) }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

import RestockControl from "@/components/public/RestockControl";
import RowOrderControl from "@/components/public/RowOrderControl";
import { consumePendingAction, RESTOCK_INTENT } from "@/lib/pending-action";
import { resetRestockRequests } from "@/lib/restock-requests";

const PRODUCER = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  resetRestockRequests();
  auth.current = { user: { id: "u1" } };
  api.get.mockResolvedValue({ data: { product_ids: [] } });
  api.put.mockResolvedValue({});
  api.delete.mockResolvedValue({});
});

function control() {
  return render(<RestockControl producerId={PRODUCER} productId={PRODUCT} productName="עוגה" />);
}

describe("RestockControl", () => {
  it("signed out: the tap goes to login and nothing is written", () => {
    auth.current = { user: null };
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, pathname: "/producer/x", search: "" });
    control();
    fireEvent.click(screen.getByTestId("restock-ask"));
    vi.unstubAllGlobals();
    expect(assign).toHaveBeenCalledWith("/login?redirect=%2Fproducer%2Fx");
    // MEH-4467: the ask is kept for after the sign-in (PendingAlerts).
    expect(consumePendingAction(RESTOCK_INTENT, PRODUCER)?.data).toMatchObject({ productId: PRODUCT });
    expect(api.put).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("signed in: the tap asks once, then shows the waiting line", async () => {
    control();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(`/producers/${PRODUCER}/restock-requests/mine`));
    await act(async () => fireEvent.click(screen.getByTestId("restock-ask")));
    expect(api.put).toHaveBeenCalledWith(`/products/${PRODUCT}/restock-request`);
    expect(screen.getByTestId("restock-waiting").textContent).toBe("waiting");
    expect(screen.queryByTestId("restock-ask")).toBeNull();
  });

  it("already waiting: «ביטול» sends DELETE and the button comes back", async () => {
    api.get.mockResolvedValue({ data: { product_ids: [PRODUCT] } });
    control();
    await screen.findByTestId("restock-waiting");
    await act(async () => fireEvent.click(screen.getByTestId("restock-cancel")));
    expect(api.delete).toHaveBeenCalledWith(`/products/${PRODUCT}/restock-request`);
    expect(screen.getByTestId("restock-ask")).toBeTruthy();
  });

  it("in the product sheet: the wide «לעדכן אותי כשיחזור» button", async () => {
    render(<RestockControl producerId={PRODUCER} productId={PRODUCT} productName="עוגה" wide />);
    const button = await screen.findByTestId("restock-ask");
    expect(button.textContent).toContain("ask_wide");
  });

  // MEH-4467: the notice box lay over the product's name in a row (seen in the
  // pictures, 24/12), so a row answers in a toast with the same resend.
  it.each([["the product sheet: the notice", true], ["a row: a toast, no box", false]])("an unverified address says what to do, in %s", async (_case, wide) => {
    api.put.mockRejectedValue({ response: { status: 403, data: { detail: { code: "email_unverified" } } } });
    const { showToast } = await import("@/lib/toast");
    render(<RestockControl producerId={PRODUCER} productId={PRODUCT} productName="עוגה" wide={wide} />);
    fireEvent.click(await screen.findByTestId("restock-ask"));
    await (wide ? screen.findByTestId("unverified-email-notice") : waitFor(() => expect(showToast.info).toHaveBeenCalled()));
    expect(showToast.error).not.toHaveBeenCalled();
    expect(Boolean(screen.queryByTestId("unverified-email-notice"))).toBe(wide);
    expect(showToast.info).toHaveBeenCalledTimes(wide ? 0 : 1);
    if (wide) return;
    api.post.mockResolvedValue({});
    await act(async () => showToast.info.mock.calls[0][1].action.onClick());
    expect(api.post).toHaveBeenCalledWith("/auth/resend-verify");
  });

  it("a refused ask (unverified email, 403) keeps the button and says so", async () => {
    const { showToast } = await import("@/lib/toast");
    api.put.mockRejectedValue({ response: { status: 403 } });
    control();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await act(async () => fireEvent.click(screen.getByTestId("restock-ask")));
    expect(showToast.error).toHaveBeenCalledWith("error");
    expect(screen.getByTestId("restock-ask")).toBeTruthy();
  });

  it("two rows of one business read the list once", async () => {
    render(
      <>
        <RestockControl producerId={PRODUCER} productId={PRODUCT} productName="א" />
        <RestockControl producerId={PRODUCER} productId="33333333-3333-4333-8333-333333333333" productName="ב" />
      </>,
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
  });
});

describe("RowOrderControl", () => {
  const row = (orderable, picks = {}) =>
    render(
      <RowOrderControl orderable={orderable} picks={picks} onChange={() => {}} onChoose={() => {}} producerId={PRODUCER} />,
    );

  it("marked out by the owner: «לעדכן אותי» instead of «הוספה»", () => {
    row({ id: PRODUCT, name: "עוגה", in_stock: false });
    expect(screen.getByTestId("restock-ask")).toBeTruthy();
  });

  it("sold out only for today (daily stock): no «לעדכן אותי»", () => {
    row({ id: PRODUCT, name: "עוגה", in_stock: true, left: 0 });
    expect(screen.queryByTestId("restock-control")).toBeNull();
    expect(screen.getByTestId("order-sold-out")).toBeTruthy();
  });

  it("in stock: the stepper, no «לעדכן אותי»", () => {
    row({ id: PRODUCT, name: "עוגה", in_stock: true });
    expect(screen.queryByTestId("restock-control")).toBeNull();
  });

  it("every variant out: «לעדכן אותי» instead of «בחירה»", () => {
    row({
      id: PRODUCT,
      name: "עוגה",
      in_stock: false,
      variants: [
        { id: "a", name: "קטנה", in_stock: false },
        { id: "b", name: "גדולה", in_stock: false },
      ],
    });
    expect(screen.getByTestId("restock-ask")).toBeTruthy();
    expect(screen.queryByTestId("order-choose")).toBeNull();
  });
});
