import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RegisterClient from "@/app/[locale]/register/RegisterClient";

/**
 * Skills sweep 24/12 (04#2-4, 03#10). A person who arrives from the claim page
 * keeps the way back through «כניסה», and is not sent to open a second
 * business; every form error sits on its own field.
 */
const paramsRef = { current: new URLSearchParams("") };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => paramsRef.current,
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ register: vi.fn().mockResolvedValue({}) }) }));
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "", NEXT_PUBLIC_APPLE_CLIENT_ID: "" } }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn().mockResolvedValue({ data: {} }) } }));

const V = "auth.register.consumer.validation";
const loginHref = () => screen.getByTestId("register-login-link").getAttribute("href");
const submit = () => fireEvent.click(screen.getByTestId("register-submit"));
const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

beforeEach(() => {
  paramsRef.current = new URLSearchParams("");
});

describe("/register from the claim page", () => {
  it("«כניסה» carries the redirect, and the business-signup line is not offered", () => {
    paramsRef.current = new URLSearchParams("redirect=%2Fclaim");
    render(<RegisterClient />);
    expect(loginHref()).toBe("/login?redirect=%2Fclaim");
    expect(screen.queryByTestId("register-producer-choice")).toBeNull();
  });

  it("any other redirect travels to /login too, and the business line stays", () => {
    paramsRef.current = new URLSearchParams("redirect=%2Ffavorites");
    render(<RegisterClient />);
    expect(loginHref()).toBe("/login?redirect=%2Ffavorites");
    expect(screen.getByTestId("register-producer-choice")).toBeInTheDocument();
  });

  it.each(["", "redirect=https%3A%2F%2Fevil.example"])("plain /login for %j", (query) => {
    paramsRef.current = new URLSearchParams(query);
    render(<RegisterClient />);
    expect(loginHref()).toBe("/login");
  });
});

describe("/register errors sit on their fields", () => {
  it("an empty submit marks all four fields and focuses the name", () => {
    render(<RegisterClient />);
    submit();
    for (const id of ["register-name", "register-email", "register-password", "register-terms"]) {
      expect(screen.getByTestId(id)).toHaveAttribute("aria-invalid", "true");
    }
    expect(screen.getByTestId("register-name")).toHaveFocus();
    expect(screen.getByTestId("register-name")).toHaveAccessibleDescription(`${V}.name_required`);
    expect(screen.getByTestId("register-password")).toHaveAccessibleDescription(`${V}.password_min`);
    expect(screen.getByTestId("register-terms")).toHaveAccessibleDescription(
      "auth.register.producer.validation.terms_required",
    );
  });

  it("the form-level copy is for screen readers only; the field shows it", () => {
    render(<RegisterClient />);
    submit();
    expect(screen.getByTestId("register-error")).toHaveClass("sr-only");
    expect(screen.getByTestId("register-name")).toHaveAccessibleDescription(`${V}.name_required`);
  });

  it.each(["short", "eleven-char ", "              "])("a refused password %j says why, under the field", (password) => {
    render(<RegisterClient />);
    type("register-name", "דנה");
    type("register-email", "dana@example.com");
    type("register-password", password);
    submit();
    expect(screen.getByTestId("register-password")).toHaveAccessibleDescription(`${V}.password_min`);
  });

  it("the consent message leaves once the box is ticked", () => {
    render(<RegisterClient />);
    type("register-name", "דנה");
    type("register-email", "dana@example.com");
    type("register-password", "a-long-enough-password");
    submit();
    const terms = screen.getByTestId("register-terms");
    expect(terms).toHaveFocus();
    fireEvent.click(terms);
    expect(terms).not.toHaveAttribute("aria-invalid");
    expect(terms).not.toHaveAccessibleDescription();
  });
});
