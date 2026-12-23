/**
 * MEH-3107: the dashboard's own reviews page — reviews with no reply first,
 * a reply saved in place, and the 0 / 1 / many × reply-form closed / open
 * states. The «ביקורות» tile in «כלים» links here (not the public page).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import fs from "node:fs";
import { SWRConfig } from "swr";
import ReviewsPage from "@/app/[locale]/producer/dashboard/reviews/page";

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("@/lib/auth-context", () => {
  const user = { id: 1, role: "producer" };
  return { useAuth: () => ({ user, loading: false }) };
});
vi.mock("next-intl", () => {
  const t = (key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key);
  t.rich = t;
  return { useLocale: () => "he", useTranslations: () => t };
});

const { reviewsRef, failRef, meRef, meHold, putMock } = vi.hoisted(() => ({
  reviewsRef: { current: [] },
  // MEH-4503: a promise that /producers/me answers with, to hold the page
  // before the business is known.
  meHold: { current: null },
  failRef: { current: false },
  meRef: { current: { id: "p1" } },
  putMock: { fn: null },
}));
vi.mock("@/lib/api", () => {
  const put = vi.fn((url, body) =>
    Promise.resolve({ data: { ...reviewsRef.current.find((r) => url.includes(r.id)), reply: body.reply } }),
  );
  putMock.fn = put;
  return {
    default: {
      get: vi.fn((url) => {
        if (failRef.current) return Promise.reject(new Error("boom"));
        if (url === "/producers/me") return meHold.current ?? Promise.resolve({ data: meRef.current });
        if (url === "/reviews") return Promise.resolve({ data: reviewsRef.current });
        return Promise.resolve({ data: null });
      }),
      put,
    },
  };
});

// MEH-3536: the page reads through the shared SWR cache, which outlives a
// test's render. Each render gets an empty cache so one case's reviews never
// answer the next case's request.
const FreshCache = ({ children }) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
);
const renderPage = () => render(<ReviewsPage />, { wrapper: FreshCache });

const review = (id, reply = null) => ({
  id, user_name: `לקוחה ${id}`, stars: 5, body: `גוף ${id}`,
  created_at: "2026-11-10T10:00:00Z", reply, reply_at: reply ? "2026-11-11T10:00:00Z" : null,
});

describe("dashboard reviews page (MEH-3107)", () => {
  beforeEach(() => {
    failRef.current = false;
    meRef.current = { id: "p1" };
    meHold.current = null;
  });

  it("0 reviews: the owner empty state, no list, no summary", async () => {
    reviewsRef.current = [];
    renderPage();
    expect(await screen.findByText("owner_empty_title")).toBeInTheDocument();
    expect(screen.queryByTestId("owner-review")).toBeNull();
    expect(screen.queryByTestId("owner-reviews-summary")).toBeNull();
  });

  it("1 review, form closed → open: «הוספת תגובה» opens the reply box", async () => {
    reviewsRef.current = [review("a")];
    renderPage();
    const rows = await screen.findAllByTestId("owner-review");
    expect(rows).toHaveLength(1);
    expect(screen.getByTestId("owner-reviews-summary").textContent).toContain('"unanswered":1,"total":1');
    expect(within(rows[0]).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(rows[0]).getByText("reply_add"));
    expect(within(rows[0]).getByRole("textbox")).toBeInTheDocument();
  });

  // 23/12: dir="ltr" on the element that carries the margin put the gap on the
  // far side, so the name and the date ran together.
  it("the date's gap is on the name's side: only the date itself is left-to-right", async () => {
    reviewsRef.current = [review("a")];
    renderPage();
    const row = await screen.findByTestId("owner-review");
    const date = within(row).getByText(/2026/);
    expect(date).toHaveAttribute("dir", "ltr");
    const gap = within(row).getByText((_, el) => el.matches(".ms-2") && el.textContent.includes("2026"));
    expect(gap).toContainElement(date);
    expect(gap).not.toBe(date);
    expect(gap).not.toHaveAttribute("dir");
  });

  it("many: unanswered first, newest first inside each group", async () => {
    // API order = newest first: c (answered), b (open), a (answered), d (open)
    reviewsRef.current = [review("c", "תודה"), review("b"), review("a", "תודה"), review("d")];
    renderPage();
    const rows = await screen.findAllByTestId("owner-review");
    expect(rows.map((r) => r.textContent.match(/גוף (\w)/)[1])).toEqual(["b", "d", "c", "a"]);
    expect(rows.map((r) => r.dataset.answered)).toEqual(["false", "false", "true", "true"]);
    expect(screen.getByTestId("owner-reviews-summary").textContent).toContain('"unanswered":2,"total":4');
  });

  it("many, form open: saving a reply PUTs it and the row stays in place, counted as answered", async () => {
    reviewsRef.current = [review("b"), review("c", "תודה")];
    renderPage();
    const rows = await screen.findAllByTestId("owner-review");
    fireEvent.click(within(rows[0]).getByText("reply_add"));
    fireEvent.change(within(rows[0]).getByRole("textbox"), { target: { value: "תודה רבה!" } });
    fireEvent.click(within(rows[0]).getByText("reply_save"));
    // The shown reply block, not the textarea (which also holds the text
    // until the save lands and is then removed).
    expect(await within(rows[0]).findByTestId("review-reply")).toHaveTextContent("תודה רבה!");
    expect(putMock.fn).toHaveBeenCalledWith("/reviews/b/reply", { reply: "תודה רבה!" });
    const after = screen.getAllByTestId("owner-review");
    expect(after[0].textContent).toContain("גוף b");
    expect(screen.getByTestId("owner-reviews-summary").textContent).toContain('"unanswered":0,"total":2');
  });

  it("a failed load shows the retry row, not an empty state", async () => {
    failRef.current = true;
    renderPage();
    expect(await screen.findByTestId("owner-reviews-error")).toBeInTheDocument();
    expect(screen.queryByText("owner_empty_title")).toBeNull();
  });

  // MEH-3536: the retry button asks again, and the list arrives.
  it("a failed load, then «retry»: the list loads", async () => {
    failRef.current = true;
    reviewsRef.current = [review("a")];
    renderPage();
    const retry = within(await screen.findByTestId("owner-reviews-error")).getByText("section_errors.retry_cta");
    failRef.current = false;
    fireEvent.click(retry);
    expect(await screen.findAllByTestId("owner-review")).toHaveLength(1);
    expect(screen.queryByTestId("owner-reviews-error")).toBeNull();
  });

  // MEH-3536 review: a business answer with no id must not leave the skeleton
  // up forever.
  it("/producers/me without an id shows the retry row, not an endless skeleton", async () => {
    meRef.current = {};
    renderPage();
    expect(await screen.findByTestId("owner-reviews-error")).toBeInTheDocument();
  });

  it("before /producers/me answers: one placeholder and no request card; after it, the card, still one placeholder (MEH-4503)", async () => {
    // The request card (≈310px on a phone) mounts only once /producers/me
    // answers. A list skeleton already on screen was pushed down by it (CLS
    // 0.24 on staging). The page holds one placeholder of its own until then,
    // replaced rather than moved.
    let answer;
    meHold.current = new Promise((resolve) => { answer = resolve; });
    let releaseList;
    reviewsRef.current = [];
    const listHeld = new Promise((resolve) => { releaseList = resolve; });
    const api = (await import("@/lib/api")).default;
    const realGet = api.get.getMockImplementation();
    api.get.mockImplementation((url, ...rest) =>
      url === "/reviews" ? listHeld.then(() => ({ data: [] })) : realGet(url, ...rest),
    );
    try {
      renderPage();
      const [first] = screen.getAllByRole("status");
      expect(screen.getAllByRole("status")).toHaveLength(1);
      expect(screen.queryByTestId("owner-reviews-request")).toBeNull();
      answer({ data: { id: "p1", status: "approved" } });
      expect(await screen.findByTestId("owner-reviews-request")).toBeInTheDocument();
      // The list is still on its way: its placeholder sits below the card.
      const request = screen.getByTestId("owner-reviews-request");
      const busy = screen.getAllByRole("status").filter((el) => !request.contains(el));
      expect(busy).toHaveLength(1);
      // Replaced, not moved: the first placeholder left the page. Kept, it
      // would be the box the card pushed down.
      expect(first.isConnected).toBe(false);
      releaseList();
      expect(await screen.findByText("owner_empty_title")).toBeInTheDocument();
    } finally {
      api.get.mockImplementation(realGet);
    }
  });

  it("the «ביקורות» tile in «כלים» links here, not to the public page", () => {
    const src = fs.readFileSync("app/[locale]/producer/dashboard/tools/page.js", "utf8");
    expect(src).toContain('href="/producer/dashboard/reviews"');
    expect(src).not.toContain("#reviews`}");
  });
});
