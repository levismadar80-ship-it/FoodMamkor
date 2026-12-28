// @ts-check
/**
 * Module:   AdminNameChangeReason.test
 * Purpose:  MEH-4467: the reason typed for the business goes out with a
 *           rejection only, and an empty one is not sent.
 * Related:  app/[locale]/admin/name-change-requests/page.js.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import Page from "@/app/[locale]/admin/name-change-requests/page";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));

const ROW = {
  id: "00000000-0000-4000-8000-000000000001", current_name: "ישן", requested_name: "חדש",
  status: "pending", created_at: "2026-12-01T10:00:00Z",
};
const URL = `/admin/name-change-requests/${ROW.id}`;

const open = async () => {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Page />
    </NextIntlClientProvider>
  );
  fireEvent.click(await screen.findByTestId("name-change-reject"));
  expect(apiMock.patch).not.toHaveBeenCalled(); // the window asks first
  return screen.findByLabelText(/בית העסק יקרא אותה במייל/);
};

describe("admin name change: the reason for the business", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.get.mockResolvedValue({ data: [ROW] });
    apiMock.patch.mockResolvedValue({ data: {} });
  });

  it("goes with a rejection", async () => {
    fireEvent.change(await open(), { target: { value: "  השם תפוס  " } });
    fireEvent.click(screen.getByTestId("name-change-reject-confirm"));
    await waitFor(() =>
      expect(apiMock.patch).toHaveBeenCalledWith(URL, { status: "rejected", reason_for_business: "השם תפוס" })
    );
  });

  it("is left out of a rejection when empty", async () => {
    await open();
    fireEvent.click(screen.getByTestId("name-change-reject-confirm"));
    await waitFor(() => expect(apiMock.patch).toHaveBeenCalledWith(URL, { status: "rejected" }));
  });

  it("is not sent with an approval", async () => {
    fireEvent.change(await open(), { target: { value: "טעות" } });
    fireEvent.click(screen.getByTestId("name-change-approve"));
    await waitFor(() => expect(apiMock.patch).toHaveBeenCalledWith(URL, { status: "approved" }));
  });
});
