import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import LoginClient from "@/app/[locale]/login/LoginClient";

/**
 * MEH-3816 design sweep (21/12): after a refused login, /login showed a green
 * «✓ תקין» under both fields next to the red «מייל או סיסמה שגויים». The tick
 * only means the format is fine, but next to the error it reads as «the
 * password is right». The form-level error now hides both ticks.
 *
 * Discrimination (MEH-1619): before the fix the last two expectations fail
 * (both `valid` lines render); the first expectation is the control that the
 * ticks exist before the submit.
 */

const login = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ login }),
  PasskeyStepRequired: class PasskeyStepRequired extends Error {},
}));
vi.mock("@/lib/env", () => ({
  env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "", NEXT_PUBLIC_APPLE_CLIENT_ID: "" },
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
}));
vi.mock("next/link", () => ({ default: ({ children }) => children }));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsClockwise: () => null,
  CalendarPlus: () => null,
  Copy: () => null,
  DownloadSimple: () => null,
  PencilSimple: () => null,
  Plus: () => null,
  Printer: () => null,
  ShareNetwork: () => null,
  Trash: () => null,
  ArrowLeft: () => <span />,
  Check: () => <span />,
  CaretDown: () => <span />,
  ArrowRight: () => null,
  EnvelopeSimple: () => null,
  Eye: () => null,
  EyeSlash: () => null,
  Lock: () => null,
}));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => null }));

describe("MEH-3816 — a refused login shows no «valid» tick", () => {
  it("hides both ticks once the server refuses the login", async () => {
    login.mockRejectedValueOnce({ response: { data: { detail: "מייל או סיסמה שגויים" } } });
    render(<LoginClient />);
    const email = screen.getByTestId("login-email");
    const pw = screen.getByTestId("login-password");
    fireEvent.change(email, { target: { value: "a@example.com" } });
    fireEvent.blur(email);
    fireEvent.change(pw, { target: { value: "wrong-password" } });
    fireEvent.blur(pw);

    expect(screen.getAllByText("valid")).toHaveLength(1); // the password; an email has no tick (MEH-4821)

    fireEvent.click(screen.getByTestId("login-submit"));

    expect(await screen.findByTestId("login-error")).toBeInTheDocument();
    expect(screen.queryByText("valid")).toBeNull();
  });
});
