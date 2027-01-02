import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import SettingsPage from "@/app/[locale]/settings/page";
// The mocked module — imported so the password test can assert the exact
// request PasswordChangeCard issues (vi.mock below replaces the real client).
import api from "@/lib/api";

// Mock router + search params
const mockPush = vi.fn();
const mockReplace = vi.fn();
const paramsRef = { current: new URLSearchParams("") };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => paramsRef.current,
}));

// Mock auth context
const userRef = { current: null };
const mockUpdateProfile = vi.fn().mockResolvedValue({});
const mockChangePassword = vi.fn().mockResolvedValue(undefined);
const mockLogout = vi.fn();
const mockDeleteAccount = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({
    user: userRef.current,
    loading: false,
    updateProfile: mockUpdateProfile,
    changePassword: mockChangePassword,
    logout: mockLogout,
    deleteAccount: mockDeleteAccount,
  }),
}));

// Mock api
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() =>
      Promise.resolve({
        data: {
          producer: {
            name: "חוות השקמה",
            status: "approved",
            availability_state: "full_this_week",
          },
          favorites_count: 7,
          views_30d: 42,
          whatsapp_clicks_week: 3,
        },
      }),
    ),
    patch: vi.fn(() => Promise.resolve({})),
    post: vi.fn(() => Promise.resolve({})),
    delete: vi.fn(() => Promise.resolve({})),
  },
}));

// Mock Phosphor icons
// MEH-729: settings page imports a wider icon set post-redesign; map every
// icon it pulls so the partial mock doesn't throw "No <X> export".
// MEH-1700 Phase 2 — this factory now mirrors page.jsx:6-14 EXACTLY: the same
// seven names, nothing more.
//
// It had drifted in both directions while the suite was skipped, and both
// directions cost something:
//   MISSING — `CheckCircle` (rendered in the post-save status line,
//   page.jsx:394) and `HourglassSimple` (the delete grace state). A name absent
//   from this factory resolves to `undefined`, and rendering `<undefined />`
//   throws during render, which unmounts the whole tree. The symptom is a blank
//   document and a query that fails with "unable to find" — it reads exactly
//   like a missing element, and nothing points at the icon. Same failure mode
//   MEH-1698 hit with `Globe` in Header.test.jsx.
//   EXTRA — Storefront/WhatsappLogo/EnvelopeSimple/Plus/Package/Trash/Pencil/X,
//   left behind by the MEH-1355 business-tab removal. Inert, but they described
//   a page that no longer exists.
vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()), // an icon the screen gains later is the real one
  UserCircle: (props) => <span data-testid="icon-user" {...props} />,
  Lock: (props) => <span data-testid="icon-lock" {...props} />,
  EnvelopeSimple: (props) => <span data-testid="icon-envelope" {...props} />,
  Eye: (props) => <span data-testid="icon-eye" {...props} />,
  EyeSlash: (props) => <span data-testid="icon-eye-slash" {...props} />,
  Camera: (props) => <span data-testid="icon-camera" {...props} />,
  CheckCircle: (props) => <span data-testid="icon-check-circle" {...props} />,
}));

// Mock PasswordStrength so we don't pull its CSS bits.
// Settings no longer imports it post-MEH-306, but keeping the mock in
// case other parts of the page tree pick it up later.
vi.mock("@/components/PasswordStrength", () => ({
  default: () => <div data-testid="password-strength" />,
}));

