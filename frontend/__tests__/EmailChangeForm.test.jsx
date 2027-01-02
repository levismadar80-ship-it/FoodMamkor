/**
 * Refs MEH-4259 — settings › change your own email (Sapir 09/12, decision card).
 * States: closed (one button), opened by the button, opened by #email-change
 * (the bounce banner's link), sent (email + current password), waiting for the
 * link in the new address (from the account, so it survives a reload), refused
 * (the server's Hebrew detail).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import EmailChangeForm from "@/components/EmailChangeForm";

const updateProfile = vi.fn();
let user = {};
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user, updateProfile }) }));

const T = he.settings.profile.email_change;
const PW = he.settings.security.password;

const wrap = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EmailChangeForm />
    </NextIntlClientProvider>,
  );

const fill = (email, password) => {
  fireEvent.change(screen.getByLabelText(new RegExp(T.new_label)), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(new RegExp(`^${PW.current_label}`), { selector: "input" }), { target: { value: password } });
};

describe("EmailChangeForm", () => {
  beforeEach(() => { updateProfile.mockReset(); user = { email: "old@example.com" }; });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("starts closed with one button, and the button opens the form", () => {
    wrap();
    expect(screen.queryByLabelText(new RegExp(T.new_label))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: T.open }));
    expect(screen.getByLabelText(new RegExp(T.new_label))).toBeTruthy();
  });

  it("opens by itself when reached through #email-change", () => {
    window.history.replaceState(null, "", "/settings#email-change");
    wrap();
    const field = screen.getByLabelText(new RegExp(T.new_label));
    // The banner's link lands on the field itself, not only on an open form.
    expect(document.activeElement).toBe(field);
  });

  it("keeps the page still after a tap, and scrolls only for the link from another page", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    scroll.mockClear();
    const { unmount } = wrap();
    fireEvent.click(screen.getByRole("button", { name: T.open }));
    expect(scroll).not.toHaveBeenCalled();
    unmount();
    window.history.replaceState(null, "", "/settings#email-change");
    wrap();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("sends the new address with the current password and says where the link went", async () => {
    updateProfile.mockImplementation(async () => {
      user = { email: "old@example.com", pending_email: "new@example.com" };
      return user;
    });
    window.history.replaceState(null, "", "/settings#email-change");
    wrap();
    fill(" new@example.com ", "secret-pass");
    fireEvent.click(screen.getByRole("button", { name: T.save }));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({ email: "new@example.com", current_password: "secret-pass" }),
    );
    expect(await screen.findByText(T.sent.replace("{email}", "new@example.com"))).toBeTruthy();
    expect(screen.queryByLabelText(new RegExp(T.new_label))).toBeNull();
  });

  it("shows the waiting address after a reload, and nothing when none waits", () => {
    const { unmount } = wrap();
    expect(document.body.textContent).not.toContain("@");
    unmount();
    user = { email: "old@example.com", pending_email: "new@example.com" };
    wrap();
    expect(screen.getByText(T.sent.replace("{email}", "new@example.com"))).toBeTruthy();
  });

  it("shows the server's message when the change is refused", async () => {
    const refused = { response: { status: 409, data: { detail: { code: "email_taken", message: "המייל כבר בשימוש", params: {} } } } };
    updateProfile.mockImplementation(async () => {
      throw refused;
    });
    window.history.replaceState(null, "", "/settings#email-change");
    wrap();
    fill("taken@example.com", "secret-pass");
    fireEvent.click(screen.getByRole("button", { name: T.save }));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("המייל כבר בשימוש")).toBeTruthy();
  });
});
