// MEH-3255 (grill retro D10): a new category answers «דורשת רישיון?» — no
// default. Without an answer nothing is sent; the answer rides the POST.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("next-intl", () => ({ useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k) }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import AdminContentPage from "@/app/[locale]/admin/content/page";

const CATS = [
  { id: 1, name: "דבש", is_system: true, requires_license: true, producer_count: 0 },
  { id: 2, name: "עציצים", is_system: false, requires_license: false, producer_count: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockResolvedValue({ data: CATS });
  apiMock.post.mockResolvedValue({ data: {} });
});

async function typeName() {
  render(<AdminContentPage />);
  await screen.findByText("דבש");
  fireEvent.change(screen.getByPlaceholderText("admin.content.categories.name_placeholder"), {
    target: { value: "פטריות" },
  });
  // MEH-3911: the English slug is required before the licence question.
  fireEvent.change(screen.getByPlaceholderText("admin.content.categories.slug_placeholder"), {
    target: { value: "mushrooms" },
  });
}

describe("category create needs an English slug (MEH-3911)", () => {
  it.each([["", "empty"], ["פטריות", "Hebrew"], ["mush rooms", "a space"], ["m", "one letter (the API needs 2)"]])(
    "sends nothing for %j (%s) and says why",
    async (value) => {
      render(<AdminContentPage />);
      await screen.findByText("דבש");
      fireEvent.change(screen.getByPlaceholderText("admin.content.categories.name_placeholder"), {
        target: { value: "פטריות" },
      });
      fireEvent.change(screen.getByPlaceholderText("admin.content.categories.slug_placeholder"), {
        target: { value },
      });
      fireEvent.click(screen.getByLabelText("admin.content.categories.license_no"));
      fireEvent.click(screen.getByText("admin.content.categories.add"));
      expect(apiMock.post).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toBe("admin.content.categories.slug_invalid");
    },
  );
});

describe("a taken or reserved slug shows the API's reason (MEH-3911)", () => {
  it("toasts the 400 detail and keeps what was typed", async () => {
    const { showToast } = await import("@/lib/toast");
    const detail = "הכתובת באנגלית כבר בשימוש בקטגוריה אחרת";
    apiMock.post.mockRejectedValueOnce({ response: { status: 400, data: { detail } } });
    await typeName();
    fireEvent.click(screen.getByLabelText("admin.content.categories.license_no"));
    fireEvent.click(screen.getByText("admin.content.categories.add"));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(detail));
    expect(screen.getByDisplayValue("mushrooms")).toBeTruthy();
  });
});

describe("category create asks «דורשת רישיון?» (MEH-3255)", () => {
  it("sends nothing and says why when no answer was picked", async () => {
    await typeName();
    fireEvent.click(screen.getByText("admin.content.categories.add"));
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("admin.content.categories.license_choose");
  });

  it.each([
    ["license_yes", true],
    ["license_no", false],
  ])("%s → requires_license %s in the POST", async (label, value) => {
    await typeName();
    fireEvent.click(screen.getByLabelText(`admin.content.categories.${label}`));
    fireEvent.click(screen.getByText("admin.content.categories.add"));
    await waitFor(() =>
      expect(apiMock.post).toHaveBeenCalledWith("/admin/categories", { name: "פטריות", slug: "mushrooms", requires_license: value }),
    );
  });

  it("tags only the rows that require a licence", async () => {
    render(<AdminContentPage />);
    await screen.findByText("דבש");
    expect(screen.getByTestId("category-license-badge-1")).toBeTruthy();
    expect(screen.queryByTestId("category-license-badge-2")).toBeNull();
  });
});

it("the add button comes after the licence question it sends (MEH-4467)", async () => {
  render(<AdminContentPage />);
  await screen.findByText("דבש");
  const answer = screen.getByLabelText("admin.content.categories.license_no");
  const add = screen.getByText("admin.content.categories.add");
  expect(answer.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
