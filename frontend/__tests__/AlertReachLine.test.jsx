import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import AlertReachLine from "@/components/producer/AlertReachLine";

// MEH-4281 — the add-product form says who hears about a new product.
// States: loading / bad answer (nothing) · 0 (how it works) · 1 · many.

const apiMock = vi.hoisted(() => ({ useUserApi: vi.fn() }));
vi.mock("@/lib/use-api", () => apiMock);
const authMock = vi.hoisted(() => ({ useOptionalAuth: vi.fn(() => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth-context", () => authMock);

const view = (data) => {
  apiMock.useUserApi.mockReturnValue({ data });
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AlertReachLine />
    </NextIntlClientProvider>
  );
};

beforeEach(() => {
  apiMock.useUserApi.mockReset();
  authMock.useOptionalAuth.mockReturnValue({ user: { id: "u1" } });
});

describe("AlertReachLine", () => {
  it("reads the owner's own reach", () => {
    view({ new_product: 0 });
    expect(apiMock.useUserApi).toHaveBeenCalledWith("/producers/me/alert-reach");
  });

  it("renders nothing, and reads nothing, outside an AuthProvider", () => {
    authMock.useOptionalAuth.mockReturnValue(null);
    view({ new_product: 12 });
    expect(screen.queryByTestId("alert-reach-line")).toBeNull();
    expect(apiMock.useUserApi).not.toHaveBeenCalled();
  });

  it("shows nothing while loading or when the answer is malformed", () => {
    view(undefined);
    expect(screen.queryByTestId("alert-reach-line")).toBeNull();
    view({ new_product: "many" });
    expect(screen.queryByTestId("alert-reach-line")).toBeNull();
  });

  it("explains the updates when nobody has signed up yet", () => {
    view({ new_product: 0 });
    const text = screen.getByTestId("alert-reach-line").textContent;
    expect(text).toContain("«קבלת עדכונים»");
    expect(text).not.toMatch(/\d/);
  });

  it("says one customer, in the singular", () => {
    view({ new_product: 1 });
    expect(screen.getByTestId("alert-reach-line").textContent).toContain("לקוחה אחת נרשמה לעדכונים מכם, והיא תקבל הודעה");
  });

  it("says two customers with the Hebrew dual branch", () => {
    view({ new_product: 2 });
    expect(screen.getByTestId("alert-reach-line").textContent).toContain("שני לקוחות נרשמו לעדכונים מכם, והם יקבלו הודעה");
  });

  it("gives the count for many", () => {
    view({ new_product: 12 });
    const text = screen.getByTestId("alert-reach-line").textContent;
    expect(text).toContain("12 לקוחות נרשמו לעדכונים מכם, והם יקבלו הודעה");
    expect(text).toContain("עד הודעה אחת ביום");
  });
});