// MEH-306: PasswordInput now owns /settings's new-password input. The
// real component fires a debounced /auth/check-password call on every
// keystroke; mocking it here keeps the unit test deterministic and
// removes the api.post requirement. The mock fires onValidityChange
// from a useEffect on `value` so the parent's submit-gate behaves
// like the real component (valid when value is non-empty).
//
// Named `MockPasswordInput` (capital M) so eslint-react-hooks
// recognises it as a component when it sees the useEffect call —
// rules-of-hooks requires a component or hook name.
vi.mock("@/components/PasswordInput", async () => {
  const React = await import("react");
  // MEH-1700 Phase 2: `id` is forwarded. The real component derives
  // `inputId = id || \`pw-${name}\`` and puts it on the input
  // (PasswordInput.jsx:74, :143), which is what associates /settings's
  // `<label htmlFor="pw-new">` (page.jsx:543) with a control. The mock used to
  // drop the prop, so the label pointed at nothing and any accessible-name
  // query for that field failed — a defect in the MOCK that reads exactly like
  // a missing label in the PAGE. Verified against the real component before
  // changing anything here; the page is correct.
  function MockPasswordInput({ id, name = "password", value, onChange, onValidityChange, ariaLabel }) {
    React.useEffect(() => {
      if (typeof onValidityChange === "function") {
        onValidityChange((value || "").length >= 12);
      }
    }, [value, onValidityChange]);
    return (
      <input
        id={id || `pw-${name}`}
        aria-label={ariaLabel}
        value={value}
        onChange={onChange}
        data-testid="password-input-mock"
      />
    );
  }
  return { default: MockPasswordInput };
});

// Mock validators — simple email check + the constant settings imports
// transitively through PasswordInput in non-mocked paths.
vi.mock("@/lib/validators", () => ({
  validateEmail: (e) => typeof e === "string" && /.+@.+\..+/.test(e),
  PASSWORD_MIN_LENGTH: 12,
  passwordRules: [
    { id: "len", label: "לפחות 12 תווים", check: (p) => (p || "").length >= 12 },
  ],
  passwordValid: (p) => (p || "").length >= 12,
}));

// Mock passwordMessages — settings imports firstFailureMessage in its
// catch block. The unit tests don't drive 422 paths so a no-op mock
// is sufficient.
// MEH-628: PasswordChangeCard calls useTranslations("auth.passwordValidation"),
// so the security-tab tests need a next-intl mock.
//
// MEH-1700 Phase 2 — the mock is NAMESPACED (`ns.key`), not bare (`key`), and
// that is load-bearing rather than stylistic. The security tab mounts three
// cards side by side and all three name their own title `heading`:
// PasswordChangeCard (`settings.security.password`, page.jsx:437),
// LogoutAllDevicesCard (`settings.security.logout_all`, :614) and
// DangerZoneCard (`settings.security.danger_zone`, :683). Under the bare form
// every one of them rendered the literal string "heading", so a query for the
// password card's title matched three elements and Testing Library threw on
// the ambiguity — a failure that reads like a missing element and is not one.
// The namespaced form is also the repo's own convention (AccountSheet.test.jsx:7-9).
// Its own test: DisplaySettings.test.jsx.
vi.mock("@/components/DisplaySettingsCard", () => ({ default: () => null }));
vi.mock("next-intl", () => ({
  // The provider's name is shown too: which one the page passes is the point.
  useTranslations: (ns) => (key, vars) => `${ns ? `${ns}.` : ""}${key}${vars?.provider ? `(${vars.provider})` : ""}`,
}));

// MEH-628: lib now requires a translator `t` as second arg; mock accepts
// (failures, t) / (key, t) and returns a passthrough string regardless.
vi.mock("@/lib/password-messages", () => ({
  firstFailureMessage: (_failures, _t) => "test-failure",
  failureMessage: (_key, _t) => "test-failure",
}));

const consumer = {
  id: "u1",
  email: "dana@example.com",
  name: "דנה כהן",
  role: "consumer",
  producer_id: null,
  is_oauth: false,
};

const oauthUser = { ...consumer, is_oauth: true, oauth_provider: "google" }; // the fields /auth/me sends (UserOut)

