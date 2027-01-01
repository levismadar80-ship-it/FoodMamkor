// MEH-3248 (B3 + B7 + D15) — the account-deletion card's states.
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";

const userRef = { current: null };
const mockDelete = vi.fn();
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, deleteAccount: mockDelete }),
}));

const apiGet = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));

vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "cid" } }));
const googleCallbacks = [];
// MEH-3690: our own Google button; a pushed callback({ credential }) stands
// for "the code swap returned this ID token".
vi.mock("@/lib/use-google-code-sign-in", () => ({
  useGoogleCodeSignIn: (_id, { onIdToken }) => {
    googleCallbacks.push(({ credential }) => onIdToken(credential));
    return { start: () => {}, busy: false };
  },
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

// Key + params, so the test reads which string and which {name}/{provider}.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, params) =>
    params ? `${ns}.${key}|${JSON.stringify(params)}` : `${ns}.${key}`,
}));

const { default: AccountDeleteCard } = await import("@/components/AccountDeleteCard");

const NS = "settings.security.danger_zone";
const base = {
  id: "u1",
  email: "dana@example.com",
  role: "consumer",
  producer_id: null,
  is_oauth: false,
  oauth_provider: null,
  is_super_admin: false,
};

function openCard() {
  fireEvent.click(screen.getByRole("button", { name: `${NS}.delete_cta` }));
}
function typeEmail(value = base.email) {
  fireEvent.change(document.getElementById("danger-email"), { target: { value } });
}

beforeEach(() => {
  vi.clearAllMocks();
  googleCallbacks.length = 0;
  mockDelete.mockResolvedValue(undefined);
});

describe("admins get an explanation, never the form (B7)", () => {
  it("an admin reads who can remove the account", () => {
    userRef.current = { ...base, role: "admin" };
    render(<AccountDeleteCard />);
    expect(screen.getByText(`${NS}.admin_blocked`)).toBeTruthy();
    expect(screen.queryByRole("button", { name: `${NS}.delete_cta` })).toBeNull();
  });

  it("the super-admin reads that the account cannot be deleted at all", () => {
    userRef.current = { ...base, role: "admin", is_super_admin: true };
    render(<AccountDeleteCard />);
    expect(screen.getByText(`${NS}.super_admin_blocked`)).toBeTruthy();
    expect(screen.queryByText(`${NS}.admin_blocked`)).toBeNull();
  });
});

describe("a password account sends its password (D15)", () => {
  it("closed: only the button", () => {
    userRef.current = base;
    render(<AccountDeleteCard />);
    expect(document.getElementById("danger-password")).toBeNull();
  });

  it("open: email + password arm the submit, and the body carries the password", async () => {
    userRef.current = base;
    render(<AccountDeleteCard />);
    openCard();
    const submit = screen.getByRole("button", { name: `${NS}.submit_cta` });
    typeEmail();
    expect(submit).toBeDisabled();
    fireEvent.change(document.getElementById("danger-password"), { target: { value: "example-pw-123" } });
    expect(submit).not.toBeDisabled();
    fireEvent.click(submit);
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith({ password: "example-pw-123" }));
  });

  it("a server refusal shows its message and keeps the form", async () => {
    userRef.current = base;
    mockDelete.mockRejectedValue({ response: { data: { detail: "הסיסמה הנוכחית שגויה" } } });
    render(<AccountDeleteCard />);
    openCard();
    typeEmail();
    fireEvent.change(document.getElementById("danger-password"), { target: { value: "wrong-1" } });
    fireEvent.click(screen.getByRole("button", { name: `${NS}.submit_cta` }));
    expect(await screen.findByText("הסיסמה הנוכחית שגויה")).toBeTruthy();
    expect(document.getElementById("danger-email")).toBeTruthy();
  });
});

