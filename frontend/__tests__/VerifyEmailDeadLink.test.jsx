// A dead verification link used to offer only «back to the site».
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import VerifyEmailClient from "@/app/[locale]/verify-email/VerifyEmailClient";

const authRef = { current: { user: null, loading: false } };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authRef.current }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("token=dead"),
}));
const apiPost = vi.fn((url) =>
  url === "/auth/verify-email" ? Promise.reject({ response: { status: 410 } }) : Promise.resolve({}),
);
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: (...a) => apiPost(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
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
});