// MEH-1700 Phase 2 — the strings the namespaced mock above produces, named
// once. Each is `<namespace>.<key>` for a translator the page actually calls,
// so a namespace rename in page.jsx reds this suite instead of silently
// re-pointing it at a string nothing renders.
const NS_COMMON = "settings.common"; //            page.jsx:73
const NS_PROFILE = "settings.profile"; //          page.jsx:187
const NS_PASSWORD = "settings.security.password"; // page.jsx:437
const NS_DANGER = "settings.security.danger_zone"; // page.jsx:683
const NS_RESET = "auth.passwordRecovery.reset"; //   page.jsx:435
const TAB_PROFILE = `${NS_COMMON}.tab_profile`;
const TAB_SECURITY = `${NS_COMMON}.tab_security`;
const TAB_EMAILS = `${NS_COMMON}.tab_emails`;
const SAVE_CTA = `${NS_COMMON}.save_cta`;

const producerUser = {
  ...consumer,
  id: "u2",
  email: "havat@example.com",
  name: "בעלת חוות השקמה",
  role: "producer",
  producer_id: "p1",
};

/**
 * MEH-1700 Phase 2 — restored 2026-08-04, after `describe.skip` since
 * 2026-06-05 (`756a5463`, 59 days). The skip's stated reason was accurate:
 * MEH-475 moved this page to next-intl and the assertions still named the
 * pre-i18n Hebrew literals. It was "tracked as a follow-up" that never came,
 * which is the pattern MEH-1700 exists to end — a skipped suite reports
 * nothing, so nobody learns it has stopped covering anything.
 *
 * Restoring it took two things, and the second is the finding worth reading:
 *
 * 1. The namespaced translator mock above, so the three `heading` keys on the
 *    security tab stop colliding.
 * 2. TWO cases turned out to be stale SPECS, not stale labels — they asserted
 *    behaviour this page no longer has. Relabelling them would have made a
 *    green test out of a false claim:
 *      - "logout button calls logout + routes home" — REMOVED. This page has
 *        no plain logout control and never calls `logout` or `router.push("/")`.
 *        What it has is LogoutAllDevicesCard (page.jsx:611), a different
 *        action (`logoutAllDevices`) with its own confirm step. The plain
 *        logout lives on the nav surfaces and is covered there:
 *        AccountSheet.test.jsx, Header.test.jsx, BottomNav.test.jsx. Nothing
 *        was lost by deleting it here; keeping it would have meant asserting a
 *        control that does not exist on the subject under test.
 *      - "delete-account requires 'מחק' confirm" — REWRITTEN. The gate is no
 *        longer a magic word. DangerZoneCard requires the owner to type their
 *        OWN EMAIL and compares case-insensitively after trim
 *        (page.jsx:689 `emailMatch`), gating submit at :763. The old test
 *        typed into `getByPlaceholderText("מחק")`, an input that is gone.
 *
 * The other eight cases were genuine label staleness and are re-pointed at the
 * keys the page renders. No production behaviour was changed by this file.
 */
// The password card is a closed row until its button is tapped (23/12).
const openPasswordForm = () => fireEvent.click(screen.getByRole("button", { name: `${NS_PASSWORD}.heading` }));
const currentField = () => screen.queryByLabelText(new RegExp(`${NS_PASSWORD}.current_label`));
const newField = () => screen.queryByLabelText(`${NS_RESET}.password_aria`);
const confirmField = () => screen.queryByLabelText(new RegExp(`${NS_PASSWORD}.confirm_label`));
const fillPasswordForm = () => {
  fireEvent.change(currentField(), { target: { value: "old-pass" } });
  fireEvent.change(newField(), { target: { value: "new-pass-123" } });
  fireEvent.change(confirmField(), { target: { value: "new-pass-123" } });
};