describe("a Google-only account signs in again instead (D15)", () => {
  it("no password field; the prompt appears only once the email matches", () => {
    userRef.current = { ...base, is_oauth: true, oauth_provider: "google" };
    render(<AccountDeleteCard />);
    openCard();
    expect(document.getElementById("danger-password")).toBeNull();
    expect(screen.queryByTestId("delete-reauth")).toBeNull();
    typeEmail();
    expect(screen.getByText(`${NS}.reauth_prompt|{"provider":"Google"}`)).toBeTruthy();
    expect(screen.getByTestId("delete-reauth-google")).toBeTruthy();
  });

  it("«ביטול» while the Google window is open: finishing it later deletes nothing", () => {
    userRef.current = { ...base, is_oauth: true, oauth_provider: "google" };
    render(<AccountDeleteCard />);
    openCard();
    typeEmail();
    fireEvent.click(screen.getByRole("button", { name: "settings.security.common.cancel" }));
    googleCallbacks.at(-1)({ credential: "late-id-token" });
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("the Google credential is what gets sent", async () => {
    userRef.current = { ...base, is_oauth: true, oauth_provider: "google" };
    render(<AccountDeleteCard />);
    openCard();
    typeEmail();
    googleCallbacks.at(-1)({ credential: "fresh-id-token" });
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith({ id_token: "fresh-id-token" }));
  });
});

// MEH-4467: a failed Apple sign-in was swallowed together with a closed window.
describe("an Apple account signs in again", () => {
  const press = async () => {
    fireEvent.click(screen.getByTestId("delete-reauth-apple"));
    await act(async () => { await Promise.resolve(); });
  };
  const pressApple = async (signIn) => {
    if (signIn) vi.stubGlobal("AppleID", { auth: { signIn } });
    userRef.current = { ...base, is_oauth: true, oauth_provider: "apple" };
    render(<AccountDeleteCard />);
    openCard();
    typeEmail();
    await press();
  };
  afterEach(() => vi.unstubAllGlobals());

  it.each(["user_cancelled_authorize", "popup_closed_by_user"])("she left the window (%s): nothing is said", async (error) => {
    await pressApple(() => Promise.reject({ error }));
    expect(screen.queryByText("auth.oauth.apple_error")).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("a real failure is said, and nothing is deleted", async () => {
    await pressApple(() => Promise.reject({ error: "invalid_request" }));
    expect(screen.getByText("auth.oauth.apple_error")).toBeTruthy();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("Apple's script never arrived: said too", async () => {
    await pressApple(null);
    expect(screen.getByText("auth.oauth.apple_error")).toBeTruthy();
  });

  it("a new press starts clean, and the window it replaced says nothing", async () => {
    const answers = [];
    await pressApple(() => new Promise((_, reject) => answers.push(reject)));
    await press();
    await act(async () => answers[0]({ error: "replaced" }));
    expect(screen.queryByText("auth.oauth.apple_error")).toBeNull();
    await act(async () => answers[1]({ error: "invalid_request" }));
    expect(screen.getByText("auth.oauth.apple_error")).toBeTruthy();
    await press();
    expect(screen.queryByText("auth.oauth.apple_error")).toBeNull();
  });

  it("the Apple credential is what gets sent", async () => {
    await pressApple(() => Promise.resolve({ authorization: { id_token: "apple-token" } }));
    expect(mockDelete).toHaveBeenCalledWith({ id_token: "apple-token" });
  });
});

describe("a business owner is told what goes with the account", () => {
  it("names her business, offers «בהפסקה», and links to the switch", async () => {
    userRef.current = { ...base, producer_id: "p1" };
    apiGet.mockResolvedValue({ data: { name: "חוות השקמה" } });
    render(<AccountDeleteCard />);
    openCard();
    expect(await screen.findByText(`${NS}.business_warning|{"name":"חוות השקמה"}`)).toBeTruthy();
    expect(apiGet).toHaveBeenCalledWith("/producers/me");
    const pause = screen.getByRole("link", { name: `${NS}.pause_cta` });
    expect(pause.getAttribute("href")).toBe("/producer/dashboard#availability-heading");
  });

  it("cannot submit while the business name is unknown", async () => {
    userRef.current = { ...base, producer_id: "p1" };
    apiGet.mockRejectedValue(new Error("down"));
    render(<AccountDeleteCard />);
    openCard();
    expect(await screen.findByText(`${NS}.business_load_failed`)).toBeTruthy();
    // The error stands alone: no field and no delete button that lead nowhere.
    expect(document.getElementById("danger-password")).toBeNull();
    expect(screen.queryByRole("button", { name: `${NS}.submit_cta` })).toBeNull();
    expect(screen.queryByTestId("delete-owner-warning")).toBeNull();
  });

  it("a consumer never fetches a business", () => {
    userRef.current = base;
    render(<AccountDeleteCard />);
    openCard();
    expect(apiGet).not.toHaveBeenCalled();
    expect(screen.queryByTestId("delete-owner-warning")).toBeNull();
  });
});

describe("MEH-4467 — «למה אתם עוזבים?»", () => {
  const leave = async (typed) => {
    userRef.current = base;
    mockDelete.mockResolvedValue(undefined);
    render(<AccountDeleteCard />);
    openCard();
    fireEvent.change(screen.getByRole("textbox", { name: /reason_label/ }), { target: { value: typed } });
    typeEmail();
    fireEvent.change(screen.getByLabelText(/current_label/), { target: { value: "example" } });
    fireEvent.click(screen.getByRole("button", { name: `${NS}.submit_cta` }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalled());
    return mockDelete.mock.calls[0][0];
  };

  it("the answer goes with the deletion", async () => {
    expect(await leave(" אין משלוח לעיר שלי ")).toEqual({ password: "example", reason: "אין משלוח לעיר שלי" });
  });

  it("left empty, the deletion goes as before", async () => {
    expect((await leave("  ")).reason).toBeUndefined();
  });
});
