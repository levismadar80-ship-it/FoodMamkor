import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { ReviewsPageSchema } from "@/lib/api-responses";
import StoryCardCanvas from "@/components/StoryCardCanvas";
import ReviewCardCanvas from "@/components/ReviewCardCanvas";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";

// Sapir 22/12/2026: the ready-made captions a business copies from «שיתוף»
// end with «אנחנו מופיעים במהמקור @mehamakor», so a post she uploads tags our
// Instagram account. Owner surfaces only: the admin story card is Mehamakor's
// own post and does not tag itself.

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(() => Promise.resolve({ data: {} })) }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, href }) => <a href={href}>{children}</a> }));
const clip = vi.hoisted(() => ({ copyOrThrow: vi.fn(() => Promise.resolve()), copyText: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/clipboard", () => clip);

// Keys resolve to their path + values, so the assertion names the key.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (k, v) => `${ns ? `${ns}.${k}` : k}${v ? JSON.stringify(v) : ""}`;
    t.rich = (k) => (ns ? `${ns}.${k}` : k);
    return t;
  },
}));

beforeAll(() => {
  const ctxStub = new Proxy({}, { get: (_, p) => (p === "measureText" ? () => ({ width: 0 }) : p === "createLinearGradient" ? () => ({ addColorStop: () => {} }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = () => ctxStub;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,AAAA";
});
beforeEach(() => {
  clip.copyOrThrow.mockClear();
  apiMock.get.mockReset();
});

const TAG = `story.canvas.owner.tag_line{"handle":"${INSTAGRAM_HANDLE}"}`;
const producer = { id: "p1", name: "מאפיית טסט", city: "חיפה", slug: "test-bakery", images: [], categories: [] };

describe("ready captions tag Mehamakor's Instagram", () => {
  it("the handle is the one the footer links to", () => {
    expect(INSTAGRAM_HANDLE).toBe("@mehamakor");
  });

  it("owner story caption ends with the tag line", () => {
    const { container } = render(<StoryCardCanvas producer={producer} mode="owner" />);
    const text = container.querySelector("pre").textContent;
    expect(text.trim().endsWith(TAG)).toBe(true);
  });

  it("admin story caption does not tag Mehamakor (it is our own post)", () => {
    const { container } = render(<StoryCardCanvas producer={producer} mode="admin" />);
    expect(container.querySelector("pre").textContent).not.toContain("tag_line");
  });

  it("review caption ends with the tag line", async () => {
    const REVIEW = ReviewsPageSchema._zod.def.shape.reviews._zod.def.element;
    const review = contractRow(REVIEW, { id: uuidFor("r1"), stars: 5, body: "מעולה" });
    apiMock.get.mockResolvedValue({ data: { reviews: [review], total: 1, page: 1, pages: 1 } });
    render(<ReviewCardCanvas producer={producer} />);
    const btn = await screen.findByTestId("review-card-copy-caption");
    await waitFor(() => expect(btn).not.toBeDisabled());
    fireEvent.click(btn);
    await waitFor(() => expect(clip.copyOrThrow).toHaveBeenCalled());
    expect(clip.copyOrThrow.mock.calls[0][0].endsWith(TAG)).toBe(true);
  });
});
