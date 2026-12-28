/**
 * MEH-4467 — a read that failed is not a thing that does not exist. On a weak
 * connection, a 429 or a 5xx these pages said «האירוע לא נמצא», or told a
 * business that its preview link is dead. Each page, each kind of failure:
 *   no answer / 429 / 503 / 401 → «did not load» + retry, never the not-found words
 *   404                    → the not-found state, no retry
 *   retry that answers     → asked again, and the message is gone
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import api from "@/lib/api";
import { isRefusal } from "@/lib/errors";
import DraftPreviewClient from "@/app/[locale]/draft-preview/[token]/DraftPreviewClient";
import EventDetailClient from "@/app/[locale]/events/[id]/EventDetailClient";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";
import OAuthAuthorizeClient from "@/app/[locale]/oauth/authorize/OAuthAuthorizeClient";
import { useProducerActivities } from "@/app/[locale]/producer/[id]/hooks/useProducerActivities";
import { useProducerData } from "@/app/[locale]/producer/[id]/hooks/useProducerData";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/sentry-capture", () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next-intl", () => ({
  useTranslations: (ns) => Object.assign((k) => `${ns}.${k}`, { rich: (k) => `${ns}.${k}`, has: () => true }),
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  // eslint-disable-next-line design-system/no-html-anchor -- the stand-in for the real Link
  Link: ({ children, href, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/x",
}));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: null, loading: false }),
  useOptionalAuth: () => ({ user: null, loading: false }),
}));
vi.mock("@/app/[locale]/producer/[id]/ProducerDetail", () => ({ default: () => null }));

const NO_ANSWER = new Error("Network Error");
const answered = (status) => Object.assign(new Error(String(status)), { response: { status, data: {} } });

const PAGES = [
  ["draft preview", () => <DraftPreviewClient token="t" />, "draft-preview-load-failed", "draft_preview.invalid.title", "get"],
  ["event", () => <EventDetailClient />, "event-load-failed", "events.detail.not_found", "get"],
  ["experience", () => <ExperienceDetailClient />, "experience-load-failed", "experiences.detail.not_found", "get"],
  ["group buy", () => <GroupBuyDetailClient />, "group-buy-load-failed", "not_found_title", "get"],
  ["AI app permission", () => <OAuthAuthorizeClient />, "oauth-load-failed", "oauth_authorize.invalid_title", "post"],
];

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
});

describe.each(PAGES)("%s", (_name, page, failedId, missingWords, method) => {
  it.each([
    ["no answer", NO_ANSWER],
    ["429", answered(429)],
    ["503", answered(503)],
    ["401", answered(401)],
  ])("%s: says it did not load, never that it does not exist", async (_kind, err) => {
    api[method].mockRejectedValue(err);
    render(page());
    expect(await screen.findByTestId(failedId)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(missingWords);
  });

  it("404: the not-found state, with no retry", async () => {
    api[method].mockRejectedValue(answered(404));
    render(page());
    await waitFor(() => expect(document.body.textContent).toContain(missingWords));
    expect(screen.queryByTestId(failedId)).toBeNull();
  });

  it("retry asks again and drops the message", async () => {
    api[method].mockRejectedValue(NO_ANSWER);
    render(page());
    const retry = await screen.findByTestId(`${failedId}-retry`);
    api[method].mockClear();
    api[method].mockRejectedValue(answered(404));
    fireEvent.click(retry);
    await waitFor(() => expect(document.body.textContent).toContain(missingWords));
    expect(api[method]).toHaveBeenCalled();
    expect(screen.queryByTestId(failedId)).toBeNull();
  });
});

describe("the business page's own read (useProducerData)", () => {
  const read = () => renderHook(() => useProducerData({ params: { id: "x-1" }, initialProducer: null }));

  it("no answer: failed, not missing; a retry that answers clears it", async () => {
    api.get.mockRejectedValue(NO_ANSWER);
    const { result } = read();
    await waitFor(() => expect(result.current.failed).toBe(true));
    api.get.mockResolvedValue({ data: { id: "x-1", name: "רוח השדה" } });
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.producer?.id).toBe("x-1"));
    expect(result.current.failed).toBe(false);
  });

  it("404: missing, not failed", async () => {
    api.get.mockRejectedValue(answered(404));
    const { result } = read();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ producer: null, failed: false });
  });
});

describe("a group buy the server already drew", () => {
  const GB = { id: "x-1", title: "שמן זית", status: "open", producer_id: "p", min_participants: 5, current_participants: 1, price_per_unit: 10, unit: "יחידה" };
  // The page is up; only a real «gone» may take it down.
  it.each([["no answer", NO_ANSWER], ["401", answered(401)], ["503", answered(503)]])("%s on a refresh: stays", async (_kind, err) => {
    api.get.mockRejectedValue(err);
    render(<GroupBuyDetailClient initialGroupBuy={GB} />);
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    await act(() => Promise.resolve()); // the refused read settles
    expect(document.body.textContent).toContain("שמן זית");
    expect(screen.queryByTestId("group-buy-load-failed")).toBeNull();
  });
});

describe("isRefusal", () => {
  it.each([400, 403, 404, 410, 422])("%s is the server's answer", (status) => expect(isRefusal(answered(status))).toBe(true));
  it.each([401, 408, 429, 500, 502, 503])("%s says nothing about the thing itself", (status) => expect(isRefusal(answered(status))).toBe(false));
  it("nor a web page from a proxy in front of us (Vercel's bot challenge)", () => {
    const page = Object.assign(new Error("403"), { response: { status: 403, data: "<!doctype html><title>Checkpoint</title>" } });
    expect(isRefusal(page)).toBe(false);
  });
  it("neither does no answer at all", () => {
    expect(isRefusal(NO_ANSWER)).toBe(false);
    expect(isRefusal(undefined)).toBe(false);
  });
});

// Review 24/12: the server's copy can be a minute old, so the refetch may be the
// first to hear that the owner cancelled.
describe("a page the server already drew, and the refetch says it is gone", () => {
  it.each([
    ["event", <EventDetailClient key="e" initialEvent={{ id: "x-1", title: "יום קטיף" }} />, "events.detail.not_found"],
    ["experience", <ExperienceDetailClient key="x" initialExperience={{ id: "x-1", title: "סדנת לחם" }} />, "experiences.detail.not_found"],
  ])("%s: comes down", async (_name, page, words) => {
    api.get.mockImplementation((url) => (/x-1$/.test(url) ? Promise.reject(answered(404)) : Promise.resolve({ data: [] })));
    render(page);
    await waitFor(() => expect(document.body.textContent).toContain(words));
  });
});

describe("a group buy that is gone", () => {
  it("stays gone when a later 30-second read merely fails", async () => {
    vi.useFakeTimers();
    try {
      api.get.mockRejectedValueOnce(answered(404)).mockRejectedValue(NO_ANSWER);
      render(<GroupBuyDetailClient />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(document.body.textContent).toContain("not_found_title");
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      expect(api.get.mock.calls.length).toBeGreaterThan(1);
      expect(document.body.textContent).toContain("not_found_title");
      expect(screen.queryByTestId("group-buy-load-failed")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("«נסו שוב» on a business page", () => {
  it("reads its events, workshops and group buys again, and waits for them", async () => {
    api.get.mockRejectedValue(NO_ANSWER);
    const { result, rerender } = renderHook(({ attempt }) => useProducerActivities({ producerId: "p", attempt }), { initialProps: { attempt: 0 } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.events).toEqual([]);
    api.get.mockResolvedValue({ data: [{ id: "e" }] });
    rerender({ attempt: 1 });
    expect(result.current.ready).toBe(false);
    await waitFor(() => expect(result.current.events).toEqual([{ id: "e" }]));
    expect(result.current.ready).toBe(true);
  });
});
