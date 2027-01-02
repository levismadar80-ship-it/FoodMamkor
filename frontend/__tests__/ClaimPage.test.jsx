/**
 * MEH-2324 — the owner-claim page, one test per state of the spec (D10):
 * loading · invalid/expired · already claimed · load error · logged out ·
 * logged in and eligible · admin · already has a business · submit error.
 *
 * Plus the two contracts that are not states:
 *   - the token leaves the address bar on the first render and never appears
 *     in a link the page builds;
 *   - the claim POST carries both declarations, and the grower line folds into
 *     declaration_accepted exactly as registration does.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ClaimClient from "@/app/[locale]/claim/ClaimClient";

const replace = vi.fn();
const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  getPathname: ({ href, locale }) => (locale === "he" ? href : `/${locale}${href}`),
  useRouter: () => ({ replace, push }),
}));

let auth;
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => auth,
}));

vi.mock("@/components/GoogleAuthButton", () => ({
  default: ({ onError }) => (
    <button type="button" data-testid="google-button" onClick={() => onError("הכניסה עם Google נכשלה")} />
  ),
}));

vi.mock("@/lib/api", () => ({
  default: { post: vi.fn() },
}));

const C = he.claim;
const CONTACT = he.nav.footer.contact;
const R = he.auth.register.producer;
const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwLTEifQ.sig";
const PREVIEW = {
  name: "מאפיית הגבעה",
  city: "קריית טבעון",
  short_description: "לחם מחמצת שנאפה כל בוקר",
  image: null,
  category_names: ["מאפים"],
};

const refreshUser = vi.fn().mockResolvedValue(undefined);
const logout = vi.fn();
const asUser = (user) => {
  auth = { user, loading: false, logout, refreshUser };
};
const OWNER = { id: "u-1", email: "owner@example.com", role: "user", producer_id: null, is_producer: false };

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const previewOk = (data = PREVIEW) =>
  api.post.mockImplementation((url) =>
    url === "/producer-claim/preview" ? Promise.resolve({ data }) : Promise.reject(new Error(url)),
  );
const httpError = (status, detail) => Object.assign(new Error(String(status)), { response: { status, data: { detail } } });

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  asUser(null);
});

describe("token handling", () => {
  it("stashes the token from the path and swaps the address to /claim, before any request", () => {
    wrap(<ClaimClient tokenFromPath={TOKEN} />);
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBe(TOKEN);
    expect(replace).toHaveBeenCalledWith("/claim");
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByTestId("claim-loading")).toHaveTextContent(C.loading);
  });

  it("/claim with nothing stored shows the invalid-link state, without calling the server", () => {
    wrap(<ClaimClient />);
    expect(screen.getByTestId("claim-invalid")).toHaveTextContent(C.invalid.title);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("/claim reads the stored token and sends it in the preview BODY", async () => {
    window.sessionStorage.setItem("mehamakor.claimToken", TOKEN);
    previewOk();
    wrap(<ClaimClient />);
    expect(await screen.findByTestId("claim-name")).toHaveTextContent(PREVIEW.name);
    expect(api.post).toHaveBeenCalledWith("/producer-claim/preview", { token: TOKEN });
  });

  it("a tab that refuses storage keeps the path's token in memory and still loads the preview", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    try {
      previewOk();
      wrap(<ClaimClient tokenFromPath={TOKEN} />);
      expect(await screen.findByTestId("claim-name")).toHaveTextContent(PREVIEW.name);
      expect(replace).not.toHaveBeenCalled();
      expect(api.post).toHaveBeenCalledTimes(1);
      expect(api.post).toHaveBeenCalledWith("/producer-claim/preview", { token: TOKEN });
    } finally {
      setItem.mockRestore();
    }
  });
});

describe("states from the preview", () => {
  beforeEach(() => window.sessionStorage.setItem("mehamakor.claimToken", TOKEN));

  it("404 → invalid link, and the dead token is dropped", async () => {
    api.post.mockRejectedValue(httpError(404, "x"));
    wrap(<ClaimClient />);
    expect(await screen.findByTestId("claim-invalid")).toHaveTextContent(C.invalid.title);
    // MEH-2567: the shared status layout, not the old white card.
    expect(screen.getByTestId("claim-invalid").querySelector('[data-testid="status-page"]')).not.toBeNull();
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBeNull();
  });

  it("409 → already claimed; a guest is offered to sign in", async () => {
    api.post.mockRejectedValue(httpError(409, "x"));
    wrap(<ClaimClient />);
    const box = await screen.findByTestId("claim-claimed");
    expect(box).toHaveTextContent(C.claimed.title);
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([C.claimed.login, CONTACT]);
  });

  it("409 for a signed-in visitor hides the sign-in link", async () => {
    asUser(OWNER);
    api.post.mockRejectedValue(httpError(409, "x"));
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-claimed");
    expect(screen.queryByRole("link", { name: C.claimed.login })).not.toBeInTheDocument();
  });

  // MEH-4103: an owner who reopens her own claim link (1/12, «טעם של בית»)
  // was told to find the page in the dashboard and offered only «צרו קשר».
  it.each([
    ["producer_id", { producer_id: "p-1", is_producer: true }],
    ["is_producer only", { producer_id: null, is_producer: true }],
  ])("409 for a signed-in business owner (%s) leads to the dashboard, contact second", async (_l, fields) => {
    asUser({ ...OWNER, role: "producer", ...fields });
    api.post.mockRejectedValue(httpError(409, "x"));
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-claimed");
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([C.has_business.dashboard, CONTACT]);
    expect(links[0]).toHaveAttribute("href", expect.stringContaining("/producer/dashboard"));
  });

  it("409 for a signed-in visitor with no business keeps contact as the only way out", async () => {
    asUser(OWNER);
    api.post.mockRejectedValue(httpError(409, "x"));
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-claimed");
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual([CONTACT]);
  });

  it.each([
    ["a server error", () => api.post.mockRejectedValueOnce(httpError(500))],
    ["a malformed response", () => api.post.mockResolvedValueOnce({ data: { name: "" } })],
  ])("%s → load error with a retry that asks again", async (_label, arrange) => {
    arrange();
    wrap(<ClaimClient />);
    expect(await screen.findByTestId("claim-load-error")).toHaveTextContent(he.error.generic);
    previewOk();
    fireEvent.click(screen.getByTestId("claim-retry"));
    expect(await screen.findByTestId("claim-name")).toHaveTextContent(PREVIEW.name);
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("shows the draft's public fields and the explainer", async () => {
    previewOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-preview");
    expect(screen.getByText(C.kicker)).toBeInTheDocument();
    expect(screen.getByText(PREVIEW.city)).toBeInTheDocument();
    expect(screen.getByText(PREVIEW.short_description)).toBeInTheDocument();
    expect(screen.getByTestId("claim-explainer")).toHaveTextContent(C.explainer);
  });

  // MEH-3947: a link that outlived publish-with-consent (MEH-3945) opens a
  // page that is already on the site; «העמוד עוד לא באתר» would be false.
  it("says the page is already on the site when the preview is live", async () => {
    previewOk({ ...PREVIEW, is_live: true });
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-preview");
    const line = screen.getByTestId("claim-explainer");
    expect(line).toHaveTextContent(C.explainer_live);
    expect(line).not.toHaveTextContent(C.explainer);
  });
});

describe("who is looking", () => {
  beforeEach(() => {
    window.sessionStorage.setItem("mehamakor.claimToken", TOKEN);
    previewOk();
  });

  it("guest: Google, email sign-up and sign-in, all returning to /claim with no token", async () => {
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-logged-out");
    expect(screen.getByTestId("google-button")).toBeInTheDocument();
    expect(screen.getByText(C.logged_out.email_note)).toBeInTheDocument();
    const signup = screen.getByTestId("claim-email-signup").getAttribute("href");
    const login = screen.getByTestId("claim-login").getAttribute("href");
    expect(signup).toBe("/register?redirect=%2Fclaim");
    expect(login).toBe("/login?redirect=%2Fclaim");
    // No link on the page may carry the credential.
    for (const a of document.querySelectorAll("a")) {
      expect(a.getAttribute("href")).not.toContain(TOKEN);
    }
    expect(screen.queryByTestId("claim-form")).not.toBeInTheDocument();
  });

  it("admin: told to switch account, no form", async () => {
    asUser({ ...OWNER, role: "admin" });
    wrap(<ClaimClient />);
    expect(await screen.findByTestId("claim-admin")).toHaveTextContent(C.admin.body);
    expect(screen.queryByTestId("claim-form")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("claim-switch-account"));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["producer_id", { producer_id: "p-other" }],
    ["is_producer", { is_producer: true }],
  ])("already has a business (%s): no form, a way to the dashboard", async (_label, extra) => {
    asUser({ ...OWNER, ...extra });
    wrap(<ClaimClient />);
    expect(await screen.findByTestId("claim-has-business")).toHaveTextContent(
      C.has_business.body.replace(/<\/?contact>/g, ""),
    );
    // «כתבו לנו» is the way to write, and what happens after taking the shop is not said.
    expect(screen.getByTestId("claim-has-business-contact")).toHaveAttribute("href");
    expect(screen.queryByTestId("claim-explainer")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: C.has_business.dashboard })).toHaveAttribute(
      "href",
      "/producer/dashboard",
    );
    expect(screen.queryByTestId("claim-form")).not.toBeInTheDocument();
  });

  it("eligible: signed-in line, the registration boxes verbatim, no grower box for a bakery", async () => {
    asUser(OWNER);
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    expect(screen.getByText(R.terms.declaration)).toBeInTheDocument();
    expect(screen.queryByTestId("claim-farmer")).not.toBeInTheDocument();
    expect(screen.getByText(/owner@example\.com/)).toBeInTheDocument();
  });
});

describe("submitting", () => {
  beforeEach(() => {
    window.sessionStorage.setItem("mehamakor.claimToken", TOKEN);
    asUser(OWNER);
  });

  const claimOk = (preview = PREVIEW) =>
    api.post.mockImplementation((url) =>
      url === "/producer-claim/preview"
        ? Promise.resolve({ data: preview })
        : Promise.resolve({ data: { producer_id: "p-1", status: "draft" } }),
    );
  const claimCall = () => api.post.mock.calls.find(([url]) => url === "/producer-claim");

  // MEH-3662: one box carries both the terms and the declaration.
  it("asks for the consent box before anything is sent", async () => {
    claimOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    expect(screen.queryByTestId("claim-declaration")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("claim-submit"));
    expect(screen.getByTestId("claim-error")).toHaveTextContent(R.validation.terms_required);
    expect(claimCall()).toBeUndefined();
  });

  it("opens the full declaration on demand without ticking the box", async () => {
    claimOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    const text = screen.getByTestId("claim-declaration-text");
    expect(text).not.toBeVisible();
    fireEvent.click(screen.getByTestId("claim-declaration-toggle"));
    expect(text).toBeVisible();
    expect(text).toHaveTextContent(R.terms.declaration);
    expect(screen.getByTestId("claim-consent")).not.toBeChecked();
  });

  // MEH-4467: «ו» was left alone at the end of a line, because a line may break
  // before any <button>. jsdom draws no lines, so this holds what keeps them together.
  it("keeps the «ו» on one line with the declaration button", async () => {
    claimOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    const piece = screen.getByText("ו");
    expect(piece).toContainElement(screen.getByTestId("claim-declaration-toggle"));
    expect(piece).toHaveClass("whitespace-nowrap");
  });

  it("posts the token and both boxes, refreshes the user, lands on the dashboard", async () => {
    claimOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(claimCall()[1]).toEqual({ token: TOKEN, declaration_accepted: true, terms_accepted: true, social_consent: false });
    expect(refreshUser).toHaveBeenCalledExactlyOnceWith({ roleChanged: true });
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBeNull();
  });

  // MEH-4106: the claim needs a verified email. The 403 shows the resend
  // notice with the claim wording, keeps the token and stays on the form.
  it("an unverified email gets the resend notice, not a dead-end error", async () => {
    api.post.mockImplementation((url) =>
      url === "/producer-claim/preview"
        ? Promise.resolve({ data: PREVIEW })
        : Promise.reject(httpError(403, { code: "email_unverified", message: "x" })),
    );
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    const notice = await screen.findByTestId("unverified-email-notice");
    expect(notice).toHaveTextContent(C.verify_gate);
    expect(notice).toHaveTextContent(he.auth.verify.resend);
    expect(screen.queryByTestId("claim-error")).not.toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBe(TOKEN);
  });

  // refreshUser hands back the new owner (producer_id set) before the dashboard
  // loads. The page must not flash "this account already has a business".
  it("after a successful claim it never shows the has-business view", async () => {
    claimOk();
    refreshUser.mockImplementationOnce(async () => {
      auth = { ...auth, user: { ...auth.user, role: "producer", producer_id: "p-1", is_producer: true } };
    });
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("claim-has-business")).not.toBeInTheDocument();
  });

  // next/image throws on a host next.config does not allow, which would take
  // the page down; the check must compare the hostname, not search the URL.
  it.each([
    ["a Cloudinary image", "https://res.cloudinary.com/demo/image/upload/v1/bread.jpg", 1],
    ["another host that mentions Cloudinary", "https://x.example/bread.jpg?res.cloudinary.com", 0],
    ["a malformed URL", "not a url res.cloudinary.com", 0],
  ])("preview with %s renders %s image(s)", async (_label, image, count) => {
    asUser(null);
    previewOk({ ...PREVIEW, image });
    const { container } = wrap(<ClaimClient />);
    await screen.findByTestId("claim-preview");
    expect(container.querySelectorAll("img")).toHaveLength(count);
  });

  // A failed Google try is shown to the guest; once a retry signs her in, the
  // form must not open with that stale alert.
  it("a Google error does not follow her into the signed-in form", async () => {
    claimOk();
    asUser(null);
    const { rerender } = wrap(<ClaimClient />);
    fireEvent.click(await screen.findByTestId("google-button"));
    expect(screen.getByTestId("claim-auth-error")).toHaveTextContent("הכניסה עם Google נכשלה");
    asUser(OWNER);
    rerender(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <ClaimClient />
      </NextIntlClientProvider>,
    );
    await screen.findByTestId("claim-form");
    expect(screen.queryByTestId("claim-error")).not.toBeInTheDocument();
  });

  // A 2xx means the server already assigned the draft. Reporting failure would
  // send the owner into a retry that answers 409 "already claimed".
  it("a 2xx with an unexpected body still counts as claimed", async () => {
    api.post.mockImplementation((url) =>
      Promise.resolve({ data: url === "/producer-claim/preview" ? PREVIEW : {} }),
    );
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(refreshUser).toHaveBeenCalledExactlyOnceWith({ roleChanged: true });
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBeNull();
    expect(screen.queryByTestId("claim-error")).not.toBeInTheDocument();
  });

  // MEH-4467 (reviewer): Next keeps a page alive under <Activity> and shows it
  // again on Back. The loader held for the way to the dashboard must give way
  // to the re-read's answer, as it did when the effect set the view itself.
  it("shown again after a claim, the page re-reads and says the page is claimed", async () => {
    let claimed = false;
    api.post.mockImplementation((url) => {
      if (url === "/producer-claim/preview") {
        return claimed ? Promise.reject(httpError(409, "x")) : Promise.resolve({ data: PREVIEW });
      }
      claimed = true;
      return Promise.resolve({ data: {} });
    });
    const tree = (mode) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <Activity mode={mode}>
          <ClaimClient />
        </Activity>
      </NextIntlClientProvider>
    );
    const { rerender } = render(tree("visible"));
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    rerender(tree("hidden"));
    rerender(tree("visible"));
    expect(await screen.findByTestId("claim-claimed")).toBeInTheDocument();
  });

  // MEH-3326: the optional brand-post box rides along only as a bool.
  it("a ticked brand-post box is sent as social_consent: true, and never blocks", async () => {
    claimOk();
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    expect(screen.getByTestId("claim-social-consent")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("claim-social-consent"));
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    expect(claimCall()[1]).toEqual({ token: TOKEN, declaration_accepted: true, terms_accepted: true, social_consent: true });
  });

  it("a vegetable farm also needs the grower line, which folds into declaration_accepted", async () => {
    claimOk({ ...PREVIEW, category_names: ["ירקות"] });
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    expect(screen.getByText(R.terms.farmer_declaration)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    expect(screen.getByTestId("claim-error")).toHaveTextContent(R.validation.farmer_required);
    expect(claimCall()).toBeUndefined();
    fireEvent.click(screen.getByTestId("claim-farmer"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard"));
    // MEH-3137: the grower line is ALSO sent on its own, so the server can
    // record it apart (farmer_declared_at), as registration does.
    expect(claimCall()[1]).toEqual({
      token: TOKEN,
      declaration_accepted: true,
      terms_accepted: true,
      social_consent: false,
      farmer_declaration_accepted: true,
    });
  });

  it.each([
    ["the server's own reason", httpError(409, "החנות הזאת כבר שויכה לחשבון."), "החנות הזאת כבר שויכה לחשבון."],
    ["the generic line when there is none", new Error("network"), he.claim.submit_error],
  ])("a failed claim shows %s and stays on the page", async (_label, error, shown) => {
    api.post.mockImplementation((url) =>
      url === "/producer-claim/preview" ? Promise.resolve({ data: PREVIEW }) : Promise.reject(error),
    );
    wrap(<ClaimClient />);
    await screen.findByTestId("claim-form");
    fireEvent.click(screen.getByTestId("claim-consent"));
    fireEvent.click(screen.getByTestId("claim-submit"));
    expect(await screen.findByTestId("claim-error")).toHaveTextContent(shown);
    expect(push).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem("mehamakor.claimToken")).toBe(TOKEN);
  });
});
