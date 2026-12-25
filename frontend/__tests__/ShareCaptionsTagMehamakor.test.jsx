import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { ReviewsPageSchema } from "@/lib/api-responses";
import StoryCardCanvas from "@/components/StoryCardCanvas";
import ReviewCardCanvas from "@/components/ReviewCardCanvas";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";
import FeedPostCanvas from "@/components/producer/FeedPostCanvas";

// Sapir 22/12/2026: the ready-made captions a business copies from «שיתוף»
// end with «אנחנו מופיעים במהמקור @mehamakor», so a post she uploads tags our
// Instagram account. Owner surfaces only: the admin story card is Mehamakor's
// own post and does not tag itself.

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(() => Promise.resolve({ data: {} })) }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children }) => children }));
const clip = vi.hoisted(() => ({ copyOrThrow: vi.fn(() => Promise.resolve()), copyText: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/lib/clipboard", () => clip);
const shareMock = vi.hoisted(() => ({ shareFile: vi.fn(() => Promise.resolve("shared")) }));
vi.mock("@/lib/share-link", async (orig) => ({ ...(await orig()), shareFile: shareMock.shareFile }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => null }));
const draw = vi.hoisted(() => ({ drawPost: vi.fn(() => Promise.resolve(true)) }));
vi.mock("@/components/producer/feed-post-draw", () => draw);

// Keys resolve to their path + values, so the assertion names the key.
// One function per namespace, as next-intl gives: with a new `t` on every render
// FeedPostCanvas redraws without end, its share button goes off and on, and a
// click that lands while it is off is lost (PR 7627, 24/12).
vi.mock("next-intl", () => {
  const made = new Map();
  return {
    useTranslations: (ns) => {
      if (!made.has(ns)) {
        const t = (k, v) => `${ns ? `${ns}.${k}` : k}${v ? JSON.stringify(v) : ""}`;
        t.rich = (k) => (ns ? `${ns}.${k}` : k);
        made.set(ns, t);
      }
      return made.get(ns);
    },
  };
});

beforeAll(() => {
  const ctxStub = new Proxy({}, { get: (_, p) => (p === "measureText" ? () => ({ width: 0 }) : p === "createLinearGradient" ? () => ({ addColorStop: () => {} }) : () => {}) });
  HTMLCanvasElement.prototype.getContext = () => ctxStub;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,AAAA";
  HTMLCanvasElement.prototype.toBlob = (cb) => cb(new Blob(["x"], { type: "image/jpeg" }));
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
    render(<StoryCardCanvas producer={producer} mode="owner" />);
    const caption = screen.getByTestId("story-card-caption");
    expect(caption.textContent.trim().endsWith(TAG)).toBe(true);
    // MEH-4467: the preview showed «mehamakor@», the @ on the far side.
    expect(caption.querySelector("bdi[dir=ltr]").textContent).toBe(INSTAGRAM_HANDLE);
  });

  it("admin story caption does not tag Mehamakor (it is our own post)", () => {
    render(<StoryCardCanvas producer={producer} mode="admin" />);
    expect(screen.getByText(/story\.canvas\.caption_prefix/)).toBeInTheDocument();
    expect(screen.queryByText(/tag_line/)).toBeNull();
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

  it("feed post: the copied text and the share-sheet text end with the tag, after the link", async () => {
    // A site with no ordering: only her product list answers.
    apiMock.get.mockImplementation((url) => url === "/producers/me/products"
      ? Promise.resolve({ data: [{ id: "a", name: "לחם", price_min: 28, price_max: 28 }] })
      : Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } })));
    render(<FeedPostCanvas producer={producer} />);
    const shareBtn = await screen.findByTestId("feed-post-share");
    await waitFor(() => expect(shareBtn).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("feed-post-copy"));
    await waitFor(() => expect(clip.copyText).toHaveBeenCalled());
    const copied = clip.copyText.mock.calls.at(-1)[0];
    expect(copied.endsWith(TAG)).toBe(true);
    // Control: the picture is at rest, so the share button is not going off and on.
    expect(draw.drawPost, "the post was redrawn with nothing changed").toHaveBeenCalledTimes(1);
    fireEvent.click(shareBtn);
    await waitFor(() => expect(shareMock.shareFile).toHaveBeenCalled());
    const sent = shareMock.shareFile.mock.calls.at(-1)[0];
    const lines = sent.text.split("\n");
    expect(lines.at(-1)).toBe(TAG);
    expect(lines.at(-2)).toContain("from=share");
    expect(sent.url).toBeUndefined();
  });
});
