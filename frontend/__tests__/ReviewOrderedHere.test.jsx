/**
 * MEH-4127 — «הזמנה דרך מהמקור» on a review whose author received an order
 * from this business through the site (`ordered_here` from the API). Cells:
 * 0 reviews · 1 labelled · many mixed (only the flagged one carries it).
 * Mock header copied from ReviewsSection.test.jsx (that file is near the
 * size cap, code-execution §16).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import ReviewsSection from "@/components/ReviewsSection";

vi.mock("next-intl", () => ({
  useTranslations: () => {
    const flat = {
      reply_heading: "תגובת בית העסק",
      reply_add: "הוספת תגובה",
      reply_edit: "עריכת תגובה",
      reply_placeholder: "כתבו תגובה ללקוח…",
      reply_save: "שמירה",
      cancel: "ביטול",
      submit_saving: "בשמירה…",
      owner_only_eyebrow: "מוצג רק לבעלי העסק",
      ordered_here: "הזמנה דרך מהמקור",
    };
    const t = (key) => flat[key] || key;
    // guest login-prompt path: render the `login` chunk so its href is testable
    t.rich = (key, tags) => (tags && tags.login ? <>{key} {tags.login("login")}</> : key);
    return t;
  },
  useLocale: () => "he",
}));

const { apiMock, authState } = vi.hoisted(() => ({
  apiMock: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  authState: { user: null },
}));

vi.mock("@/lib/api", () => ({ default: apiMock }));
import { forgetReviewsReads } from "@/lib/reviews-page";
// MEH-1285: the login prompt now uses Link from @/i18n/navigation
// (locale-aware); stub it so next-intl's createNavigation isn't loaded
// under jsdom.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/errors", () => ({ detailToMessage: (d) => (typeof d === "string" ? d : null) }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "7.7.2026" }));
vi.mock("@/components/ui/EmptyState", () => ({ default: () => <div data-testid="empty-state" /> }));
vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
  trackContactClick: vi.fn(),
  resendContactClick: vi.fn(),
  CONTACTED_EVENT: "mehamakor:contacted",
  // MEH-2999: the real lookup — both flags live in jsdom's localStorage.
  contactedMethodLocal: (id) =>
    localStorage.getItem(`wa_clicked_${id}`) === "1"
      ? "whatsapp"
      : localStorage.getItem(`contacted_${id}`) || null,
}));
vi.mock("@phosphor-icons/react", () => ({
  Star: (props) => <span data-testid="icon-star" {...props} />,
  X: (props) => <span {...props} />,
  DotsThreeVertical: (props) => <span {...props} />,
  User: (props) => <span data-testid="icon-user" {...props} />,
  ShieldCheck: (props) => <span data-testid="icon-shield" {...props} />,
  Leaf: (props) => <span data-testid="icon-leaf" {...props} />,
  EyeSlash: (props) => <span data-testid="icon-eyeslash" {...props} />,
  CaretDown: (props) => <span {...props} />,
  ArrowLeft: (props) => <span {...props} />,
  ArrowRight: (props) => <span {...props} />,
}));

// Lazy-load gate: fire the IntersectionObserver callback immediately.
beforeEach(() => {
  authState.user = null;
  authState.loading = false;
  sessionStorage.removeItem("review_draft_stars_p-1");
  apiMock.get.mockReset();
  apiMock.put.mockReset();
  forgetReviewsReads(); // MEH-3836: page-1 reads are joined across components
  global.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
    }
    observe() {
      this.cb([{ isIntersecting: true }]);
    }
    disconnect() {}
  };
});

const row = (id, name, over = {}) => ({
  id,
  user_name: name,
  stars: 5,
  body: "טעים מאוד",
  created_at: "2026-07-01T10:00:00",
  reply: null,
  reply_at: null,
  ...over,
});

function mockReviews(reviews) {
  apiMock.get.mockResolvedValue({ data: { reviews, total: reviews.length, page: 1, pages: 1 } });
}

describe("«הזמנה דרך מהמקור» (MEH-4127)", () => {
  it("0 reviews: no label anywhere", async () => {
    mockReviews([]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    expect(screen.queryByTestId("review-ordered-here")).toBeNull();
  });

  it("1 review by a buyer who ordered here: the label, under her name", async () => {
    mockReviews([row("rev-1", "דנה כ.", { ordered_here: true })]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    const label = await screen.findByTestId("review-ordered-here");
    expect(label.textContent).toBe("הזמנה דרך מהמקור");
  });

  it("many reviews: only the flagged ones carry it; a missing field reads as no", async () => {
    mockReviews([
      row("rev-1", "דנה כ.", { ordered_here: true }),
      row("rev-2", "מיכל ל.", { ordered_here: false }),
      row("rev-3", "רונית א."),
    ]);
    render(<ReviewsSection producerId="p-1" isOwner={false} />);
    await screen.findByText("מיכל ל.");
    const labels = screen.getAllByTestId("review-ordered-here");
    expect(labels).toHaveLength(1);
    const dana = screen.getByText("דנה כ.").closest(".py-6");
    expect(within(dana).getByTestId("review-ordered-here")).toBeTruthy();
  });
});
