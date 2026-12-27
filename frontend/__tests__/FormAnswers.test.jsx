// MEH-4467: what a form says after a send is read out, not only drawn.
// Each case here was silent, or said something else, on 25/12/2026 and was
// found by e2e/flows/97-every-form.spec.ts, which runs at night only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "u1" } }), useOptionalAuth: () => ({ user: { id: "u1" } }) }));

import ReportButton from "@/components/ReportButton";
import OrderActions from "@/components/dashboard/orders/OrderActions";
import { BusinessNameCard } from "@/app/[locale]/producer/dashboard/edit/cards/BusinessNameCard";

/** @param {any} ui */
const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
);
/** @param {HTMLElement} el */
const press = (el) => fireEvent.click(el);

beforeEach(() => vi.clearAllMocks());

describe("reporting a business", () => {
  const open = async () => {
    render(wrap(<ReportButton producerId="p1" />));
    press(screen.getByText(he.report.trigger));
    press(await screen.findByLabelText(he.reviews.report.reason_other));
  };
  const words = () => screen.getByLabelText(new RegExp(he.report.details_label));

  it("a blank reason says what to write, and sends nothing", async () => {
    await open();
    fireEvent.change(words(), { target: { value: "  " } });
    press(screen.getByText(he.report.submit));
    expect(await screen.findByText(he.forms.missing.details)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a failed send is read out", async () => {
    api.post.mockRejectedValue(new Error("down"));
    await open();
    fireEvent.change(words(), { target: { value: "סיבה" } });
    press(screen.getByText(he.report.submit));
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
  });
});

describe("asking for another business name", () => {
  it("a failed server is told in Hebrew, not as «Request failed with status code 500»", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockRejectedValue(Object.assign(new Error("Request failed with status code 500"), { response: { status: 500, data: "Internal Server Error" } }));
    render(wrap(<BusinessNameCard profile={{ name: "המאפייה" }} />));
    fireEvent.change(await screen.findByTestId("name-change-input"), { target: { value: "שם אחר" } });
    press(screen.getByRole("button", { name: he.dashboard.producer.name_change.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(he.dashboard.producer.name_change.submit_error);
  });
});

describe("an order that moves to another list", () => {
  const at = "2026-12-28T10:00:00Z";
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-27T08:00:00Z") }));
  afterEach(() => vi.useRealTimers());
  const order = { id: "o1", producer_id: "p1", status: "pending", fulfilment: "pickup", slot_start: at, slot_end: at, items: [], customer_name: "נועה" };
  const approve = async (/** @type {boolean} */ inWaiting) => {
    api.post.mockResolvedValue({ data: { ...order, status: "confirmed" } });
    const onChanged = vi.fn();
    render(wrap(<OrderActions order={order} onChanged={onChanged} inWaiting={inWaiting} />));
    press(screen.getByTestId("order-action-confirm"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  };

  it("says whose order it is and where it is now", async () => {
    await approve(false);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("נועה: מאושרת"));
  });

  it("is quiet where the waiting list already says it", async () => {
    await approve(true);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
