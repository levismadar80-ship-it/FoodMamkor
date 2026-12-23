/**
 * /login and /register are kept alive after the visitor leaves them
 * (cacheComponents, React Activity). On a shared device, whoever opened /login
 * after a sign-out found the last person's email and password still filled in
 * (measured on production, 23/12). Signing in and leaving empties the form; a
 * half-filled form nobody signed in from keeps what was typed.
 */
import { Activity } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import LoginClient from "@/app/[locale]/login/LoginClient";
import RegisterClient from "@/app/[locale]/register/RegisterClient";

const auth = vi.hoisted(() => ({ user: null, loading: false, login: null, register: null }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => auth,
  PasskeyStepRequired: class extends Error {},
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/",
}));
vi.mock("next-intl", () => ({
  useTranslations: () => {
    const t = (key) => key;
    t.rich = t;
    return t;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/PasswordInput", () => ({
  default: ({ value, onChange }) => (
    <input data-testid="register-password" value={value} onChange={onChange} />
  ),
}));

const PAGES = [
  { name: "/login", Page: LoginClient, email: "#login-email", password: "#login-password" },
  {
    name: "/register",
    Page: RegisterClient,
    email: "#register-email",
    password: '[data-testid="register-password"]',
  },
];

describe("a sign-in page forgets who signed in", () => {
  beforeEach(() => Object.assign(auth, { user: null, login: vi.fn(), register: vi.fn() }));

  const el = (selector) => document.querySelector(selector);
  const values = ({ email, password }) => [el(email).value, el(password).value];
  const TYPED = ["dana@example.com", "SecretPass1!"];
  /** Fills the page, and returns a function that draws it again. */
  const fill = (entry) => {
    const { Page } = entry;
    const page = (mode) => <Activity mode={mode}><Page key="p" /></Activity>;
    const view = render(page("visible"));
    fireEvent.change(el(entry.email), { target: { value: TYPED[0] } });
    fireEvent.change(el(entry.password), { target: { value: TYPED[1] } });
    expect(values(entry)).toEqual(TYPED);
    return (mode) => view.rerender(page(mode));
  };

  it.each(PAGES)("$name: signed in, left, signed out, opened again: empty", (entry) => {
    const draw = fill(entry);
    auth.user = { id: 7, role: "user" };
    draw("visible");
    draw("hidden");
    auth.user = null;
    draw("visible");
    expect(values(entry)).toEqual(["", ""]);
  });

  it.each(PAGES)("$name: left without signing in, what was typed is still there", (entry) => {
    const draw = fill(entry);
    draw("hidden");
    draw("visible");
    expect(values(entry)).toEqual(TYPED);
  });

  it("/login: a password shown with the eye is hidden again for the next person", () => {
    const entry = PAGES[0];
    const draw = fill(entry);
    fireEvent.click(screen.getByRole("button", { name: /show_password|password_show|show/ }));
    expect(el(entry.password).type).toBe("text");
    auth.user = { id: 7, role: "user" };
    draw("visible");
    draw("hidden");
    auth.user = null;
    draw("visible");
    expect(el(entry.password).type).toBe("password");
  });

  it("/login: a refused sign-in keeps the form and its message", async () => {
    const entry = PAGES[0];
    auth.login = vi.fn().mockRejectedValue(new Error("401"));
    const draw = fill(entry);
    fireEvent.submit(el(entry.email).form);
    await waitFor(() => expect(auth.login).toHaveBeenCalled());
    expect(await screen.findByText("generic")).toBeVisible();
    draw("hidden");
    draw("visible");
    expect(values(entry)).toEqual(TYPED);
  });
});
