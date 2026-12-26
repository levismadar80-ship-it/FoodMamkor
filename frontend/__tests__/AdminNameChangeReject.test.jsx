import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

/** Rejecting a name change asks first, and sends the reason the business reads (MEH-4467). */

const apiMock = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import Page from "@/app/[locale]/admin/name-change-requests/page";

const C = he.admin.name_change_requests;
const ROW = { id: "r1", producer_id: "p1", current_name: "משק א", requested_name: "משק ב", status: "pending", created_at: "2026-12-01T10:00:00Z" };

describe("name change rejection", () => {
  beforeEach(() => {
    apiMock.get.mockResolvedValue({ data: [ROW] });
    apiMock.patch.mockReset().mockResolvedValue({ data: {} });
  });

  it("opens a window first and sends the reason with the decision", async () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <Page />
      </NextIntlClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(C.reject) }));
    expect(apiMock.patch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(C.reject_reason_label), { target: { value: " שם קיים " } });
    fireEvent.click(screen.getByTestId("name-change-reject-confirm"));
    await waitFor(() =>
      expect(apiMock.patch).toHaveBeenCalledWith("/admin/name-change-requests/r1", { status: "rejected", reason_for_business: "שם קיים" }),
    );
  });
});
