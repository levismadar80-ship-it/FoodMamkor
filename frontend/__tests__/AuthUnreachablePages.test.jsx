/**
 * MEH-4467 (after MEH-3172) — a signed-in person whose /auth/me failed on the
 * way (network, a redeploy) is not a guest. The admin and dashboard layouts and
 * /favorites already said so; these six pages still sent her to /login or
 * showed her the signed-out version. Each one must render the retry in place,
 * and still treat a real guest as a guest.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { stashClaimToken, stashOwnerInviteToken, stashStaffInviteToken } from "@/lib/claim-token";
import SettingsPage from "@/app/[locale]/settings/page";
import MyOrdersClient from "@/app/[locale]/my-orders/MyOrdersClient";
import ClaimClient from "@/app/[locale]/claim/ClaimClient";
import StaffInviteClient from "@/app/[locale]/staff-invite/StaffInviteClient";
import OwnerInviteClient from "@/app/[locale]/owner-invite/OwnerInviteClient";
import RegisterProducerClient from "@/app/[locale]/register/producer/RegisterProducerClient";
import OAuthAuthorizeClient from "@/app/[locale]/oauth/authorize/OAuthAuthorizeClient";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/",
  // `way=form`: past the list of ways to sign up (openerStart.js); the other pages do not read it.
  useSearchParams: () => new URLSearchParams("client_id=c&response_type=code&way=form"),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href: _href, children, prefetch: _prefetch, ...rest }) => <span {...rest}>{children}</span>,
  useRouter: () => router,
  usePathname: () => "/",
  getPathname: ({ href }) => href,
}));
const auth = vi.hoisted(() => ({
  user: null,
  loading: false,
  authUnreachable: true,
  retrySession: vi.fn(),
  logout: vi.fn(),
  refreshUser: vi.fn(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));

const TOKEN = "s".repeat(43);

// What each page reads before it knows who is looking, and what a guest gets.
const PAGES = [
  ["/settings", SettingsPage, () => {}, () => expect(router.push).toHaveBeenCalledTimes(1)],
  ["/my-orders", MyOrdersClient, () => {}, () => expect(router.push).toHaveBeenCalledTimes(1)],
  [
    "/claim",
    ClaimClient,
    () => {
      stashClaimToken(TOKEN);
      api.post.mockResolvedValue({
        data: { name: "מאפיית הגליל", city: "חיפה", short_description: "לחם מחמצת", image: null, category_names: ["מאפים"] },
      });
    },
    () => screen.findByTestId("claim-logged-out"),
  ],
  [
    "/staff-invite",
    StaffInviteClient,
    () => {
      stashStaffInviteToken(TOKEN);
      api.get.mockResolvedValue({ data: { business_name: "מאפיית הגליל", invited_email: "da***@example.com" } });
    },
    () => screen.findByTestId("staff-invite-guest"),
  ],
  [
    "/owner-invite",
    OwnerInviteClient,
    () => {
      stashOwnerInviteToken(TOKEN);
      api.post.mockResolvedValue({
        data: { producer_name: "מאפיית הגליל", email: null, will_publish: false, requires_farmer_declaration: false, preview: null },
      });
    },
    () => screen.findByTestId("owner-invite-form"),
  ],
  [
    "/oauth/authorize",
    OAuthAuthorizeClient,
    () => {
      api.post.mockResolvedValue({
        data: { ok: true, client_name: "Claude", client_host: "claude.ai", scopes: ["orders:read"], audience: "customer" },
      });
    },
    () => screen.findByTestId("oauth-login"),
  ],
  // Going on as a guest there would open a second account for a business owner.
  ["/register/producer", RegisterProducerClient, () => {}, () => screen.findByTestId("register-frame-account")],
];

const show = (Page) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <Page />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  window.sessionStorage.clear();
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: {} });
  auth.authUnreachable = true;
});

describe("MEH-4467 a failed session check is not «signed out»", () => {
  it("/claim, a link already used: a retry, not «sign in»", async () => {
    stashClaimToken(TOKEN);
    api.post.mockRejectedValue(Object.assign(new Error("409"), { response: { status: 409, data: {} } }));
    show(ClaimClient);
    expect(await screen.findByTestId("auth-unreachable")).toBeInTheDocument();
  });

  for (const [path, Page, seed, guest] of PAGES) {
    it(`${path}: unreachable → a retry in place, no trip to /login`, async () => {
      seed();
      show(Page);
      expect(await screen.findByTestId("auth-unreachable")).toHaveTextContent(he.error.mapper.network);
      expect(router.push).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
      expect(auth.retrySession).toHaveBeenCalledTimes(1);
    });

    it(`${path}: a real guest still gets the guest version`, async () => {
      seed();
      auth.authUnreachable = false;
      show(Page);
      await waitFor(guest);
      expect(screen.queryByTestId("auth-unreachable")).toBeNull();
    });
  }
});
