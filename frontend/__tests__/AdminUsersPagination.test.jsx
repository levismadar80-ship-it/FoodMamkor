import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AdminUsersPage from "@/app/[locale]/admin/users/page";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-1046: client-side pagination on /admin/users — slice correctness,
// page reset on filter change, bounds disabling. The fetch stays a single
// full load; filters are server-side, so pagination slices `users` directly.

const USERS = Array.from({ length: 60 }, (_, i) => ({
  id: `u${i + 1}`,
  name: `משתמש ${i + 1}`,
  email: `user${i + 1}@example.com`,
  city: "תל אביב",
  role: "consumer",
  is_blocked: false,
  favorites_count: 0,
  created_at: "2026-07-01T10:00:00",
}));

const apiMock = vi.hoisted(() => ({
  get: vi.fn(() => Promise.resolve({ data: USERS })),
  put: vi.fn(() => Promise.resolve({})),
  post: vi.fn(() => Promise.resolve({})),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "me", email: "admin@example.com", role: "admin", can_manage_admins: true } }),
}));
vi.mock("@/lib/use-admin-action", () => ({
  useAdminAction: () => ({ run: vi.fn(), isBusy: () => false }),
}));
vi.mock("@/components/admin/AdminRowMenu", () => ({
  default: () => <span data-testid="row-menu" />,
}));
vi.mock("@phosphor-icons/react", () => ({
  ArrowLeft: (props) => <span {...props} />,
  ArrowRight: (props) => <span {...props} />,
  Heart: (props) => <span {...props} />,
  Lock: (props) => <span {...props} />,
}));

vi.mock("next-intl", () => {
  const flat = {
    "admin.users.title": "משתמשים",
    "admin.users.count": "{count} משתמשים",
    "admin.users.search_placeholder": "חיפוש...",
    "admin.users.role_filter.all": "כל התפקידים",
    "admin.users.role_filter.consumer": "צרכניות",
    "admin.users.role_filter.producer": "בתי עסק",
    "admin.users.role_filter.admin": "אדמין",
    "admin.users.columns.name": "שם",
    "admin.users.columns.email": "מייל",
    "admin.users.columns.city": "עיר",
    "admin.users.columns.role": "תפקיד",
    "admin.users.columns.favorites": "מועדפים",
    "admin.users.columns.joined": "הצטרפות",
    "admin.users.columns.actions": "פעולות",
    "admin.users.empty": "אין משתמשים",
    "admin.users.roles.consumer": "צרכנית",
    "admin.users.roles.producer": "בית עסק",
    "admin.users.roles.admin": "אדמין",
    "admin.users.actions.block": "חסום",
    "admin.users.actions.unblock": "בטל חסימה",
    "admin.users.actions.menu_aria": "פעולות נוספות",
    "common.pagination.per_page_label": "הצגה לעמוד",
    "common.pagination.per_page_aria": "פריטים לעמוד",
    "common.pagination.prev": "הקודם",
    "common.pagination.next": "הבא",
    "common.pagination.page_aria": "עמוד {page}",
    "admin.common.search": "חיפוש",
    "admin.common.cancel": "ביטול",
    "admin.common.loading_f": "בטעינה…",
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
    useLocale: () => "he",
  };
});

// «עמוד 2 מתוך 3», read off the shared pager: the marked page and the last number.
const pager = () => {
  const pages = [...screen.getByTestId("pagination").querySelectorAll("button[aria-label^='עמוד']")];
  const now = pages.find((b) => b.getAttribute("aria-current") === "page");
  return `${now?.textContent}/${pages.at(-1).textContent}`;
};
const rowCount = () => screen.getAllByText(/^user\d+@example\.com$/).length;

