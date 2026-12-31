import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RegisterClient from "@/app/[locale]/register/RegisterClient";

/**
 * Design sweep 21/12, finding 57 — an empty /register submit.
 * Before: «שם מלא הוא שדה חובה» printed twice (inline and form-level) and the
 * empty email was not marked. After: each message once, both fields marked.
 * Mocks mirror RegisterSuccessAffordance.test.jsx.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ register: vi.fn().mockResolvedValue({}) }),
}));
vi.mock("@/lib/env", () => ({
  env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "", NEXT_PUBLIC_APPLE_CLIENT_ID: "" },
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return {
    Link: ({ href, ...props }) => <NextLink href={typeof href === "string" ? href : "#"} {...props} prefetch={false} />,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    usePathname: () => "/",
  };
});
vi.mock("@phosphor-icons/react", () => ({
  EnvelopeSimple: () => null,
  Leaf: () => null,
  Check: () => <span data-testid="success-check" />,
}));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => null }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn().mockResolvedValue({}) } }));
vi.mock("@/lib/password-messages", () => ({ firstFailureMessage: () => "" }));
vi.mock("@/lib/validators", () => ({
  validateEmail: (value) =>
    typeof value === "string" && value.includes("@") && value.includes("."),
  PASSWORD_MIN_LENGTH: 12,
}));
vi.mock("@/components/PasswordInput", () => ({
  default: ({ ariaLabel, value, onChange }) => (
    <input aria-label={ariaLabel} value={value || ""} onChange={onChange} data-testid="pw" />
  ),
}));

const NAME_REQUIRED = "auth.register.consumer.validation.name_required";
const EMAIL_INVALID = "auth.register.consumer.validation.email_invalid";

describe("/register empty submit (finding 57)", () => {
  it("marks name and email, and prints each message once", () => {
    render(<RegisterClient />);
    fireEvent.click(screen.getByTestId("register-submit"));
    // Printed once: the form-level copy is sr-only, for the announcement.
    const printed = (text) => screen.getAllByText(text).filter((el) => !el.classList.contains("sr-only"));
    expect(printed(NAME_REQUIRED)).toHaveLength(1);
    expect(printed(EMAIL_INVALID)).toHaveLength(1);
    expect(screen.getByTestId("register-name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("register-email")).toHaveAttribute("aria-invalid", "true");
  });
});
