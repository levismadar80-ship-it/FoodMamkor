import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import RegisterClient from "@/app/[locale]/register/RegisterClient";
import { approveGateReason } from "@/app/[locale]/admin/producers/use-admin-producers";
import { reserveErrorKey } from "@/lib/rescue";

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
  // A span stands in for the locale Link: these tests read error text, not links.
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@phosphor-icons/react", () => ({ EnvelopeSimple: () => null, Leaf: () => null }));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => null }));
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
    fireEvent.click(await screen.findByTestId(/^category-edit-/));
    const input = screen.getByDisplayValue("חלב וגבינות");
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

// MEH-1943: consumers that branched on Hebrew text also accept the code, so a
// backend chunk that moves the detail to `{code, message, params}` keeps them.

describe("Hebrew-matching consumers accept the code", () => {
  it("approveGateReason maps gate codes, null for another code, strings as before", () => {
    expect(approveGateReason({ code: "approval_phone_unverified", message: "x" })).toBe("phone");
    expect(approveGateReason({ code: "approval_photo_missing", message: "x" })).toBe("photo");
    expect(approveGateReason({ code: "slug_not_latin", message: "x" })).toBe(null);
    expect(approveGateReason("לא ניתן לאשר בית עסק ללא אימות מספר הוואטסאפ. בקשי מבעלת העסק לאמת את המספר, או אשרי עם דריסה מפורשת.")).toBe("phone");
    expect(approveGateReason("לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות.")).toBe("photo");
  });

  it.each([
    ["known phone", {"code":"approval_phone_unverified"}, "phone"],
    ["known photo", {"code":"approval_photo_missing"}, "photo"],
    ["retired license gate", {"code":"approval_license_missing"}, null],
    ["legacy phone", "לא ניתן לאשר בית עסק ללא אימות מספר הוואטסאפ. בקשי מבעלת העסק לאמת את המספר, או אשרי עם דריסה מפורשת.", "phone"],
    ["legacy photo", "לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות.", "photo"],
    ["legacy license (manufacture)", "לא ניתן לאשר בית עסק בקטגוריה הדורשת רישיון ייצור ללא מספר רישיון. אמתי את הרישיון, או אשרי עם דריסה מפורשת.", null],
    ["legacy license (manufacturer)", "לא ניתן לאשר בית עסק בקטגוריה הדורשת רישיון יצרן ללא מספר רישיון. אמתי את הרישיון, או אשרי עם דריסה מפורשת.", null],
    ["unrelated license text", "העדכון של מספר הרישיון לא נשמר.", null],
    ["unrelated WhatsApp text", "שליחת הודעת וואטסאפ נכשלה.", null],
    ["incomplete photo detail", "לא ניתן לאשר בית עסק ללא תמונה.", null],
    ["prefix before exact gate", "שגיאה: לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות.", null],
    ["suffix after exact gate", "לא ניתן לאשר בית עסק ללא אימות מספר הוואטסאפ. בקשי מבעלת העסק לאמת את המספר, או אשרי עם דריסה מפורשת. הודעה נוספת.", null],
    ["newline after exact gate", "לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות.\n", null],
    ["unknown code with exact legacy detail", {code:"some_new_gate", message:"לא ניתן לאשר בית עסק ללא תמונה. בקשי מבעלת העסק להעלות תמונה אחת לפחות."}, null],
    ["unknown ordinary", {"code":"some_new_gate"}, null],
    ["inherited constructor", {"code":"constructor"}, null],
    ["inherited toString", {"code":"toString"}, null],
    ["inherited proto", {"code":"__proto__"}, null],
    ["coerced array code", {"code":["approval_photo_missing"]}, null],
    ["validation list", [{"msg":"Invalid"}], null],
    ["null", null, null],
    ["missing", undefined, null],
    ["empty string", "", null],
    ["unrelated legacy string", "פרט לא תקין", null],
  ])("approveGateReason classifies %s without opening a preset for unknown input", (_name, detail, expected) => {
    expect(approveGateReason(detail)).toBe(expected);
  });

  it("reserveErrorKey reads the max-two code and the legacy sentence", () => {
    const err = (detail) => ({ response: { status: 409, data: { detail } } });
    expect(reserveErrorKey(err({ code: "rescue_max_two_bags", message: "x" }))).toBe("errors.max_two");
    expect(reserveErrorKey(err({ code: "rescue_too_many_reservations", message: "x" }))).toBe("errors.too_many");
    expect(reserveErrorKey(err("אפשר לשריין עד שני סלים"))).toBe("errors.max_two");
    expect(reserveErrorKey(err({ code: "other", message: "x" }))).toBe("errors.sold_out");
  });
});