describe("SettingsPage", () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockReplace.mockClear();
    mockUpdateProfile.mockClear();
    mockChangePassword.mockClear();
    mockLogout.mockClear();
    mockDeleteAccount.mockClear();
    paramsRef.current = new URLSearchParams("");
    userRef.current = consumer;
  });

  it("MEH-2982: a guest is sent to /login with a redirect back to /settings", () => {
    userRef.current = null;
    window.history.pushState({}, "", "/en/settings?tab=security");
    render(<SettingsPage />);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      "/en/login?redirect=%2Fen%2Fsettings%3Ftab%3Dsecurity",
    );
    window.history.pushState({}, "", "/");
  });

  // MEH-1355: the business tab was removed — producers and consumers now see
  // the same three tabs (profile, emails, security; MEH-4821). The status/support surface moved to
  // /producer/dashboard (ProducerStatusBanners.test.jsx).
  it("renders exactly three tabs (profile, emails, security) for consumers and producers", () => {
    userRef.current = consumer;
    const { rerender } = render(<SettingsPage />);
    expect(screen.getByRole("tab", { name: TAB_PROFILE })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: TAB_SECURITY })).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(3);

    userRef.current = producerUser;
    rerender(<SettingsPage />);
    // The point of the case: a producer sees the SAME three tabs, so assert the
    // full set rather than only the absence of the retired "העסק שלי" one. An
    // absence assertion alone would also pass if the tab bar rendered nothing.
    expect(screen.getAllByRole("tab").map((el) => el.textContent)).toEqual([
      TAB_PROFILE,
      TAB_EMAILS,
      TAB_SECURITY,
    ]);
  });

  it("defaults to the profile tab", () => {
    render(<SettingsPage />);
    expect(screen.getByRole("tab", { name: TAB_PROFILE })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: TAB_SECURITY })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByLabelText(`${NS_PROFILE}.field_name_label *`)).toBeInTheDocument();
  });

  it("respects ?tab=security in the URL", () => {
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    expect(screen.getByRole("tab", { name: TAB_SECURITY })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Must-not-fire half: a tab bar that marked everything selected would pass
    // the line above. This is what makes the pair a test rather than a probe.
    expect(screen.getByRole("tab", { name: TAB_PROFILE })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  // ----- Profile tab -----

  // MEH-4856: a photo could be replaced but not removed.
  it("profile: no photo, no «remove photo» button, and the hint says «add»", () => {
    render(<SettingsPage />);
    expect(screen.queryByTestId("avatar-remove")).toBeNull();
    expect(screen.getByText(`${NS_PROFILE}.avatar_hint_none`)).toBeInTheDocument();
  });

  it("profile: removing the photo asks first, then sends null and says so", async () => {
    userRef.current = { ...consumer, avatar_url: "https://res.cloudinary.com/x/image/upload/a.jpg" };
    render(<SettingsPage />);
    fireEvent.click(screen.getByTestId("avatar-remove"));
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("avatar-remove-yes"));
    expect(await screen.findByText(`${NS_PROFILE}.avatar_removed_msg`)).toBeInTheDocument();
    expect(mockUpdateProfile).toHaveBeenCalledExactlyOnceWith({ avatar_url: null });
  });

  // Both write the same stored file: an upload that ran inside a removal was lost.
  it("profile: no new photo can be picked while the removal runs", async () => {
    userRef.current = { ...consumer, avatar_url: "https://res.cloudinary.com/x/image/upload/a.jpg" };
    let finish;
    mockUpdateProfile.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(<SettingsPage />);
    const picker = screen.getByTestId("avatar-upload");
    fireEvent.click(screen.getByTestId("avatar-remove"));
    fireEvent.click(screen.getByTestId("avatar-remove-yes"));
    expect(picker).toBeDisabled();
    finish({});
    await waitFor(() => expect(picker).toBeEnabled());
  });

  it("profile: cancel keeps the photo and sends nothing", () => {
    userRef.current = { ...consumer, avatar_url: "https://res.cloudinary.com/x/image/upload/a.jpg" };
    render(<SettingsPage />);
    const press = (button) => { button.focus(); fireEvent.click(button); };
    press(screen.getByTestId("avatar-remove"));
    const cancel = screen.getByRole("button", { name: "common.back" });
    expect(cancel).toHaveFocus();
    press(cancel);
    expect(screen.getByTestId("avatar-remove")).toHaveFocus();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("profile: a failed removal says so under the photo and can be tried again", async () => {
    userRef.current = { ...consumer, avatar_url: "https://res.cloudinary.com/x/image/upload/a.jpg" };
    mockUpdateProfile.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    render(<SettingsPage />);
    fireEvent.click(screen.getByTestId("avatar-remove"));
    fireEvent.click(screen.getByTestId("avatar-remove-yes"));
    expect(await screen.findByTestId("avatar-remove")).toBeInTheDocument();
    expect(screen.queryByText(`${NS_PROFILE}.avatar_removed_msg`)).toBeNull();
    expect(screen.getByRole("alert")).not.toBeEmptyDOMElement();
  });

  it("profile: save is disabled until form is dirty + valid", () => {
    render(<SettingsPage />);
    const save = screen.getByRole("button", { name: SAVE_CTA });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(`${NS_PROFILE}.field_name_label *`), {
      target: { value: "דנה שלום" },
    });
    expect(save).not.toBeDisabled();
  });

  it("profile: save calls updateProfile with only changed fields", async () => {
    render(<SettingsPage />);
    fireEvent.change(screen.getByLabelText(`${NS_PROFILE}.field_name_label *`), {
      target: { value: "דנה שלום" },
    });
    fireEvent.click(screen.getByRole("button", { name: SAVE_CTA }));
    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({ name: "דנה שלום" });
    });
  });

  // MEH-4467: the answer to the photo stands by the photo, not at the end of
  // the form, where a phone does not show it.
  it("profile: a photo that failed says so next to the photo, outside the form", async () => {
    api.post.mockRejectedValueOnce({ response: { status: 500 } });
    const { container } = render(<SettingsPage />);
    fireEvent.change(container.querySelector("#avatar-upload"), {
      target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
    });
    const said = await screen.findByRole("alert");
    expect(said.textContent).not.toBe("");
    expect(said.closest("form")).toBeNull();
    expect(said.parentElement).toHaveTextContent(`${NS_PROFILE}.avatar_hint`);
  });

  // ----- Security tab -----

  // This pair is deliberately symmetric and neither half stands alone. A card
  // that ALWAYS hid the password form would pass the first and fail the second;
  // one that always showed it fails the first. Only both together pin the
  // `isOAuth` branch (page.jsx:429-430, :494).
  it("security: password card is HIDDEN for OAuth users", () => {
    userRef.current = oauthUser;
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    expect(screen.queryByText(`${NS_PASSWORD}.heading`)).not.toBeInTheDocument();
    expect(screen.getByText(`${NS_PASSWORD}.oauth_heading`)).toBeInTheDocument();
  });

  it.each([["google", "Google"], ["apple", "Apple"], [null, `${NS_PROFILE}.email_oauth_provider_fallback`]])(
    "an outside account (%s) is called by its name, on both tabs", (oauth_provider, name) => {
      userRef.current = { ...oauthUser, oauth_provider };
      const { unmount } = render(<SettingsPage />);
      expect(screen.getByText(`${NS_PROFILE}.email_oauth_hint(${name})`)).toBeInTheDocument();
      unmount();
      paramsRef.current = new URLSearchParams("tab=security");
      render(<SettingsPage />);
      expect(screen.getByText(`${NS_PASSWORD}.oauth_body(${name})`)).toBeInTheDocument();
    },
  );

  it("security: password card is a closed row for password users, the form opens on a tap", () => {
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    expect(screen.getByRole("heading", { name: `${NS_PASSWORD}.oauth_heading` })).toBeInTheDocument();
    expect(screen.queryByText(`${NS_PASSWORD}.oauth_body`)).not.toBeInTheDocument();
    expect(currentField()).not.toBeInTheDocument();
    expect(screen.queryByText(`${NS_PASSWORD}.forgot_link`)).not.toBeInTheDocument();

    openPasswordForm();
    expect(currentField()).toHaveFocus();
    expect(newField()).toBeInTheDocument();
    expect(confirmField()).toBeInTheDocument();
    expect(screen.getByText(`${NS_PASSWORD}.forgot_link`)).toBeInTheDocument();
  });

  it("security: cancel closes the password form, drops what was typed and returns focus", () => {
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    openPasswordForm();
    fireEvent.change(currentField(), { target: { value: "old-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "settings.security.common.cancel" }));
    expect(currentField()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `${NS_PASSWORD}.heading` })).toHaveFocus();
    openPasswordForm();
    expect(currentField()).toHaveValue("");
  });

  it("security: a refused password change keeps the form open with the error", async () => {
    api.patch.mockRejectedValueOnce({ response: { status: 400, data: { detail: "הסיסמה הנוכחית שגויה" } } });
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    openPasswordForm();
    fillPasswordForm();
    fireEvent.click(screen.getByRole("button", { name: `${NS_PASSWORD}.submit_cta` }));
    expect(await screen.findByText("הסיסמה הנוכחית שגויה")).toBeInTheDocument();
    expect(currentField()).toHaveValue("old-pass");
    expect(screen.queryByText(`${NS_PASSWORD}.save_toast`)).not.toBeInTheDocument();
  });

  // MEH-1700 Phase 2 — the THIRD stale spec, and the least visible of them.
  // This case asserted `changePassword(current, next)` from auth-context.
  // PasswordChangeCard does not call it and does not even destructure it
  // (page.jsx:454-461): it PATCHes /users/me/password directly, with snake_case
  // keys. Asserting the auth-context helper here would have been green only
  // because the helper still exists — it has zero callers in the whole app
  // (`lib/auth-context.js:185`, exported at :221), so the old assertion could
  // never have failed for the right reason. Assert the request the page
  // actually issues, including the exact payload shape the backend reads.
  it("security: change-password PATCHes /users/me/password and clears the form", async () => {
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    openPasswordForm();
    fireEvent.change(screen.getByLabelText(new RegExp(`${NS_PASSWORD}.current_label`)), {
      target: { value: "old-pass" },
    });
    // The new-password field is a PasswordInput; its marker asterisk is an
    // aria-hidden span (MEH-2015), so the accessible name is the bare key —
    // the exact-match query below resolves the labelled control unambiguously.
    fireEvent.change(screen.getByLabelText(`${NS_RESET}.password_aria`), {
      target: { value: "new-pass-123" },
    });
    fireEvent.change(screen.getByLabelText(new RegExp(`${NS_PASSWORD}.confirm_label`)), {
      target: { value: "new-pass-123" },
    });
    const submit = screen.getByRole("button", { name: `${NS_PASSWORD}.submit_cta` });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/users/me/password", {
        current_password: "old-pass",
        new_password: "new-pass-123",
      }),
    );

    // Saved: the row closes, says so, and the next opening starts empty.
    expect(await screen.findByText(`${NS_PASSWORD}.save_toast`)).toBeInTheDocument();
    expect(currentField()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: `${NS_PASSWORD}.heading` })).toHaveFocus();
    openPasswordForm();
    expect(currentField()).toHaveValue("");
    expect(newField()).toHaveValue("");
    expect(confirmField()).toHaveValue("");
  });

  // NOTE — the "logout button calls logout + routes home" case that sat here
  // was REMOVED, not relabelled. See the block comment above `describe`: this
  // page has no plain logout control, so the case asserted a control that does
  // not exist on its own subject. The behaviour is covered where it lives —
  // AccountSheet.test.jsx / Header.test.jsx / BottomNav.test.jsx.

  it("security: delete-account stays gated until the owner's own email is typed", async () => {
    paramsRef.current = new URLSearchParams("tab=security");
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: `${NS_DANGER}.delete_cta` }));

    const confirmBtn = screen.getByRole("button", { name: `${NS_DANGER}.submit_cta` });
    const emailField = screen.getByLabelText(`${NS_DANGER}.confirm_email_label`, { exact: false });
    expect(confirmBtn).toBeDisabled();

    // MUST-NOT-FIRE. The old test went straight from empty to the correct
    // value, so an implementation that enabled submit on ANY non-empty input
    // would have passed it — and that is the whole failure this gate exists to
    // prevent. A wrong address must leave the button disabled.
    fireEvent.change(emailField, { target: { value: "someone-else@example.com" } });
    expect(confirmBtn).toBeDisabled();

    // Case-insensitive, trimmed (page.jsx:689) — assert the real contract, not
    // a byte-identical echo, or a future `.trim()` removal would go unnoticed.
    fireEvent.change(emailField, { target: { value: `  ${consumer.email.toUpperCase()}  ` } });
    // MEH-3248 (D15): the right email alone no longer arms it — the server
    // also wants the password, so the button waits for one.
    expect(confirmBtn).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/password/i, { selector: "input" }), { target: { value: "example-pass-123" } });
    expect(confirmBtn).not.toBeDisabled();

    fireEvent.click(confirmBtn);
    await waitFor(() => expect(mockDeleteAccount).toHaveBeenCalledWith({ password: "example-pass-123" }));
  });

  // MEH-1355: the "business" tab was removed — its status/support surface is
  // now the canonical /producer/dashboard (covered by ProducerStatusBanners.test.jsx).
  // The old `business:` test (stats grid, ?tab=business) was deleted with it.
});

