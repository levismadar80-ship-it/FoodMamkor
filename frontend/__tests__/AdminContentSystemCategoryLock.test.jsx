import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import AdminContentPage from "@/app/[locale]/admin/content/page";

// MEH-1456 chunk 2b — the reader half of the seeded-row guard. The backend
// refuses a rename/delete on `is_system` rows with a 422; this screen must say
// so BEFORE the admin types, and must not lock rows it has no flag for.
//
// Mirrors AdminContentCategoryRenameError.test.jsx (same mocks, same screen).
// The list deliberately mixes all three payload shapes, so every assertion
// below is a count over one render rather than three separate fixtures that
// could each be right about a different world.
const ROWS = [
  // seeded: `GET /admin/categories` serialises CategoryOut.is_system (chunk A)
  { id: 7, name: "חלב וגבינות", emoji: "🥛", producer_count: 3, is_system: true },
  // admin-created: the column default
  { id: 8, name: "קטגוריה שנוצרה באדמין", emoji: "🍓", producer_count: 0, is_system: false },
  // an older backend that does not serialise the field at all
  { id: 9, name: "קטגוריה בלי דגל", emoji: "🍇", producer_count: 1 },
];

const apiMock = vi.hoisted(() => ({
  get: vi.fn(() => Promise.resolve({ data: [] })),
  post: vi.fn(() => Promise.resolve({ data: {} })),
  put: vi.fn(() => Promise.resolve({ data: {} })),
  delete: vi.fn(() => Promise.resolve({})),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

vi.mock("next-intl", () => {
  const flat = {
    "admin.content.title": "תוכן",
    "admin.content.categories.name_placeholder": "שם קטגוריה",
    "admin.content.categories.add": "+ הוסף",
    "admin.content.categories.empty": "אין נתונים להצגה",
    "admin.content.categories.save": "שמירה",
    "admin.users.actions.delete": "מחיקה",
    "admin.content.categories.producer_count": "{count} בתי עסק",
    "admin.content.categories.system_badge": "קטגוריית מערכת",
    "admin.content.categories.system_hint":
      "את קטגוריות המערכת אי אפשר לשנות או למחוק כאן.",
    "admin.common.cancel": "ביטול",
  };
  const resolve = (fullKey, values) => {
    const raw = flat[fullKey] ?? fullKey;
    if (!values || Object.keys(values).length === 0) return raw;
    let s = raw;
    for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, v);
    return s;
  };
  return {
    useTranslations: (scope) => (key, values = {}) =>
      resolve(scope ? `${scope}.${key}` : key, values),
  };
});

const renderList = async () => {
  apiMock.get.mockImplementation((url) =>
    url === "/admin/categories" ? Promise.resolve({ data: ROWS }) : Promise.resolve({ data: [] }),
  );
  render(<AdminContentPage />);
  await screen.findByText("חלב וגבינות");
};

describe("AdminContentPage — system category lock (MEH-1456 chunk 2b)", () => {
  beforeEach(() => {
    apiMock.get.mockClear();
    apiMock.put.mockClear();
    apiMock.delete.mockClear();
    toastMock.error.mockClear();
  });

  it("offers the name field on the two editable rows only", async () => {
    await renderList();
    expect(screen.queryByTestId("category-edit-7")).toBeNull();
    // The absent-field row is the one that decides `=== true` vs truthiness:
    // `undefined` must read as "not system", not as "unknown, so lock it".
    for (const [id, name] of [[8, "קטגוריה שנוצרה באדמין"], [9, "קטגוריה בלי דגל"]]) {
      fireEvent.click(screen.getByTestId(`category-edit-${id}`));
      expect(screen.getByDisplayValue(name)).toBeInTheDocument();
    }
    expect(screen.queryByDisplayValue("חלב וגבינות")).toBeNull();
  });

  it("shows the badge on the system row only, and swaps out its two actions", async () => {
    await renderList();
    // Counts over the whole list, not a per-row presence check: a regression
    // that badged every row would pass three separate getByTestId calls.
    expect(screen.getAllByText("קטגוריית מערכת")).toHaveLength(1);
    expect(screen.getAllByTestId(/^category-edit-/)).toHaveLength(2);
    expect(screen.queryByTestId("category-edit-7")).toBeNull();
    expect(screen.queryByTestId("category-delete-7")).toBeNull();
    expect(screen.getByTestId("category-edit-8")).toBeInTheDocument();
    expect(screen.getByTestId("category-edit-9")).toBeInTheDocument();
  });

  it("says once, above the list, that a system row cannot be changed here", async () => {
    await renderList();
    expect(screen.getAllByText("את קטגוריות המערכת אי אפשר לשנות או למחוק כאן.")).toHaveLength(1);
  });

  const rowOf = (name) => screen.getAllByRole("listitem").find((li) => within(li).queryByText(name));

  it("offers no control at all on the system row that could reach the API", async () => {
    await renderList();
    // The guarantee is that the row carries no control that calls the API, so
    // the assertion counts BUTTONS IN THE ROW: none here, «עריכה» on an editable row.
    //
    // The first version of this case clicked every button on screen and
    // asserted no PUT fired. It passed against the unfixed component too: the
    // section tabs come first in DOM order, so the very first click unmounted
    // the list and the remaining clicks landed on detached nodes. A green with
    // two causes, and the wrong one was supplying it.
    const systemRow = rowOf("חלב וגבינות");
    const editableRow = rowOf("קטגוריה שנוצרה באדמין");
    expect(within(systemRow).queryAllByRole("button")).toHaveLength(0);
    expect(within(editableRow).queryAllByRole("button")).toHaveLength(1);
  });

  it("the delete is offered only while a row is edited, apart from save and cancel", async () => {
    await renderList();
    expect(screen.queryByTestId("category-delete-8")).toBeNull();
    fireEvent.click(screen.getByTestId("category-edit-8"));
    const del = screen.getByTestId("category-delete-8");
    const daily = screen.getByTestId("category-save-8").closest("[data-action-row]");
    expect(within(daily).getAllByRole("button").map((b) => b.textContent)).toEqual(["שמירה", "ביטול"]);
    expect(daily).not.toContainElement(del);
    fireEvent.click(within(daily).getByText("ביטול"));
    expect(screen.queryByTestId("category-delete-8")).toBeNull();
  });

  it("still saves a non-system row", async () => {
    await renderList();
    // Scoped to the row, not `getAllByText(...)[0]`: an index into the whole
    // list means something different before and after this change, so an
    // index-based click would make a both-worlds regression guard depend on
    // the fix it is supposed to be independent of.
    const row = rowOf("קטגוריה שנוצרה באדמין");
    fireEvent.click(within(row).getByTestId("category-edit-8"));
    fireEvent.change(within(row).getByDisplayValue("קטגוריה שנוצרה באדמין"), {
      target: { value: "שם חדש ותקין" },
    });
    fireEvent.click(within(row).getByText("שמירה"));
    expect(apiMock.put).toHaveBeenCalledWith("/admin/categories/8", {
      name: "שם חדש ותקין",
    });
  });
});