describe("AdminUsersPage — client-side pagination (MEH-1046)", () => {
  beforeEach(() => {
    apiMock.get.mockClear();
    apiMock.get.mockImplementation(() => Promise.resolve({ data: USERS }));
  });

  const renderPage = async () => {
    render(<AdminUsersPage />, { wrapper: FreshSwr });
    await screen.findByText("user1@example.com");
  };

  it("renders only the first 25 rows by default, with prev disabled", async () => {
    await renderPage();
    expect(rowCount()).toBe(25);
    expect(screen.getByText("user1@example.com")).toBeInTheDocument();
    expect(screen.queryByText("user26@example.com")).not.toBeInTheDocument();
    expect(pager()).toBe("1/3");
    expect(screen.getByText("הקודם")).toBeDisabled();
    expect(screen.getByText("הבא")).not.toBeDisabled();
    // header count shows the full total, not the page slice
    expect(screen.getByText("60 משתמשים")).toBeInTheDocument();
  });

  it("next advances the slice; next disabled on the last page", async () => {
    await renderPage();
    fireEvent.click(screen.getByText("הבא"));
    expect(screen.getByText("user26@example.com")).toBeInTheDocument();
    expect(screen.queryByText("user1@example.com")).not.toBeInTheDocument();
    expect(pager()).toBe("2/3");
    fireEvent.click(screen.getByText("הבא"));
    expect(pager()).toBe("3/3");
    expect(rowCount()).toBe(10); // 60 - 50
    expect(screen.getByText("הבא")).toBeDisabled();
    fireEvent.click(screen.getByText("הקודם"));
    expect(pager()).toBe("2/3");
  });

  it("page-size change re-slices and resets to page 1", async () => {
    await renderPage();
    fireEvent.click(screen.getByText("הבא")); // page 2
    fireEvent.change(screen.getByDisplayValue("25"), { target: { value: "50" } });
    expect(pager()).toBe("1/2");
    expect(rowCount()).toBe(50);
  });

  // MEH-4168: a reload keeps the rows on screen until the answer replaces
  // them. Swapping them for a 5-row skeleton shrank the table and moved the
  // footer and the pager twice (CLS 0.25, load guard).
  it("keeps the rows while a filter reloads them, and shows no skeleton", async () => {
    await renderPage();
    let answer;
    apiMock.get.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    fireEvent.change(screen.getByDisplayValue("כל התפקידים"), { target: { value: "consumer" } });
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(rowCount()).toBe(25);
    expect(screen.queryByText("בטעינה…")).not.toBeInTheDocument();
    answer({ data: USERS.slice(0, 3) });
    await waitFor(() => expect(rowCount()).toBe(3));
  });

  it("keeps «אין משתמשים» while a filter reloads an empty result", async () => {
    apiMock.get.mockImplementation(() => Promise.resolve({ data: [] }));
    render(<AdminUsersPage />, { wrapper: FreshSwr });
    await screen.findByText("אין משתמשים");
    let answer;
    apiMock.get.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    fireEvent.change(screen.getByDisplayValue("כל התפקידים"), { target: { value: "consumer" } });
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(screen.getByText("אין משתמשים")).toBeInTheDocument();
    answer({ data: USERS.slice(0, 2) });
    await waitFor(() => expect(rowCount()).toBe(2));
    expect(screen.queryByText("אין משתמשים")).not.toBeInTheDocument();
  });

  it("keeps the error row during a retry, then shows the rows", async () => {
    apiMock.get.mockImplementation(() => Promise.reject(new Error("down")));
    render(<AdminUsersPage />, { wrapper: FreshSwr });
    await screen.findByTestId("admin-users-load-error");
    let answer;
    apiMock.get.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    fireEvent.click(screen.getByTestId("admin-users-load-error-retry"));
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("admin-users-load-error")).toBeInTheDocument();
    answer({ data: USERS.slice(0, 2) });
    await waitFor(() => expect(rowCount()).toBe(2));
    expect(screen.queryByTestId("admin-users-load-error")).not.toBeInTheDocument();
  });

  it("role filter change refetches and resets to page 1", async () => {
    await renderPage();
    fireEvent.click(screen.getByText("הבא")); // page 2
    expect(pager()).toBe("2/3");
    fireEvent.change(screen.getByDisplayValue("כל התפקידים"), { target: { value: "consumer" } });
    await waitFor(() => expect(pager()).toBe("1/3"));
    expect(screen.getByText("user1@example.com")).toBeInTheDocument();
  });

  it("search submit resets to page 1", async () => {
    await renderPage();
    fireEvent.click(screen.getByText("הבא")); // page 2
    fireEvent.keyDown(screen.getByPlaceholderText("חיפוש..."), { key: "Enter" });
    await waitFor(() => expect(pager()).toBe("1/3"));
  });

  it("single-page result set renders controls with both bounds disabled", async () => {
    apiMock.get.mockImplementation(() => Promise.resolve({ data: USERS.slice(0, 5) }));
    await renderPage();
    expect(rowCount()).toBe(5);
    expect(pager()).toBe("1/1");
    expect(screen.getByText("הקודם")).toBeDisabled();
    expect(screen.getByText("הבא")).toBeDisabled();
  });

  it("empty result set shows the empty row and no pagination controls", async () => {
    apiMock.get.mockImplementation(() => Promise.resolve({ data: [] }));
    render(<AdminUsersPage />, { wrapper: FreshSwr });
    await screen.findByText("אין משתמשים");
    expect(screen.queryByText("הקודם")).not.toBeInTheDocument();
    expect(screen.queryByText("הבא")).not.toBeInTheDocument();
  });

  // MEH-1656 — the page had no loading state, so the "אין משתמשים" row flashed
  // during every fetch. The empty row must be unreachable while the request is
  // in flight.
  it("in-flight fetch shows the loading row and NOT the empty row", async () => {
    apiMock.get.mockImplementation(() => new Promise(() => {})); // never resolves
    render(<AdminUsersPage />, { wrapper: FreshSwr });
    expect(screen.getByText("בטעינה…")).toBeInTheDocument();
    expect(screen.queryByText("אין משתמשים")).not.toBeInTheDocument();
    expect(screen.queryByText(/^user\d+@example\.com$/)).not.toBeInTheDocument();
  });

  it("loading row clears once the fetch resolves", async () => {
    await renderPage();
    expect(screen.queryByText("בטעינה…")).not.toBeInTheDocument();
    expect(rowCount()).toBe(25);
  });
});

