import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";

/**
 * MEH-4254 — «השגחה על האריזה» in the owner's product form. Cells: the body
 * sent blank → null; status pending / rejected / approved / none; typing a
 * new name drops the stored status (it says nothing about an unsaved edit);
 * removing the photo clears it.
 */
const lookup = (full) => full.split(".").reduce((o, k) => (o == null ? undefined : o[k]), he);
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("next/image", () => ({ default: (props) => <img src={props.src} alt={props.alt} /> }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import PackagingStampField, { stampPayload, hasStamp } from "@/components/dashboard/PackagingStampField";

const FORM = "settings.products.form";
const tForm = (k) => lookup(`${FORM}.${k}`) ?? `${FORM}.${k}`;
const tErr = (k) => k;
const STAMP = "https://res.cloudinary.com/demo/image/upload/v1/stamp.jpg";

const renderField = (form, set = vi.fn()) => {
  render(<PackagingStampField idPrefix="p" form={form} set={set} tForm={tForm} tErr={tErr} />);
  return set;
};

describe("stampPayload / hasStamp", () => {
  it("blank → null, values trimmed", () => {
    expect(stampPayload({})).toEqual({ packaging_supervisor: null, packaging_stamp_url: null });
    expect(stampPayload({ packaging_supervisor: "  רבנות חיפה ", packaging_stamp_url: STAMP })).toEqual({
      packaging_supervisor: "רבנות חיפה",
      packaging_stamp_url: STAMP,
    });
    expect(hasStamp({ packaging_supervisor: "  " })).toBe(false);
    expect(hasStamp({ packaging_stamp_url: STAMP })).toBe(true);
  });
});

describe("PackagingStampField", () => {
  it("shows the approved copy: label, help, placeholder, upload button", () => {
    renderField({});
    expect(screen.getByLabelText("השגחה על האריזה (לא חובה)")).toBeTruthy();
    expect(screen.getByPlaceholderText("לדוגמה: בד״ץ קהילת חב״ד בת חפר")).toBeTruthy();
    expect(screen.getByText(/נבדוק את הצילום לפני שפרטי הכשרות יופיעו במוצר/)).toBeTruthy();
    expect(screen.getByText("העלאת צילום החותמת")).toBeTruthy();
  });

  it.each([
    ["pending", "בבדיקה"],
    ["rejected", "לא אושר. העלו צילום חד של החותמת וכתבו את השם בדיוק כמו שמודפס."],
  ])("status %s → «%s»", (status, text) => {
    renderField({ packaging_supervisor: "רבנות", packaging_stamp_url: STAMP, packaging_stamp_status: status });
    expect(screen.getByTestId(`product-stamp-status-${status}`).textContent).toBe(text);
  });

  it.each([["approved"], [null]])("status %s → no status line", (status) => {
    renderField({ packaging_supervisor: "רבנות", packaging_stamp_url: STAMP, packaging_stamp_status: status });
    expect(screen.queryByTestId(/product-stamp-status-/)).toBeNull();
  });

  it("typing a new name drops the stored status", () => {
    const set = renderField({ packaging_supervisor: "", packaging_stamp_status: "approved" });
    fireEvent.change(screen.getByTestId("product-stamp-input"), { target: { value: "רבנות חיפה" } });
    expect(set).toHaveBeenCalledWith({ packaging_supervisor: "רבנות חיפה", packaging_stamp_status: null });
  });

  it("removing the photo clears it", () => {
    const set = renderField({ packaging_stamp_url: STAMP });
    fireEvent.click(screen.getByTestId("product-stamp-remove"));
    expect(set).toHaveBeenCalledWith({ packaging_stamp_url: "", packaging_stamp_status: null });
  });
});
