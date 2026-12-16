import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import RegisterClient from "@/app/[locale]/register/RegisterClient";

// MEH-1943: the backend moves every HTTPException `detail` from a Hebrew string
// to {code, message, params}. These sites showed `detail` only when it was a
// string, so an object detail silently became the generic fallback. Each case
// sends the object shape and asserts the person sees its `message`; the string
// control keeps the old behaviour pinned. Against the old
// `typeof detail === "string" ? detail : fallback` code the object cases fail.

const apiMock = vi.hoisted(() => ({
  get: vi.fn((url) =>
    Promise.resolve({
      data:
        url === "/admin/categories"
          ? [{ id: 7, name: "חלב וגבינות", emoji: null, producer_count: 3 }]
          : [],
    }),
  ),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(() => Promise.resolve({})),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

const registerMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ register: registerMock }) }));

vi.mock("next-intl", () => ({
  useTranslations: (scope) => {
    const t = (key) => (scope ? `${scope}.${key}` : key);
    t.rich = (key) => key;
    return t;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/lib/env", () => ({
  env: { NEXT_PUBLIC_GOOGLE_CLIENT_ID: "", NEXT_PUBLIC_APPLE_CLIENT_ID: "" },
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@phosphor-icons/react", () => ({ EnvelopeSimple: () => null, Leaf: () => null }));
vi.mock("@/components/ButtonSpinner", () => ({ default: () => null }));
vi.mock("@/components/GoogleAuthButton", () => ({ default: () => null }));
vi.mock("@/components/AppleAuthButton", () => ({ default: () => null }));
vi.mock("@/lib/password-messages", () => ({ firstFailureMessage: () => "policy" }));
vi.mock("@/lib/validators", () => ({
  validateEmail: (v) => typeof v === "string" && v.includes("@") && v.includes("."),
  PASSWORD_MIN_LENGTH: 12,
}));
vi.mock("@/components/PasswordInput", async () => {
  const React = await import("react");
  return {
    default: ({ ariaLabel, value, onChange, onValidityChange }) =>
      React.createElement("input", {
        "aria-label": ariaLabel,
        value: value || "",
        onChange: (e) => {
          onChange(e);
          onValidityChange?.(e.target.value.length >= 12);
        },
        "data-testid": "pw",
      }),
  };
});

const rejectWith = (detail) =>
  Object.assign(new Error("4xx"), { response: { status: 422, data: { detail } } });

describe("object-shaped detail reaches the person (MEH-1943)", () => {
  beforeEach(() => {
    apiMock.put.mockReset();
    registerMock.mockReset();
    toastMock.error.mockClear();
  });

  const renameCategory = async () => {
    render(<AdminContentPage />);
    const input = await screen.findByDisplayValue("חלב וגבינות");
    fireEvent.change(input, { target: { value: "שם חדש" } });
    fireEvent.click(screen.getByText("admin.content.categories.save"));
  };

  it("admin category rename: {code,message} detail is toasted, not the generic key", async () => {
    apiMock.put.mockRejectedValueOnce(rejectWith({ code: "x", message: "גיבוי" }));
    await renameCategory();
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("גיבוי"));
  });

  it("admin category rename: string detail still shown as is (control)", async () => {
    apiMock.put.mockRejectedValueOnce(rejectWith("קטגוריה בשם זה כבר קיימת"));
    await renameCategory();
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("קטגוריה בשם זה כבר קיימת"));
  });

  const submitRegister = () => {
    render(<RegisterClient />);
    fireEvent.change(screen.getByTestId("register-name"), { target: { value: "גולן" } });
    fireEvent.change(screen.getByTestId("register-email"), { target: { value: "g@example.org" } });
    fireEvent.change(screen.getByTestId("pw"), { target: { value: "a-long-enough-pw" } });
    fireEvent.click(screen.getByTestId("register-terms"));
    fireEvent.click(screen.getByTestId("register-submit"));
  };

  it("register: {code,message} detail is shown, not error.generic", async () => {
    registerMock.mockRejectedValueOnce(rejectWith({ code: "x", message: "גיבוי" }));
    submitRegister();
    expect(await screen.findByText("גיבוי")).toBeInTheDocument();
    expect(screen.queryByText("error.generic")).toBeNull();
  });

  it("register: a detail with neither string nor message falls back to error.generic", async () => {
    registerMock.mockRejectedValueOnce(rejectWith({ code: "x" }));
    submitRegister();
    expect(await screen.findByText("error.generic")).toBeInTheDocument();
  });
});