describe("Changing the email from inside the profile form", () => {
  it("shows the address as text: a locked box with a button under it read as two fields", () => {
    paramsRef.current = new URLSearchParams("");
    userRef.current = { id: "u1", name: "דנה", email: "dana@example.com", role: "consumer", is_oauth: false };
    render(<SettingsPage />);
    expect(screen.getByTestId("profile-email")).toHaveTextContent("dana@example.com");
    expect(screen.queryByDisplayValue("dana@example.com")).not.toBeInTheDocument();
  });

  it("shows one filled button: the profile's save waits while the address form is open", () => {
    paramsRef.current = new URLSearchParams("");
    userRef.current = { id: "u1", name: "דנה", email: "dana@example.com", role: "consumer", is_oauth: false };
    render(<SettingsPage />);
    const profileSave = () => screen.queryAllByRole("button", { name: /save_cta$/ });
    expect(profileSave()).toHaveLength(1);
    fireEvent.click(within(screen.getByTestId("email-change")).getByRole("button"));
    expect(profileSave()).toHaveLength(0);
    // Something else was changed too: its save comes back, not to lose the change.
    fireEvent.change(screen.getByDisplayValue("דנה"), { target: { value: "דנה כהן" } });
    expect(profileSave()).toHaveLength(1);
  });

  it("sends only the email change: a form in a form reloads the page in a real browser and sends nothing", async () => {
    paramsRef.current = new URLSearchParams("");
    userRef.current = { id: "u1", name: "דנה", email: "dana@example.com", role: "consumer", is_oauth: false };
    mockUpdateProfile.mockClear();
    render(<SettingsPage />);
    const box = () => within(screen.getByTestId("email-change"));
    fireEvent.click(box().getByRole("button"));
    expect(document.querySelector("form form")).toBeNull();

    // Each field belongs to the form «save» sends, not to the profile form around it.
    const email = box().getByRole("textbox");
    const password = box().getByLabelText(/current_label/, { selector: "input" });
    const save = box().getByRole("button", { name: /\.save$/ });
    const own = save.getAttribute("form");
    expect(own).toBeTruthy();
    expect(email).toHaveAttribute("form", own);
    expect(password).toHaveAttribute("form", own);

    fireEvent.change(email, { target: { value: "new@example.com" } });
    fireEvent.change(password, { target: { value: "Shkedim-9" } });
    fireEvent.click(save);
    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalledTimes(1));
    expect(mockUpdateProfile).toHaveBeenCalledWith({ email: "new@example.com", current_password: "Shkedim-9" });
  });
});