// Compact phone rows (09/12 design pass): a cell with nothing to say is
// marked `data-empty`, which `.table-stack` hides below lg; the name cell is
// the row's primary line.
describe("AdminUsersPage — compact phone rows", () => {
  it("marks no-city and zero-favorites cells empty, and keeps filled ones", async () => {
    apiMock.get.mockImplementation(() =>
      Promise.resolve({
        data: [
          { ...USERS[0], city: null, favorites_count: 0 },
          { ...USERS[1], city: "חיפה", favorites_count: 3 },
        ],
      }),
    );
    render(<AdminUsersPage />);
    const emptyRow = (await screen.findByText("user1@example.com")).closest("tr");
    const fullRow = screen.getByText("user2@example.com").closest("tr");
    const cell = (row, label) => row.querySelector(`td[data-label="${label}"]`);

    expect(cell(emptyRow, "עיר")).toHaveAttribute("data-empty");
    expect(cell(emptyRow, "מועדפים")).toHaveAttribute("data-empty");
    expect(cell(fullRow, "עיר")).not.toHaveAttribute("data-empty");
    expect(cell(fullRow, "מועדפים")).not.toHaveAttribute("data-empty");
    expect(fullRow.querySelector('td[data-cell="primary"]')).toHaveTextContent("משתמש 2");
    // MEH-3531: stacking is the admin shell default (AdminTablesStackGuard); the
    // page only keeps the compact variant and must not opt out.
    expect(fullRow.closest("table")).toHaveClass("table-stack--compact");
    expect(fullRow.closest("table")).not.toHaveClass("table-keep");
  });
});
