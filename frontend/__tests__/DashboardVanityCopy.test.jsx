/**
 * MEH-3103 — «הלינק שלי» copy feedback. Since MEH-3767 the card lives on
 * «שיתוף» (/producer/dashboard/share), so that page is rendered.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { showToast } from "@/lib/toast";
import SharePage from "@/app/[locale]/producer/dashboard/share/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
// A stable user object, as the real AuthProvider gives: the tools page's fetch
// effect depends on `user`, and a fresh object per render would refetch forever.
const { AUTH } = vi.hoisted(() => ({ AUTH: { user: { id: 1, name: "דנה", role: "producer" }, loading: false } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return { useLocale: () => "he", useTranslations: () => t };
});
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/components/StoryCardCanvas", () => ({ default: () => <div data-testid="story-card-canvas-stub" /> }));
vi.mock("@/components/ReviewCardCanvas", () => ({ default: () => <div data-testid="review-card-canvas-stub" /> }));
vi.mock("@/components/producer/RequestReviewCard", () => ({ default: () => null }));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));
vi.mock("@/components/PhoneVerifyCard", () => ({ default: () => null }));
vi.mock("@/components/ProfileCompletenessCard", () => ({ default: () => null }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => null }));
vi.mock("@/components/HolidayIcon", () => ({ default: () => null }));
vi.mock("@/components/producer/BusinessQrCard", () => ({ default: () => null }));
vi.mock("@/components/producer/ShareKitSection", () => ({ default: () => null }));

const { stateRef } = vi.hoisted(() => ({ stateRef: { current: { status: "approved", complete: true, kind: "producer", profileFails: false } } }));

vi.mock("@/lib/producer-completeness", () => ({
  producerCompleteness: () => ({ missing: stateRef.current.complete ? [] : ["city"], priority: "green" }),
}));

vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn((url) => {
      if (url === "/producers/me/dashboard") {
        // The real payload (producer_me.py): no slug, no images, no categories.
        return Promise.resolve({
          data: {
            producer: { id: "7", name: "חוות ערוגות נועם", availability_state: "accepting_orders", vacation_until: null, status: stateRef.current.status, plan: "free" },
            favorites_count: 0,
            whatsapp_clicks_week: 0,
          },
        });
      }
      if (url === "/producers/me/analytics") return Promise.resolve({ data: null });
      if (url === "/producers/me") {
        if (stateRef.current.profileFails) return Promise.reject(new Error("network"));
        return Promise.resolve({
          data: { id: 7, name: "חוות ערוגות נועם", slug: "arugot-noam", status: stateRef.current.status, kind: stateRef.current.kind, images: [], categories: [] },
        });
      }
      return Promise.resolve({ data: [] });
    }),
    post: vi.fn(() => Promise.resolve({})),
    put: vi.fn(() => Promise.resolve({})),
  },
}));

beforeEach(() => {
  stateRef.current = { status: "approved", complete: true, kind: "producer", profileFails: false };
});


// MEH-3103: the «הלינק שלי» copy had no catch — a failed copy did nothing
// (a dead button and an unhandled rejection). It now says so. Mocks: the same
// real response shapes as DashboardSharePlacement.test.jsx.
describe("«שיתוף» — «הלינק שלי» copy feedback (MEH-3103)", () => {
  const setClipboard = (value) =>
    Object.defineProperty(navigator, "clipboard", { value, configurable: true });
  let errorSpy;
  beforeEach(() => {
    errorSpy = vi.spyOn(showToast, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
    delete navigator.clipboard;
  });

  it("copy succeeds → the label flips to «הועתק», the link is on the clipboard, no error", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    render(<SharePage />);
    fireEvent.click(await screen.findByTestId("vanity-copy"));
    await waitFor(() => expect(screen.getByTestId("vanity-copy").textContent).toBe("copied"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("/p/arugot-noam"));
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("copy fails → the share_error line under the link, and the label stays «העתק»", async () => {
    setClipboard(undefined);
    render(<SharePage />);
    fireEvent.click(await screen.findByTestId("vanity-copy"));
    expect((await screen.findByTestId("vanity-copy-failed")).textContent).toBe("share_error");
    expect(screen.getByTestId("vanity-copy").textContent).toBe("copy_cta");
  });

  it("the link starts a new line only before a slash, and is read whole", async () => {
    render(<SharePage />);
    expect(await screen.findByTestId("vanity-copy")).toHaveAccessibleDescription(/\/p\/arugot-noam$/);
    expect(screen.getByText("/arugot-noam")).toHaveClass("inline-block");
  });

  it("the link is shown without https:// and copied with it (MEH-4467)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    render(<SharePage />);
    const copy = await screen.findByTestId("vanity-copy");
    expect(copy).not.toHaveAccessibleDescription(/https?:/);
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/^https?:\/\/.+\/p\/arugot-noam$/)));
  });
});
