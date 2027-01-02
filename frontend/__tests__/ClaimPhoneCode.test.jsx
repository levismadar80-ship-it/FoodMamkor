/**
 * MEH-4370 — a claim opened from a /v/ preview code needs the WhatsApp code
 * sent to the phone on the draft (Sapir 06/12/2026, «כמו גוגל ו-Yelp»).
 * States: no code required (a /c/ link) · required, not sent · sent and typed
 * · required but the draft has no phone · the send fails.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ClaimClient from "@/app/[locale]/claim/ClaimClient";

const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  getPathname: ({ href }) => href,
  useRouter: () => ({ replace: vi.fn(), push }),
}));

const OWNER = { id: "u-1", email: "owner@example.com", role: "user", producer_id: null, is_producer: false };
const session = vi.hoisted(() => ({ user: null, loading: false }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ ...session, logout: vi.fn(), refreshUser: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
const supportEnv = vi.hoisted(() => ({ NEXT_PUBLIC_SUPPORT_PHONE: "972501112233" }));
vi.mock("@/lib/env", () => ({ env: supportEnv }));

const C = he.claim;
const P = he.phone_verify;
const TOKEN = "K7m2Qx9aPbR4";
const PREVIEW = { name: "מאפיית הגבעה", city: null, short_description: null, image: null, category_names: ["מאפים"] };

const page = () => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <ClaimClient />
  </NextIntlClientProvider>
);
const wrap = () => render(page());

const claimCall = () => api.post.mock.calls.find(([url]) => url === "/producer-claim");

function serve(preview, { sendFails = null, sendDetail = {} } = {}) {
  api.post.mockImplementation((url) => {
    if (url === "/producer-claim/preview") return Promise.resolve({ data: preview });
    if (url === "/producer-claim/phone-code") {
      return sendFails
        ? Promise.reject(Object.assign(new Error("x"), { response: { status: sendFails, data: sendDetail } }))
        : Promise.resolve({ data: { sent: "true" } });
    }
    return Promise.resolve({ data: { producer_id: "p-1", status: "draft" } });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(session, { user: OWNER, loading: false });
  window.sessionStorage.clear();
  window.sessionStorage.setItem("mehamakor.claimToken", TOKEN);
});

describe("the WhatsApp-code step", () => {
  it("a /c/ link shows no code step and posts no phone_code", async () => {
    serve({ ...PREVIEW, phone_code_required: false, phone_hint: null });
    wrap();
    await screen.findByTestId("claim-form");
    expect(screen.queryByTestId("claim-phone")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(claimCall()[1]).not.toHaveProperty("phone_code");
  });

  it("MEH-4467: signing in on this page asks again, and an account that proved the number sees no code step", async () => {
    session.user = null;
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" });
    const { rerender } = wrap();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    serve({ ...PREVIEW, phone_code_required: false, phone_hint: null });
    session.user = OWNER;
    rerender(page());
    await screen.findByTestId("claim-form");
    expect(screen.queryByTestId("claim-phone")).not.toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("MEH-4467: the page is read only once the sign-in state is known, so an expired session never answers it", async () => {
    Object.assign(session, { user: null, loading: true });
    serve({ ...PREVIEW, phone_code_required: false, phone_hint: null });
    const { rerender } = wrap();
    expect(screen.getByTestId("claim-loading")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    Object.assign(session, { user: OWNER, loading: false });
    rerender(page());
    await screen.findByTestId("claim-form");
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("MEH-4467: another account proved the number meanwhile: the code step appears, and the ticks stay", async () => {
    serve({ ...PREVIEW, phone_code_required: false, phone_hint: null });
    wrap();
    fireEvent.click(await screen.findByTestId("claim-consent"));
    api.post.mockImplementation((url) =>
      url === "/producer-claim/preview"
        ? Promise.resolve({ data: { ...PREVIEW, phone_code_required: true, phone_hint: "567" } })
        : Promise.reject(
            Object.assign(new Error("x"), { response: { status: 422, data: { detail: { code: "claim_phone_code_needed", message: he.error.api.claim_phone_code_needed } } } }),
          ),
    );
    fireEvent.click(screen.getByTestId("claim-submit"));
    expect(await screen.findByTestId("claim-phone")).toHaveTextContent("567");
    expect(screen.getByTestId("claim-error")).toHaveTextContent(he.error.api.claim_phone_code_needed);
    expect(screen.getByTestId("claim-consent")).toBeChecked();
  });

  it("names the last three digits, and refuses to claim before a code is typed", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" });
    wrap();
    const step = await screen.findByTestId("claim-phone");
    expect(step).toHaveTextContent("567");
    // Not her number: the way out is named right under the button.
    expect(screen.getByTestId("claim-phone-not-mine")).toHaveTextContent(C.phone.not_mine);
    expect(screen.queryByTestId("claim-phone-code")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    expect(screen.getByTestId("claim-error")).toHaveTextContent(he.error.api.claim_phone_code_needed);
    expect(claimCall()).toBeUndefined();
  });

  it("sends the code with the token, then claims with the six typed digits", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" });
    wrap();
    fireEvent.click(await screen.findByTestId("claim-phone-send"));
    expect(api.post).toHaveBeenCalledWith("/producer-claim/phone-code", { token: TOKEN });
    expect(await screen.findByTestId("claim-phone-sent")).toHaveTextContent(P.code_sent);
    // A pasted «123 456» keeps all six digits.
    fireEvent.change(screen.getByTestId("claim-phone-code"), { target: { value: "123 456" } });
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(claimCall()[1]).toEqual({
      token: TOKEN,
      declaration_accepted: true,
      terms_accepted: true,
      social_consent: false,
      phone_code: "123456",
    });
  });

  it("a draft with no phone says so and cannot be claimed from here", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: null });
    wrap();
    expect(await screen.findByTestId("claim-phone-none")).toHaveTextContent(he.error.api.claim_no_phone);
    expect(screen.queryByTestId("claim-phone-send")).not.toBeInTheDocument();
    expect(screen.getByTestId("claim-submit")).toBeDisabled();
  });

  it("«כתבו לנו» opens WhatsApp to the support number, or the contact page without one", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" });
    const { unmount } = wrap();
    const link = await screen.findByTestId("claim-phone-contact");
    expect(link.getAttribute("href")).toContain("972501112233");
    expect(link).toHaveAttribute("target", "_blank");
    unmount();
    supportEnv.NEXT_PUBLIC_SUPPORT_PHONE = undefined;
    wrap();
    expect((await screen.findByTestId("claim-phone-contact")).getAttribute("href")).toBe("/contact?topic=business");
    supportEnv.NEXT_PUBLIC_SUPPORT_PHONE = "972501112233";
  });

  it("a failed WhatsApp send says the send failed", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" }, { sendFails: 503 });
    wrap();
    fireEvent.click(await screen.findByTestId("claim-phone-send"));
    expect(await screen.findByTestId("claim-phone-error")).toHaveTextContent(P.error_send_failed);
    expect(screen.queryByTestId("claim-phone-code")).not.toBeInTheDocument();
  });

  it("an unverified email gets the resend notice, not an error line", async () => {
    serve(
      { ...PREVIEW, phone_code_required: true, phone_hint: "567" },
      { sendFails: 403, sendDetail: { detail: { code: "email_unverified", message: "x" } } },
    );
    wrap();
    fireEvent.click(await screen.findByTestId("claim-phone-send"));
    expect(await screen.findByText(C.verify_gate)).toBeInTheDocument();
    expect(screen.queryByTestId("claim-phone-error")).not.toBeInTheDocument();
  });

  it("the daily cap shows the server's own words", async () => {
    serve(
      { ...PREVIEW, phone_code_required: true, phone_hint: "567" },
      {
        sendFails: 409,
        sendDetail: { detail: { code: "claim_phone_code_daily_cap", message: "x", params: {} } },
      },
    );
    wrap();
    fireEvent.click(await screen.findByTestId("claim-phone-send"));
    expect(await screen.findByTestId("claim-phone-error")).toHaveTextContent(he.error.api.claim_phone_code_daily_cap);
  });

  it("a wrong code marks the field, and typing again clears it", async () => {
    serve({ ...PREVIEW, phone_code_required: true, phone_hint: "567" });
    const ok = api.post.getMockImplementation();
    api.post.mockImplementation((url) =>
      url === "/producer-claim"
        ? Promise.reject(Object.assign(new Error("x"), { response: { status: 400, data: { detail: { code: "claim_phone_code_wrong", message: "קוד שגוי" } } } }))
        : ok(url),
    );
    wrap();
    fireEvent.click(await screen.findByTestId("claim-phone-send"));
    const field = await screen.findByTestId("claim-phone-code");
    fireEvent.change(field, { target: { value: "123456" } });
    expect(field).not.toHaveAttribute("aria-invalid", "true");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.submit(screen.getByTestId("claim-form"));
    expect(await screen.findByTestId("claim-error")).toHaveTextContent("קוד שגוי");
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: "12345" } });
    expect(field).not.toHaveAttribute("aria-invalid", "true");
  });
});
