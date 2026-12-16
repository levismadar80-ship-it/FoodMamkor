import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-4467: the page editor reads through useUserApi, which waits for a signed-in user.
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

// MEH-1176 F4 — /admin/content was the only audited admin page NOT wired to
// useAdminAction (MEH-228 UIS Pattern A): create/update/page-save had no
// in-flight lock at all and swallowed errors; delete had only ad-hoc state.
// These tests use the REAL hook (that's the wiring under test) with a
// deferred api mock so a second click lands while the first is in flight.

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

// Key-path passthrough — assertions key off i18n KEYS, not copy.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));

const CATS = [{ id: 1, name: "גבינות", producer_count: 2 }];

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockImplementation((url) =>
    url === "/admin/categories"
      ? Promise.resolve({ data: CATS })
      : Promise.resolve({ data: { title: "אודות", body: "טקסט" } }),
  );
});

describe("AdminContentPage — double-submit protection (MEH-228 via MEH-1176 F4)", () => {
  it("category delete confirm: rapid double-click fires DELETE exactly once", async () => {
    const d = deferred();
    apiMock.delete.mockReturnValue(d.promise);
    render(<AdminContentPage />, { wrapper: FreshSwr });

    // Row rendered → open the confirm dialog.
    fireEvent.click(await screen.findByText("admin.content.categories.delete"));
    const confirmBtn = await screen.findByText(
      "admin.content.categories.delete",
      { selector: "div[role=dialog] button" },
    );

    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn); // second click while in flight
    expect(apiMock.delete).toHaveBeenCalledTimes(1);

    d.resolve({});
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("category create: double submit fires POST exactly once", async () => {
    const d = deferred();
    apiMock.post.mockReturnValue(d.promise);
    render(<AdminContentPage />, { wrapper: FreshSwr });
    await screen.findByText("admin.content.categories.producer_count");

    fireEvent.change(
      screen.getByPlaceholderText("admin.content.categories.name_placeholder"),
      { target: { value: "יין" } },
    );
    fireEvent.change(
      screen.getByPlaceholderText("admin.content.categories.slug_placeholder"),
      { target: { value: "wine" } },
    );
    // MEH-3255: the licence answer is required before a create.
    fireEvent.click(screen.getByLabelText("admin.content.categories.license_yes"));
    const addBtn = screen.getByText("admin.content.categories.add");
    fireEvent.click(addBtn);
    fireEvent.click(addBtn);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(addBtn).toBeDisabled();

    d.resolve({});
    await waitFor(() => expect(addBtn).not.toBeDisabled());
  });

  it("delete failure keeps the dialog open and shows the specific error toast", async () => {
    apiMock.delete.mockRejectedValue(new Error("boom"));
    render(<AdminContentPage />, { wrapper: FreshSwr });

    fireEvent.click(await screen.findByText("admin.content.categories.delete"));
    const confirmBtn = await screen.findByText(
      "admin.content.categories.delete",
      { selector: "div[role=dialog] button" },
    );
    fireEvent.click(confirmBtn);

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("admin.content.categories.delete_error"),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument(); // stays open for retry
  });

  it("page-editor save failure now surfaces an error toast (was silent) and re-enables", async () => {
    apiMock.put.mockRejectedValue({ response: { status: 500 } });
    render(<AdminContentPage />, { wrapper: FreshSwr });

    fireEvent.click(screen.getByText("admin.content.tabs.about"));
    // The editor holds the loaded page before the admin saves it.
    await screen.findByDisplayValue("אודות");
    const saveBtn = screen.getByText("admin.content.page_editor.save");
    fireEvent.click(saveBtn);

    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(saveBtn).not.toBeDisabled();
    // Failure must not flip the "saved" indicator.
    expect(screen.queryByText("admin.content.page_editor.saved")).not.toBeInTheDocument();
  });

  it("the page editor starts from the loaded page, and a saved edit survives a tab switch (MEH-4467)", async () => {
    apiMock.get.mockImplementation((url) => {
      if (url === "/admin/categories") return Promise.resolve({ data: CATS });
      if (url === "/admin/pages/about") return Promise.resolve({ data: { title: "אודות", body: "טקסט" } });
      return Promise.resolve({ data: { title: "תקנון", body: "סעיפים" } });
    });
    apiMock.put.mockResolvedValue({});
    render(<AdminContentPage />, { wrapper: FreshSwr });

    fireEvent.click(screen.getByText("admin.content.tabs.about"));
    const title = await screen.findByDisplayValue("אודות");
    fireEvent.change(title, { target: { value: "אודות חדש" } });
    fireEvent.click(screen.getByText("admin.content.page_editor.save"));
    await screen.findByText("admin.content.page_editor.saved");

    // Another page: its own text, no leftover "saved" line.
    fireEvent.click(screen.getByText("admin.content.tabs.terms"));
    expect(await screen.findByDisplayValue("תקנון")).toBeInTheDocument();
    expect(screen.queryByText("admin.content.page_editor.saved")).not.toBeInTheDocument();

    // Back: the saved title, not the text from before the save.
    fireEvent.click(screen.getByText("admin.content.tabs.about"));
    expect(await screen.findByDisplayValue("אודות חדש")).toBeInTheDocument();
  });
});
