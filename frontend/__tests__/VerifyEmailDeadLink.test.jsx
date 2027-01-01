// A dead verification link used to offer only «back to the site».
import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { render, screen, fireEvent } from "@testing-library/react";
import VerifyEmailClient from "@/app/[locale]/verify-email/VerifyEmailClient";

const authRef = { current: { user: null, loading: false } };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authRef.current }));
vi.mock("next-intl", () => {
  const t = (key) => key; // one function, as in the real library: the page's effect depends on it
  return { useTranslations: () => t };
});
const query = vi.hoisted(() => ({ current: "token=dead" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(query.current),
}));
const apiPost = vi.fn((url) =>
  url === "/auth/verify-email" ? Promise.reject({ response: { status: 410 } }) : Promise.resolve({}),
);
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: (...a) => apiPost(...a) } }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));

describe("verify-email dead link", () => {
  it("signed out: offers sign in", async () => {
    authRef.current = { user: null, loading: false };
    render(<VerifyEmailClient />);
    expect(await screen.findByTestId("verify-email-login")).toHaveAttribute("href", "/login");
  });

  it("signed in and unverified: sends a new link from here", async () => {
    authRef.current = { user: { email_verified: false }, loading: false };
    render(<VerifyEmailClient />);
    fireEvent.click(await screen.findByTestId("verify-email-resend"));
    expect(await screen.findByRole("status")).toHaveTextContent("auth.verify.sent");
    expect(apiPost).toHaveBeenCalledWith("/auth/resend-verify");
  });

  it.each([
    ["no connection", {}],
    ["too many tries", { response: { status: 429 } }],
    ["the server is down", { response: { status: 503 } }],
  ])("%s: the link may be good, so it is tried again and not called dead", async (_name, failure) => {
    authRef.current = { user: null, loading: false };
    apiPost.mockImplementationOnce(() => Promise.reject(failure));
    render(<VerifyEmailClient />);
    const retry = await screen.findByTestId("verify-email-retry");
    expect(screen.queryByText("auth.verifyEmail.error_title")).toBeNull();

    apiPost.mockImplementationOnce(() => Promise.resolve({ data: {} }));
    fireEvent.click(retry);

    expect(await screen.findByTestId("verify-email-success")).toBeInTheDocument();
  });

  // The loader used to show first and be replaced: the server's own markup says it at once.
  it("a link with no token is called broken in the first paint, with no loader before it", () => {
    query.current = "";
    try {
      const view = renderToStaticMarkup(<VerifyEmailClient />);
      expect(view).toContain("auth.verifyEmail.error_title");
      expect(view).not.toContain("data-route-loader");
    } finally {
      query.current = "token=dead";
    }
  });

  // A change of address (30/12/2026): the server says someone holds it by now.
  it("the address was taken meanwhile: says so, with no «try again»", async () => {
    authRef.current = { user: { email_verified: true }, loading: false };
    apiPost.mockImplementationOnce(() =>
      Promise.reject({ response: { status: 409, data: { detail: { code: "email_taken", message: "המייל כבר בשימוש", params: {} } } } }),
    );
    render(<VerifyEmailClient />);
    expect(await screen.findByText("המייל כבר בשימוש")).toBeInTheDocument();
    expect(screen.queryByTestId("verify-email-retry")).toBeNull();
  });

  it("uses the link once, and only when it is known who is signed in", async () => {
    apiPost.mockClear();
    authRef.current = { user: null, loading: true };
    const { rerender } = render(<VerifyEmailClient />);
    expect(apiPost).not.toHaveBeenCalled();
    authRef.current = { user: null, loading: false };
    rerender(<VerifyEmailClient />);
    expect(await screen.findByTestId("verify-email-login")).toBeInTheDocument();
    authRef.current = { user: null, loading: true };
    rerender(<VerifyEmailClient />);
    authRef.current = { user: null, loading: false };
    rerender(<VerifyEmailClient />);
    expect(apiPost).toHaveBeenCalledTimes(1);
  });
});
