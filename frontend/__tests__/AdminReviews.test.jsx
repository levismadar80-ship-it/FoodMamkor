import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import AdminReviewsPage from "@/app/[locale]/admin/reviews/page";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-4467: the queue reads through useAdminList (SWR + the signed-in user).
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

// Mock Phosphor icons — spans so we can assert presence
vi.mock("@phosphor-icons/react", () => ({
  Star: (props) => <span data-testid="star-icon" {...props} />,
  Trash: (props) => <span data-testid="trash-icon" {...props} />,
  Eye: (props) => <span data-testid="eye-icon" {...props} />,
  EyeSlash: (props) => <span data-testid="eye-slash-icon" {...props} />,
}));

// MEH-475 PR-B: reviews/page.jsx reads useTranslations("admin") with PR-B's
// nested key shape (reviews.title, reviews.count, reviews.search_placeholder,
// reviews.filter_aria, reviews.empty, reviews.delete_aria, reviews.confirm_delete).
// ICU substitution for {filtered}/{total}/{user}/{producer}.
vi.mock("next-intl", () => {
  const flat = {
    "admin.reviews.title": "ביקורות",
    "admin.reviews.count": "{filtered} מתוך {total}",
    "admin.reviews.search_placeholder": "חיפוש לפי עסק, משתמש, כותרת או טקסט…",
    "admin.reviews.filter_aria": "סינון לפי דירוג",
    "admin.reviews.all_ratings": "כל הדירוגים",
    "admin.reviews.empty": "אין ביקורות להצגה",
    "admin.reviews.loading": "טוענת ביקורות...",
    "admin.reviews.delete": "מחיקה",
    "admin.reviews.deleting": "מוחקת...",
    "admin.reviews.default_user": "משתמשת",
    "admin.reviews.default_producer": "העסק",
    "admin.reviews.delete_aria": "מחיקה: הביקורת של {user}",
    "admin.reviews.confirm_delete": "למחוק את הביקורת של {user} על {producer}?",
    "admin.reviews.stars_aria": "{stars} כוכבים",
    "admin.reviews.deleted_toast": "הביקורת נמחקה",
    "admin.reviews.delete_error": "משהו השתבש, נסי שוב",
    "admin.reviews.tooltip": "Claude עבר על התוכן אוטומטית.",
    "admin.reviews.tooltip_label": "מידע על מודרציית ביקורות",
    "admin.reviews.columns.producer": "עסק",
    "admin.reviews.columns.user": "משתמשת",
    "admin.reviews.columns.rating": "דירוג",
    "admin.reviews.columns.content": "תוכן",
    "admin.reviews.columns.date": "תאריך",
    "admin.reviews.columns.actions": "פעולות",
    "admin.common.cancel": "ביטול",
  };
  return {
    useLocale: () => "he",
    useTranslations: (scope) => (key, values = {}) => {
      const fullKey = scope ? `${scope}.${key}` : key;
      const raw = flat[fullKey] ?? fullKey;
      if (!values || Object.keys(values).length === 0) return raw;
      let s = raw;
      for (const [k, v] of Object.entries(values)) s = s.replaceAll(`{${k}}`, v);
      return s;
    },
  };
});

// Mock API — mutable default response
const mockResponse = { current: { data: [] } };
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve(mockResponse.current)),
    delete: vi.fn(() => Promise.resolve({})),
  },
}));

// Mock toast — MEH-685: methods-only object.
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const sampleReviews = [
  {
    id: "r1",
    producer_id: "p1",
    producer_name: "חוות השקמה",
    user_id: "u1",
    user_name: "דנה כהן",
    user_email: "dana@example.com",
    stars: 5,
    title: "מעולה",
    body: "הכי טעים",
    created_at: "2026-04-01T10:00:00",
  },
  {
    id: "r2",
    producer_id: "p2",
    producer_name: "מאפיית אביב",
    user_id: "u2",
    user_name: "רוני לוי",
    user_email: "roni@example.com",
    stars: 2,
    title: null,
    body: "לא התאים לי",
    created_at: "2026-04-02T10:00:00",
  },
];

