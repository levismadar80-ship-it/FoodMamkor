/**
 * MEH-4467 — a new WhatsApp code empties the code box and takes the old error
 * away, on every form with a code. A refused or expired code stayed in the box
 * in red under «בקשו קוד חדש» after the new one was on its way, and a box that
 * already holds six digits drops the ones typed after them.
 * The owner-invite forms already did it (OwnerInviteClient, …ExistingAccount).
 */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import api from "@/lib/api";
import ClaimClient from "@/app/[locale]/claim/ClaimClient";
import PhoneVerifyCard from "@/components/PhoneVerifyCard";
import OrderSheetPhone from "@/components/public/OrderSheetPhone";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  getPathname: ({ href }) => href,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/lib/auth-context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    user: { id: "u-1", email: "owner@example.com", role: "user", producer_id: null, is_producer: false },
    loading: false,
    logout: vi.fn(),
    refreshUser: vi.fn(),
  }),
}));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("@/lib/order-sheet", async (original) => ({ ...(await original()), askPhoneCode: vi.fn().mockResolvedValue(undefined) }));

const refused = (code) => Object.assign(new Error("x"), { response: { status: 400, data: { detail: { code, message: he.error.api[code] ?? "x" } } } });
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);

/** Second by second: each render arms the next tick of the countdown. */
async function waitAMinute() {
  for (let i = 0; i < 61; i += 1) await act(() => vi.advanceTimersByTimeAsync(1000));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("a new code empties the box", () => {
  it("claim: an expired code and its error go once a new code was sent", async () => {
    window.sessionStorage.setItem("mehamakor.claimToken", "K7m2Qx9aPbR4");
    api.post.mockImplementation((url) => {
      if (url === "/producer-claim/preview") {
        return Promise.resolve({ data: { name: "מאפיית הגבעה", city: null, short_description: null, image: null, category_names: ["מאפים"], phone_code_required: true, phone_hint: "567" } });
      }
      return url === "/producer-claim" ? Promise.reject(refused("claim_phone_code_wrong")) : Promise.resolve({ data: {} });
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<ClaimClient />);
      fireEvent.click(await screen.findByTestId("claim-phone-send"));
      fireEvent.change(await screen.findByTestId("claim-phone-code"), { target: { value: "123456" } });
      fireEvent.click(screen.getByTestId("claim-consent"));
      fireEvent.click(screen.getByTestId("claim-submit"));
      expect(await screen.findByText(he.error.api.claim_phone_code_wrong)).toBeInTheDocument();
      // While she waits: a line to read, not a dimmed button on two rows.
      expect(screen.getByTestId("claim-phone-send").tagName).toBe("P");
      await waitAMinute();
      fireEvent.click(screen.getByTestId("claim-phone-send"));
      await waitFor(() => expect(screen.getByTestId("claim-phone-code")).toHaveValue(""));
      expect(screen.queryByText(he.error.api.claim_phone_code_wrong)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the dashboard's phone card", async () => {
    api.post.mockImplementation((url) => (url.endsWith("/confirm") ? Promise.reject(refused("x")) : Promise.resolve({ data: {} })));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      show(<PhoneVerifyCard phone="0521234567" />);
      fireEvent.click(screen.getByRole("button", { name: he.phone_verify.send_cta }));
      const box = await screen.findByLabelText(he.phone_verify.code_label);
      fireEvent.change(box, { target: { value: "123456" } });
      expect(await screen.findByText(he.phone_verify.error_invalid)).toBeInTheDocument();
      await waitAMinute();
      fireEvent.click(await screen.findByRole("button", { name: he.phone_verify.resend_cta }));
      await waitFor(() => expect(screen.getByLabelText(he.phone_verify.code_label)).toHaveValue(""));
    } finally {
      vi.useRealTimers();
    }
  });

  it("the order sheet", async () => {
    function Sheet() {
      const [state, setState] = useState({ phone: "0521234567", code: "" });
      return <OrderSheetPhone producerId="7e57a6f0-0000-4000-8000-000000000007" {...state} onChange={(change) => setState((s) => ({ ...s, ...change }))} />;
    }
    show(<Sheet />);
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    await waitFor(() => expect(screen.getByTestId("order-sheet-code")).toHaveValue(""));
  });
});
