import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import AlertReachLine from "@/components/producer/AlertReachLine";
import { shown } from "./helpers/shown-text";

// MEH-4281 — the add-product form says who hears about a new product.
// States: loading / bad answer (nothing) · 0 (how it works) · 1 · many.
// MEH-4467 — the same line for an update: 0 · 1 · 2 · many · only some of them
// can hear now · none of them can.

const apiMock = vi.hoisted(() => ({ useUserApi: vi.fn() }));
vi.mock("@/lib/use-api", () => apiMock);
const authMock = vi.hoisted(() => ({ useOptionalAuth: vi.fn(() => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/auth-context", () => authMock);

const view = (reach, props = {}) => {
  const data = reach && { new_product: 0, new_post: 0, new_post_now: 0, ...reach };
  apiMock.useUserApi.mockReturnValue({ data });
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AlertReachLine {...props} />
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
    expect(text).toContain(shown("\"קבלת עדכונים\""));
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

describe("AlertReachLine for an update (MEH-4467)", () => {
  const line = (total, now) => {
    view({ new_product: 40, new_post: total, new_post_now: now }, { kind: "post" });
    return screen.getByTestId("alert-reach-line").textContent;
  };

  it("nobody signed up: how it works, with no number", () => {
    const text = line(0, 0);
    expect(text).toContain(shown("\"קבלת עדכונים\""));
    expect(text).not.toMatch(/\d/);
  });

  it.each([
    [1, "לקוח אחד יקבל התראה."],
    [2, "שני לקוחות יקבלו התראה."],
    [12, "12 לקוחות יקבלו התראה."],
  ])("%i signed up and all can hear now", (count, said) => {
    expect(line(count, count)).toContain(said);
  });

  it.each([
    [1, "לקוח אחד מתוך 12 יקבל התראה."],
    [2, "שני לקוחות מתוך 12 יקבלו התראה."],
    [5, "5 לקוחות מתוך 12 יקבלו התראה."],
  ])("only %i of 12 can hear now: both numbers, and why", (now, said) => {
    const text = line(12, now);
    expect(text).toContain(said);
    expect(text).toContain("השאר כבר קיבלו מכם אחת בשבוע האחרון");
  });

  it("posted now and heard now: no word about the morning", () => {
    line(12, 12);
    expect(screen.queryByTestId("alert-held-line")).toBeNull();
  });

  it("at night or on Shabbat: says when the alert goes out, in Israel time", () => {
    // Sunday 3/1/2027, 08:00 in Israel.
    const at = "2027-01-03T06:00:00Z";
    view({ new_post: 12, new_post_now: 12, new_post_at: at }, { kind: "post" });
    expect(screen.getByTestId("alert-held-line").textContent).toBe(
      "התראות על עדכונים לא נשלחות בלילה, בשבת ובחג. ההתראה תישלח ביום ראשון ב-08:00."
    );
  });

  it("nobody to tell at night: no morning is promised", () => {
    view({ new_post: 12, new_post_now: 0, new_post_at: "2027-01-03T06:00:00Z" }, { kind: "post" });
    expect(screen.queryByTestId("alert-held-line")).toBeNull();
  });

  it("an earlier update still waits for the morning: this one has no alert, and why", () => {
    view(
      { new_post: 12, new_post_now: 0, new_post_waiting: true, new_post_at: "2027-01-03T06:00:00Z" },
      { kind: "post" }
    );
    expect(screen.getByTestId("alert-reach-line").textContent).toBe(
      "העדכון יופיע בחנות בלי התראה, כי ההתראה על עדכון קודם שלכם עוד לא יצאה."
    );
  });

  it("everybody heard lately: no alert goes out, and why", () => {
    const text = line(12, 0);
    expect(text).toContain("יופיע בחנות בלי התראה");
    expect(text).toContain("כבר קיבלו מכם אחת בשבוע האחרון");
  });
});
