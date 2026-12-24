/**
 * MEH-4467 — the account screens in the states a person gets stuck in: the
 * mail did not come, the account is blocked, the current password is wrong,
 * a field is missing, the invite is open in the wrong account. Each one says
 * what happened and gives a way on.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { formErrorMessage } from "@/lib/errors";
import { stashStaffInviteToken } from "@/lib/claim-token";
import LoginClient from "@/app/[locale]/login/LoginClient";
import RegisterClient from "@/app/[locale]/register/RegisterClient";
import ForgotPasswordClient from "@/app/[locale]/forgot-password/ForgotPasswordClient";
import SettingsPage from "@/app/[locale]/settings/page";
import StaffInviteClient from "@/app/[locale]/staff-invite/StaffInviteClient";
import EmailChangeForm from "@/components/EmailChangeForm";
import AccountDeleteCard from "@/components/AccountDeleteCard";

const nav = vi.hoisted(() => ({ query: "", router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...rest }) => <a href={typeof href === "string" ? href : href?.pathname} {...rest}>{children}</a>,
  useRouter: () => nav.router,
  usePathname: () => "/",
  getPathname: ({ href }) => href,
}));
const auth = vi.hoisted(() => ({
  user: null,
  loading: false,
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(async () => {}),
  refreshUser: vi.fn(async () => {}),
  updateProfile: vi.fn(),
  deleteAccount: vi.fn(async () => {}),
  logoutAllDevices: vi.fn(async () => {}),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, PasskeyStepRequired: class extends Error {} }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/human-check", () => ({ humanCheck: vi.fn(async () => []) }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/ConnectedAiAppsCard", () => ({ default: () => null }));

const refused = (status, detail) => Object.assign(new Error(String(status)), { response: { status, data: { detail } } });
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const CUSTOMER = { id: "u1", name: "דנה", email: "dana@example.com", role: "consumer", producer_id: null, is_oauth: false };
const S = he.settings.security;
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  nav.query = "";
  auth.user = null;
  api.get.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: {} });
  api.patch.mockResolvedValue({ data: {} });
});

describe("sign-in", () => {
  const signIn = async (error) => {
    auth.login.mockRejectedValue(error);
    show(<LoginClient />);
    fireEvent.change(screen.getByTestId("login-email"), { target: { value: "dana@example.com" } });
    fireEvent.change(screen.getByTestId("login-password"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("login-submit"));
    return screen.findByTestId("login-error");
  };

  it("a blocked account says so and links to the contact form", async () => {
    expect(await signIn(refused(403, "המשתמש חסום"))).toHaveTextContent("החשבון חסום. לבירור צרו קשר.");
    expect(screen.getByTestId("blocked-account-contact")).toHaveAttribute("href", "/contact");
  });

  it.each([
    ["a wrong password", refused(401, "מייל או סיסמה שגויים")],
    ["the robot check", refused(403, { code: "human_check_failed", message: "x" })],
  ])("%s gets no contact link", async (_name, error) => {
    await signIn(error);
    expect(screen.queryByTestId("blocked-account-contact")).toBeNull();
  });
});

describe("the mail did not come", () => {
  it("forgot password: the typed address is shown, and going back keeps it", async () => {
    show(<ForgotPasswordClient />);
    fireEvent.change(screen.getByTestId("forgot-email"), { target: { value: "dana@exmaple.com" } });
    fireEvent.click(screen.getByTestId("forgot-submit"));
    expect(await screen.findByTestId("sent-address")).toHaveTextContent("dana@exmaple.com");
    expect(screen.getByTestId("forgot-back-to-login")).toBeInTheDocument();
    // The server's answer block itself never carries the address: it must read
    // the same for a known and an unknown one.
    expect(screen.getByTestId("forgot-sent")).not.toHaveTextContent("dana@exmaple.com");
    fireEvent.click(screen.getByTestId("sent-address-edit"));
    expect(screen.getByTestId("forgot-email")).toHaveValue("dana@exmaple.com");
    expect(screen.getByTestId("forgot-email")).toHaveFocus();
  });

  it("sign-up: the inbox screen shows the address and goes back to the filled form", async () => {
    auth.register.mockResolvedValue({});
    show(<RegisterClient />);
    const name = document.getElementById("register-name");
    fireEvent.change(name, { target: { value: "דנה" } });
    fireEvent.change(document.getElementById("register-email"), { target: { value: "dana@exmaple.com" } });
    fireEvent.change(screen.getByTestId("register-password"), { target: { value: "long-enough-1" } });
    fireEvent.click(screen.getByTestId("register-terms"));
    fireEvent.submit(name.closest("form"));
    expect(await screen.findByTestId("sent-address")).toHaveTextContent("dana@exmaple.com");
    fireEvent.click(screen.getByTestId("sent-address-edit"));
    expect(document.getElementById("register-email")).toHaveValue("dana@exmaple.com");
    expect(document.getElementById("register-email")).toHaveFocus();
    expect(document.getElementById("register-name")).toHaveValue("דנה");

    // The same address again: no second mail exists for it, and a second
    // request would break the first mail's link. Only a corrected one is sent.
    fireEvent.submit(document.getElementById("register-email").closest("form"));
    await screen.findByTestId("sent-address");
    expect(auth.register).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("sent-address-edit"));
    fireEvent.change(document.getElementById("register-email"), { target: { value: "dana@example.com" } });
    fireEvent.submit(document.getElementById("register-email").closest("form"));
    await waitFor(() => expect(auth.register).toHaveBeenCalledTimes(2));
    expect(auth.register.mock.calls[1][0].email).toBe("dana@example.com");
  });
});

describe("settings: changing the password", () => {
  const open = () => {
    nav.query = "tab=security";
    auth.user = CUSTOMER;
    show(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: S.password.heading }));
  };

  it("an empty press sends nothing, says what is missing and goes to the first field", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: S.password.submit_cta }));
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByText(he.forms.missing.password)).toBeInTheDocument();
    // The list of requirements shows only once she types: an empty field is
    // asked for a password, not for "the requirements".
    expect(screen.getByText(S.password.new_empty)).toBeInTheDocument();
    expect(screen.getByText(S.password.confirm_empty)).toBeInTheDocument();
    expect(document.getElementById("sec-current")).toHaveFocus();
    // Closed and opened again, the form starts quiet.
    fireEvent.click(screen.getByRole("button", { name: S.common.cancel }));
    fireEvent.click(screen.getByRole("button", { name: S.password.heading }));
    expect(screen.queryByText(S.password.new_empty)).toBeNull();
  });

  it("a wrong current password is said on that field, until it is retyped", async () => {
    api.patch.mockRejectedValue(refused(403, "הסיסמה הנוכחית שגויה"));
    open();
    fireEvent.change(document.getElementById("sec-current"), { target: { value: "wrong" } });
    fireEvent.change(document.getElementById("pw-new"), { target: { value: "long-enough-1" } });
    fireEvent.change(document.getElementById("sec-confirm"), { target: { value: "long-enough-1" } });
    // The new password counts as valid once its own check has settled.
    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: S.password.submit_cta }));
      expect(api.patch).toHaveBeenCalled();
    }, { timeout: 3000 });
    const field = document.getElementById("sec-current");
    await waitFor(() => expect(field).toHaveAccessibleDescription("הסיסמה הנוכחית שגויה"));
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: "other" } });
    expect(screen.queryByText("הסיסמה הנוכחית שגויה")).toBeNull();
  });

  it("logging out everywhere says it is done", async () => {
    nav.query = "tab=security";
    auth.user = CUSTOMER;
    show(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: S.logout_all.heading }));
    fireEvent.click(screen.getByRole("button", { name: S.logout_all.confirm_submit }));
    expect(await screen.findByText(S.logout_all.done)).toBeInTheDocument();
  });
});

describe("changing the email", () => {
  it("can be cancelled, and what was typed is gone", () => {
    auth.user = CUSTOMER;
    show(<EmailChangeForm />);
    fireEvent.click(screen.getByRole("button", { name: he.settings.profile.email_change.open }));
    type(/כתובת מייל חדשה/, "new@example.com");
    fireEvent.click(screen.getByRole("button", { name: S.common.cancel }));
    const openAgain = screen.getByRole("button", { name: he.settings.profile.email_change.open });
    expect(openAgain).toHaveFocus();
    fireEvent.click(openAgain);
    expect(screen.getByLabelText(/כתובת מייל חדשה/)).toHaveValue("");
    expect(auth.updateProfile).not.toHaveBeenCalled();
  });
});

describe("deleting the account", () => {
  const open = () => {
    show(<AccountDeleteCard />);
    fireEvent.click(screen.getByRole("button", { name: S.danger_zone.delete_cta }));
  };

  it("an owner whose business did not load can retry, and still cannot delete before the warning", async () => {
    auth.user = { ...CUSTOMER, producer_id: "p1" };
    api.get.mockRejectedValueOnce(new Error("Network Error"));
    open();
    await screen.findByTestId("delete-business-failed");
    expect(screen.getByRole("button", { name: S.danger_zone.submit_cta })).toBeDisabled();
    // Enter in a field submits the form too: the same gate must hold there.
    fireEvent.change(document.getElementById("danger-email"), { target: { value: CUSTOMER.email } });
    fireEvent.change(document.getElementById("danger-password"), { target: { value: "x" } });
    fireEvent.submit(document.getElementById("danger-email").closest("form"));
    expect(auth.deleteAccount).not.toHaveBeenCalled();
    api.get.mockResolvedValue({ data: { name: "מאפיית הגליל" } });
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    expect(await screen.findByTestId("delete-owner-warning")).toHaveTextContent("מאפיית הגליל");
    expect(screen.queryByTestId("delete-business-failed")).toBeNull();
  });
});

describe("a staff invite in the wrong account", () => {
  beforeEach(() => {
    stashStaffInviteToken("s".repeat(43));
    auth.user = CUSTOMER;
    api.post.mockResolvedValue({ data: { business_name: "מאפיית הגליל", invited_email: "yo***@example.com" } });
  });

  it("names the open account and switches to another without putting the token in an address", async () => {
    show(<StaffInviteClient />);
    expect(await screen.findByTestId("staff-invite-account")).toHaveTextContent("dana@example.com");
    fireEvent.click(screen.getByTestId("staff-invite-switch"));
    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/login?redirect=%2Fstaff-invite"));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it("a link that died while the page was open becomes the dead-link screen", async () => {
    api.post.mockImplementation(async (url) => {
      if (url.endsWith("/accept")) throw refused(404, "x");
      return { data: { business_name: "מאפיית הגליל", invited_email: "yo***@example.com" } };
    });
    show(<StaffInviteClient />);
    fireEvent.click(await screen.findByTestId("staff-invite-accept"));
    expect(await screen.findByTestId("staff-invite-invalid")).toBeInTheDocument();
  });
});

describe("a form that did not go through says why", () => {
  const t = (key) => key;
  const offline = Object.assign(new Error("Network Error"), { isAxiosError: true });

  it("names a lost connection and a limit the server gave no words for", () => {
    expect(formErrorMessage(offline, t, "own")).toBe("mapper.network");
    // slowapi answers {"error": …}, with no `detail`.
    expect(formErrorMessage({ response: { status: 429, data: { error: "Rate limit exceeded" } } }, t, "own")).toBe("mapper.rate_limited");
  });

  it("keeps the server's own sentence, and the form's line for the rest", () => {
    expect(formErrorMessage(refused(429, "חכו רבע שעה"), t, "own")).toBe("חכו רבע שעה");
    expect(formErrorMessage(refused(500), t, "own")).toBe("own");
    expect(formErrorMessage(new TypeError("bug"), t, "own")).toBe("own");
  });

  it("sign-in offline does not say only «something went wrong»", async () => {
    auth.login.mockRejectedValue(offline);
    show(<LoginClient />);
    fireEvent.change(screen.getByTestId("login-email"), { target: { value: "dana@example.com" } });
    fireEvent.change(screen.getByTestId("login-password"), { target: { value: "Shkedim-9" } });
    fireEvent.click(screen.getByTestId("login-submit"));
    expect(await screen.findByText(he.error.mapper.network)).toBeInTheDocument();
  });
});
