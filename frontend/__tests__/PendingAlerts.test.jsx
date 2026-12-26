import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";

// MEH-4467: a guest's «לעדכן אותי» is finished after the sign-in, once.
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), delete: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

import PendingAlerts from "@/components/public/PendingAlerts";
import { consumePendingAction, RESTOCK_INTENT, SLOT_ALERT_INTENT, setPendingAction } from "@/lib/pending-action";
import { showToast } from "@/lib/toast";

const BUSINESS = "11111111-1111-4111-8111-111111111111";
const PRODUCT = "22222222-2222-4222-8222-222222222222";
const SLOT = { start: "2026-12-27T08:00:00Z", fulfilment: "pickup" };

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  api.put.mockResolvedValue({});
});

describe("PendingAlerts", () => {
  it("finishes a sold-out ask once, and says so", async () => {
    setPendingAction(RESTOCK_INTENT, BUSINESS, { productId: PRODUCT });
    render(<PendingAlerts producerId={BUSINESS} userId="u1" />).unmount();
    render(<PendingAlerts producerId={BUSINESS} userId="u1" />);
    await waitFor(() => expect(showToast.success).toHaveBeenCalledWith("waiting"));
    expect(api.put.mock.calls).toEqual([[`/products/${PRODUCT}/restock-request`]]);
  });

  it("finishes a full-time ask with the same slot", async () => {
    setPendingAction(SLOT_ALERT_INTENT, BUSINESS, SLOT);
    render(<PendingAlerts producerId={BUSINESS} userId="u1" />);
    await waitFor(() => expect(showToast.success).toHaveBeenCalledWith("slot_alert_waiting"));
    expect(api.put.mock.calls).toEqual([[`/producers/${BUSINESS}/slot-alert`, SLOT]]);
  });

  it("still signed out, or another business's page: nothing is sent and the ask stays", () => {
    setPendingAction(RESTOCK_INTENT, BUSINESS, { productId: PRODUCT });
    render(<PendingAlerts producerId={BUSINESS} userId={null} />);
    render(<PendingAlerts producerId="other" userId="u1" />);
    expect(api.put).not.toHaveBeenCalled();
    expect(consumePendingAction(RESTOCK_INTENT, BUSINESS)?.data).toEqual({ productId: PRODUCT });
  });

  it("a refusal a retry cannot change is said in the server's words", async () => {
    api.put.mockRejectedValue({ response: { status: 409, data: { detail: "המוצר במלאי, ואפשר להזמין אותו עכשיו" } } });
    setPendingAction(RESTOCK_INTENT, BUSINESS, { productId: PRODUCT });
    render(<PendingAlerts producerId={BUSINESS} userId="u1" />);
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith("המוצר במלאי, ואפשר להזמין אותו עכשיו"));
  });

  it("an unverified address is told what to do", async () => {
    api.put.mockRejectedValue({ response: { status: 403, data: { detail: { code: "email_unverified" } } } });
    setPendingAction(RESTOCK_INTENT, BUSINESS, { productId: PRODUCT });
    render(<PendingAlerts producerId={BUSINESS} userId="u1" />);
    await waitFor(() => expect(showToast.info).toHaveBeenCalledWith("needs_verified", expect.objectContaining({ action: expect.objectContaining({ label: "auth.verify.resend" }) })));
    expect(showToast.error).not.toHaveBeenCalled();
  });
});