describe("AdminReviewsPage", () => {
  beforeEach(() => {
    mockResponse.current = { data: sampleReviews };
  });

  it("loads reviews and renders rows", async () => {
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();
    expect(screen.getByText("מאפיית אביב")).toBeInTheDocument();
    expect(screen.getByText("דנה כהן")).toBeInTheDocument();
    expect(screen.getByText("רוני לוי")).toBeInTheDocument();
  });

  // MEH-4467: the queue reads through useAdminList. A failed read shows the
  // error card (not the empty row); «retry» reads again and shows the rows.
  it("a failed read shows the error card, and retry loads the rows", async () => {
    const { default: api } = await import("@/lib/api");
    api.get.mockImplementationOnce(() => Promise.reject(new Error("boom")));
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByTestId("admin-reviews-load-error")).toBeInTheDocument();
    expect(screen.queryByText("אין ביקורות להצגה")).not.toBeInTheDocument();
    let answer;
    api.get.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    fireEvent.click(screen.getByTestId("admin-reviews-load-error-retry"));
    // While the retry is on its way: the loading row, not the error card.
    expect(await screen.findByText("טוענת ביקורות...")).toBeInTheDocument();
    answer({ data: sampleReviews });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-reviews-load-error")).not.toBeInTheDocument();
  });

  it("shows count badge", async () => {
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("2 מתוך 2")).toBeInTheDocument();
  });

  it("shows no «0 מתוך 0» while the reviews are on their way", async () => {
    const { default: api } = await import("@/lib/api");
    api.get.mockImplementationOnce(() => new Promise(() => {}));
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("טוענת ביקורות...")).toBeInTheDocument();
    expect(screen.queryByText(/מתוך/)).not.toBeInTheDocument();
  });

  it("renders empty state when no reviews", async () => {
    mockResponse.current = { data: [] };
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("אין ביקורות להצגה")).toBeInTheDocument();
  });

  it("filters by free-text search across producer, user, title, body", async () => {
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(
      "חיפוש לפי עסק, משתמש, כותרת או טקסט…",
    );
    fireEvent.change(searchInput, { target: { value: "מאפיית" } });

    await waitFor(() => {
      expect(screen.queryByText("חוות השקמה")).not.toBeInTheDocument();
      expect(screen.getByText("מאפיית אביב")).toBeInTheDocument();
    });
  });

  it("filters by star rating", async () => {
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();

    const select = screen.getByLabelText("סינון לפי דירוג");
    fireEvent.change(select, { target: { value: "5" } });

    await waitFor(() => {
      expect(screen.getByText("חוות השקמה")).toBeInTheDocument();
      expect(screen.queryByText("מאפיית אביב")).not.toBeInTheDocument();
    });
  });

  // MEH-1040: delete now goes through the modal confirm dialog (the native
  // window.confirm was removed). Full lifecycle coverage lives in
  // AdminReviewDelete.test.jsx; these two keep the row-level flow honest.
  it("deletes a review after dialog confirm + removes the row optimistically", async () => {
    const api = (await import("@/lib/api")).default;
    api.delete.mockClear();

    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();

    // Delete button for the first row (דנה כהן) opens the dialog — no DELETE yet.
    fireEvent.click(screen.getByLabelText("מחיקה: הביקורת של דנה כהן"));
    const dialog = screen.getByRole("dialog");
    expect(api.delete).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByText("מחיקה")); // confirm inside the dialog
    await waitFor(() => {
      expect(api.delete).toHaveBeenCalledWith("/reviews/r1");
    });
    await waitFor(() => {
      expect(screen.queryByText("חוות השקמה")).not.toBeInTheDocument();
    });
    expect(screen.getByText("מאפיית אביב")).toBeInTheDocument();
  });

  it("does NOT delete when the user cancels the dialog", async () => {
    const api = (await import("@/lib/api")).default;
    api.delete.mockClear();

    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("מחיקה: הביקורת של דנה כהן"));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("ביטול"));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    // No delete call, row still there
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.getByText("חוות השקמה")).toBeInTheDocument();
  });

  it("renders placeholder when title and body are both missing", async () => {
    mockResponse.current = {
      data: [
        {
          ...sampleReviews[0],
          title: null,
          body: null,
        },
      ],
    };
    render(<AdminReviewsPage />, { wrapper: FreshSwr });
    expect(await screen.findByText("חוות השקמה")).toBeInTheDocument();
    // 3 emdashes: producer_email-is-present row shows only the content em-dash
    const emdashes = screen.getAllByText("—");
    expect(emdashes.length).toBeGreaterThan(0);
  });
});
