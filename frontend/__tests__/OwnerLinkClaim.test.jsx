/**
 * MEH-4821 — one owner link, one page. What /c/<code> and /claim open: the
 * invite's page for a link the server takes, and the claim page's own answers
 * for everything else (a /v/ code, a page that has an owner, a dead link, an
 * account that may not take a page).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { readClaimToken, readOwnerInviteCodeSent } from "@/lib/claim-token";
import OwnerLinkClient from "@/app/[locale]/claim/OwnerLinkClient";

const replace = vi.fn();
const push = vi.fn();
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  getPathname: ({ href }) => href,
  useRouter: () => ({ replace, push }),
}));
let auth;
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/PasswordInput", () => ({
  default: ({ value, onChange }) => <input data-testid="pw" type="password" value={value} onChange={onChange} />,
}));
vi.mock("@/lib/api", async () => (await import("./helpers/owner-link-api")).ownerLinkApi());

const CODE = "Ab3dE6gH9jK2";
const KEY = "mehamakor.claimToken";
const PREVIEW = { name: "המאפייה של דנה", city: "חיפה", short_description: null, image: null, category_names: [] };
const page = (state, extra = {}) => ({
  data: {
    producer_name: PREVIEW.name,
    email: null,
    requires_farmer_declaration: false,
    will_publish: false,
    preview: PREVIEW,
    state,
    ...extra,
  },
});
const httpError = (status) => Object.assign(new Error(String(status)), { response: { status, data: {} } });
const refreshUser = vi.fn().mockResolvedValue(undefined);
const signedIn = (user) => {
  auth = { user, loading: false, logout: vi.fn(), refreshUser };
};
const open = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <OwnerLinkClient />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.sessionStorage.setItem(KEY, CODE);
  signedIn(null);
  api.post.mockImplementation((url) =>
    url.startsWith("/auth/owner-invite/accept")
      ? Promise.resolve({ data: { access_token: "owner-session", token_type: "bearer" } })
      : Promise.resolve({ data: {} }),
  );
});

async function toLastStep() {
  fireEvent.change(await screen.findByTestId("owner-invite-email"), { target: { value: "dana@example.com" } });
  fireEvent.click(screen.getByTestId("owner-invite-send-code"));
  fireEvent.change(await screen.findByTestId("owner-invite-code"), { target: { value: "123456" } });
}

// Sapir 01/01/2027: a button that only says «verification code» does not say
// that this is how an account is opened.
it("the button under Google says how she goes on, and after a send offers a new code", async () => {
  api.open.mockResolvedValue(page("draft"));
  open();
  expect(await screen.findByTestId("owner-invite-send-code")).toHaveTextContent(he.owner_invite.continue_with_email);
  await toLastStep();
  expect(screen.getByTestId("owner-invite-send-code")).toHaveTextContent(he.owner_invite.existing.resend);
});

describe("the address", () => {
  it("stashes the code in the claim link's own place and swaps to /claim, before any request", () => {
    window.sessionStorage.clear();
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <OwnerLinkClient tokenFromPath={CODE} />
      </NextIntlClientProvider>,
    );
    expect(readClaimToken()).toBe(CODE);
    expect(replace).toHaveBeenCalledWith("/claim");
    expect(api.open).not.toHaveBeenCalled();
  });
});

describe("what the page says, by the state of the shop", () => {
  const { claim, owner_invite: invite } = he;
  it.each([
    ["draft", {}, invite.subtitle, claim.explainer, claim.eligible.submit],
    ["hidden", { will_publish: true }, invite.subtitle, invite.preview_note, invite.submit_publish],
    ["hidden", { will_publish: false }, invite.subtitle, invite.preview_note, claim.eligible.submit],
    ["live", {}, invite.subtitle_live, claim.explainer_live, claim.eligible.submit],
  ])("%s %j", async (state, extra, subtitle, note, button) => {
    api.open.mockResolvedValue(page(state, extra));
    open();
    expect(await screen.findByTestId("owner-invite-subtitle")).toHaveTextContent(subtitle);
    expect(api.open).toHaveBeenCalledWith({ token: CODE });
    expect(screen.getByTestId("owner-invite-kicker")).toHaveTextContent("הכנו לכם חנות אונליין במהמקור");
    expect(screen.getByTestId("owner-invite-account-why")).toHaveTextContent("פותחים חשבון, והחנות שלכם.");
    expect(screen.getByTestId("owner-invite-preview-note")).toHaveTextContent(note);
    await toLastStep();
    expect(screen.getByTestId("owner-invite-submit")).toHaveTextContent(button);
  });
});

describe("taking the shop", () => {
  it.each([[false], [true]])("sends the publishing consent as ticked: %s", async (ticked) => {
    api.open.mockResolvedValue(page("draft"));
    open();
    await toLastStep();
    fireEvent.change(screen.getByTestId("pw"), { target: { value: "Abcdefgh1234!" } });
    fireEvent.click(screen.getByTestId("owner-invite-consent"));
    const box = screen.getByTestId("owner-invite-social-consent");
    expect(box).not.toBeChecked();
    if (ticked) fireEvent.click(box);
    fireEvent.submit(screen.getByTestId("owner-invite-form"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(api.post).toHaveBeenCalledWith(
      "/auth/owner-invite/accept",
      expect.objectContaining({ token: CODE, social_consent: ticked }),
    );
    expect(readClaimToken()).toBeNull();
    expect(readOwnerInviteCodeSent(CODE)).toBeFalsy();
  });

  it("holds the loader once a signed-in account took it, though it now has a business", async () => {
    signedIn({ id: "u", email: "dana@example.com", role: "user", producer_id: null, is_producer: false });
    refreshUser.mockImplementationOnce(async () => {
      auth = { ...auth, user: { ...auth.user, role: "producer", producer_id: "p", is_producer: true } };
    });
    api.open.mockResolvedValue(page("draft"));
    open();
    fireEvent.click(await screen.findByTestId("owner-invite-existing-send-code"));
    await screen.findByTestId("owner-invite-existing-code-sent");
    fireEvent.change(screen.getByTestId("owner-invite-existing-code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByTestId("owner-invite-consent"));
    fireEvent.click(screen.getByTestId("owner-invite-existing-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(screen.getByTestId("owner-invite-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("claim-invalid")).toBeNull();
  });
});

describe("a link the joined page does not take is answered by the claim page", () => {
  const preview = (answer) =>
    api.post.mockImplementation((url) =>
      url === "/producer-claim/preview" ? answer() : Promise.resolve({ data: {} }),
    );

  it("a /v/ code: the WhatsApp way, with the code still in this tab", async () => {
    api.open.mockRejectedValue(httpError(404));
    preview(() => Promise.resolve({ data: { ...PREVIEW, phone_code_required: true, phone_hint: "67" } }));
    open();
    expect(await screen.findByTestId("claim-ready")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/producer-claim/preview", { token: CODE });
    expect(readClaimToken()).toBe(CODE);
  });

  it("a page that already has an owner", async () => {
    api.open.mockRejectedValue(httpError(404));
    preview(() => Promise.reject(httpError(409)));
    open();
    expect(await screen.findByTestId("claim-claimed")).toBeInTheDocument();
  });

  it("a dead link: one page, with a button that asks for a new one", async () => {
    api.open.mockRejectedValue(httpError(404));
    preview(() => Promise.reject(httpError(404)));
    open();
    fireEvent.click(await screen.findByTestId("claim-new-link"));
    expect(await screen.findByTestId("claim-new-link-sent")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/producer-claim/new-link-request", { token: CODE });
  });

  it("a link that died while the form was open", async () => {
    api.open.mockResolvedValue(page("draft"));
    api.post.mockRejectedValue(httpError(404));
    open();
    fireEvent.change(await screen.findByTestId("owner-invite-email"), { target: { value: "dana@example.com" } });
    fireEvent.click(screen.getByTestId("owner-invite-send-code"));
    expect(await screen.findByTestId("claim-invalid")).toBeInTheDocument();
    expect(screen.getByTestId("claim-new-link")).toBeInTheDocument();
  });

  it.each([
    ["an admin", { role: "admin", producer_id: null, is_producer: false }, "claim-admin"],
    ["an account with a business", { role: "producer", producer_id: "p", is_producer: true }, "claim-has-business"],
  ])("%s", async (_who, user, testid) => {
    signedIn({ id: "u", email: "a@example.com", ...user });
    api.open.mockResolvedValue(page("draft"));
    preview(() => Promise.resolve({ data: PREVIEW }));
    open();
    expect(await screen.findByTestId(testid)).toBeInTheDocument();
  });
});
