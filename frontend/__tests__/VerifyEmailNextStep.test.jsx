/**
 * MEH-2492 — after the email link, the page says what to do next.
 *
 * Registration never logs the owner in (MEH-328), and the link is often opened
 * in another browser, so a logged-out visitor is the common case. Before this
 * card the success state auto-sent everyone to "/" — the owner landed on the
 * home page logged out with no hint to log in (Sapir's prod run, 28.10).
 *
 * Discriminates: with the old component, the logged-out case renders no
 * `verify-email-login` link and calls the redirect after 2 s — both asserted
 * below. The logged-in producer case went to "/", not the dashboard.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import VerifyEmailClient from "@/app/[locale]/verify-email/VerifyEmailClient";

const authRef = { current: { user: null, loading: false } };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => authRef.current,
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("token=tok-123"),
}));

const apiGet = vi.fn();
const apiPost = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => apiGet(...a), post: (...a) => apiPost(...a) },
}));

vi.mock("@phosphor-icons/react", () => ({
  ArrowRight: () => null,
  ArrowsClockwise: () => null,
  CalendarPlus: () => null,
  Check: () => null,
  Copy: () => null,
  DownloadSimple: () => null,
  PencilSimple: () => null,
  Plus: () => null,
  Printer: () => null,
  ShareNetwork: () => null,
  Trash: () => null,
  EnvelopeSimple: () => null,
  CheckCircle: () => null,
  LinkBreak: () => null,
}));

// MEH-2567: the page renders through StatusPage, whose links are the
// locale-aware i18n Link (next/link dropped /en under localePrefix as-needed).
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

// Longer than the component's REDIRECT_DELAY_MS (1500).
const PAST_REDIRECT_MS = 2200;
const assign = vi.fn();
let realLocation;

beforeEach(() => {
  apiGet.mockReset().mockResolvedValue({});
  apiPost.mockReset().mockResolvedValue({ data: { ok: true } });
  assign.mockReset();
  realLocation = window.location;
  Object.defineProperty(window, "location", { configurable: true, value: { assign } });
});

afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

describe("verify-email next step (MEH-2492)", () => {
  it("logged out: shows the login CTA and does NOT redirect", async () => {
    authRef.current = { user: null, loading: false };
    render(<VerifyEmailClient />);

    const cta = await screen.findByTestId("verify-email-login");
    expect(cta).toHaveAttribute("href", "/login");
    expect(cta).toHaveTextContent("auth.verifyEmail.success_login_cta");
    expect(screen.getByText("auth.verifyEmail.success_login_subtitle")).toBeInTheDocument();
    // MEH-4467: the token goes in the body, never in a logged address.
    expect(apiPost).toHaveBeenCalledWith("/auth/verify-email", { token: "tok-123" });

    await new Promise((r) => setTimeout(r, PAST_REDIRECT_MS));
    expect(assign).not.toHaveBeenCalled();
  });

  it("logged-in producer: lands in the dashboard", async () => {
    authRef.current = { user: { id: "u1", producer_id: "p1" }, loading: false };
    render(<VerifyEmailClient />);

    const cta = await screen.findByTestId("verify-email-continue");
    expect(cta).toHaveAttribute("href", "/producer/dashboard");
    expect(screen.queryByTestId("verify-email-login")).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/producer/dashboard"), {
      timeout: PAST_REDIRECT_MS,
    });
  });

  it("logged-in consumer: goes home", async () => {
    authRef.current = { user: { id: "u2", producer_id: null }, loading: false };
    render(<VerifyEmailClient />);

    await screen.findByTestId("verify-email-continue");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"), { timeout: PAST_REDIRECT_MS });
  });

  // Refs MEH-4467: the link is used only once it is known who is signed in.
  it("auth still resolving: the link waits, neither CTA, no redirect", async () => {
    authRef.current = { user: null, loading: true };
    const { rerender } = render(<VerifyEmailClient />);

    await new Promise((r) => setTimeout(r, PAST_REDIRECT_MS));
    expect(apiPost).not.toHaveBeenCalled();
    expect(screen.queryByTestId("verify-email-login")).toBeNull();
    expect(screen.queryByTestId("verify-email-continue")).toBeNull();
    expect(assign).not.toHaveBeenCalled();

    authRef.current = { user: null, loading: false };
    rerender(<VerifyEmailClient />);
    // MEH-2567: rendered through the shared status layout.
    const page = await screen.findByTestId("verify-email-success");
    expect(page.querySelector('[data-testid="status-page"]')).not.toBeNull();
  });

  // MEH-3087 — the link signs its holder in. With the old page each case
  // below ends on «כניסה להמשך» with nothing stored and no navigation.
  describe("link that returns a session (MEH-3087)", () => {
    const withSession = (me) => {
      apiPost.mockImplementation((url) =>
        Promise.resolve(
          url === "/auth/verify-email"
            ? { data: { detail: "ok", access_token: "acc-1", token_type: "bearer" } }
            : {}
        )
      );
      apiGet.mockImplementation(() => me);
    };

    beforeEach(() => {
      localStorage.clear();
      authRef.current = { user: null, loading: false };
    });

    it("business owner, logged out: token stored, lands in the dashboard, no login CTA", async () => {
      withSession(Promise.resolve({ data: { id: "u1", producer_id: "p1" } }));
      render(<VerifyEmailClient />);

      await waitFor(() => expect(assign).toHaveBeenCalledWith("/producer/dashboard"));
      expect(localStorage.getItem("token")).toBe("acc-1");
      expect(screen.getByTestId("verify-email-continue")).toHaveAttribute("href", "/producer/dashboard");
      expect(screen.queryByTestId("verify-email-login")).toBeNull();
    });

    it("consumer, logged out: lands on the home page", async () => {
      withSession(Promise.resolve({ data: { id: "u2", producer_id: null } }));
      render(<VerifyEmailClient />);

      await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
      expect(localStorage.getItem("token")).toBe("acc-1");
    });

    it("profile read fails: token dropped, cookies cleared, login CTA shows", async () => {
      withSession(Promise.reject(new Error("401")));
      render(<VerifyEmailClient />);

      await screen.findByTestId("verify-email-login");
      expect(localStorage.getItem("token")).toBeNull();
      expect(apiPost).toHaveBeenCalledWith("/auth/logout");
      expect(assign).not.toHaveBeenCalled();
    });
  });
});
