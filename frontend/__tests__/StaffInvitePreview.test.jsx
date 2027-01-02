/**
 * MEH-4137 — the staff invite page names the business and the masked address
 * the invite went to, read before the text renders, so a guest knows which
 * account to sign in or sign up with. A dead link shows the invalid page at
 * once; a read that fails another way keeps the old text.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import StaffInviteClient from "@/app/[locale]/staff-invite/StaffInviteClient";
import { stashStaffInviteToken } from "@/lib/claim-token";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  getPathname: ({ href, locale }) => (locale === "he" ? href : `/${locale}${href}`),
}));
const auth = { user: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, refreshUser: vi.fn(async () => {}) }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const TOKEN = "s".repeat(43);
const PREVIEW = { business_name: "מאפיית הכפר", invited_email: "o***@farm-example.com" };
const renderPage = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <StaffInviteClient />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  window.sessionStorage.clear();
  api.post.mockReset();
  auth.user = null;
  stashStaffInviteToken(TOKEN);
});

describe("MEH-4137 the invite page names the invited address", () => {
  it("a guest sees the business, the masked address and which account to use", async () => {
    api.post.mockResolvedValue({ data: PREVIEW });
    renderPage();
    const page = await screen.findByTestId("staff-invite-guest");
    expect(api.post).toHaveBeenCalledWith("/staff-invites/preview", { token: TOKEN });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("מאפיית הכפר");
    expect(page).toHaveTextContent("o***@farm-example.com");
    expect(page).toHaveTextContent(he.staff_invite.guest_to.split("<email>")[0].trim());
    expect(page).not.toHaveTextContent(he.staff_invite.guest);
  });

  it("signed in: the address is named above the join button", async () => {
    auth.user = { role: "consumer" };
    api.post.mockResolvedValue({ data: PREVIEW });
    renderPage();
    const page = await screen.findByTestId("staff-invite-signed-in");
    expect(page).toHaveTextContent("o***@farm-example.com");
  });

  it("the text waits for the read: the loader shows until it answers", async () => {
    let answer = (/** @type {any} */ _v) => {};
    api.post.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderPage();
    expect(screen.getByTestId("staff-invite-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("staff-invite-guest")).toBeNull();
    answer({ data: PREVIEW });
    expect(await screen.findByTestId("staff-invite-guest")).toHaveTextContent("o***@farm-example.com");
  });

  it("a dead link shows the invalid page right away", async () => {
    api.post.mockRejectedValue({ response: { status: 404, data: { detail: "x" } } });
    renderPage();
    expect(await screen.findByTestId("staff-invite-invalid")).toBeInTheDocument();
    expect(screen.queryByTestId("staff-invite-login")).toBeNull();
  });

  it("a cut-short token (422 from the server) is a dead link too", async () => {
    // Design sweep 21/12: /staff-invite/badtoken123 showed the join screen.
    api.post.mockRejectedValue({ response: { status: 422, data: { detail: [] } } });
    renderPage();
    expect(await screen.findByTestId("staff-invite-invalid")).toBeInTheDocument();
    expect(screen.queryByTestId("staff-invite-login")).toBeNull();
  });

  it("signed in, a dead link also shows the invalid page, not the join button", async () => {
    auth.user = { role: "consumer" };
    api.post.mockRejectedValue({ response: { status: 404, data: { detail: "x" } } });
    renderPage();
    expect(await screen.findByTestId("staff-invite-invalid")).toBeInTheDocument();
    expect(screen.queryByTestId("staff-invite-accept")).toBeNull();
  });

  it("an empty field keeps the old text, never «»", async () => {
    api.post.mockResolvedValue({ data: { business_name: "", invited_email: "o***@x.com" } });
    renderPage();
    const page = await screen.findByTestId("staff-invite-guest");
    expect(page).toHaveTextContent(he.staff_invite.guest);
    expect(page).not.toHaveTextContent("\"\"");
  });

  it("a read that fails another way keeps the old text and the way in", async () => {
    api.post.mockRejectedValue(new Error("network"));
    renderPage();
    const page = await screen.findByTestId("staff-invite-guest");
    expect(page).toHaveTextContent(he.staff_invite.guest);
    expect(screen.getByTestId("staff-invite-login")).toBeInTheDocument();
  });
});
