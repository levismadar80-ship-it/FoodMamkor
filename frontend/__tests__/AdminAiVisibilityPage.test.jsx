/**
 * /admin/ai-visibility, with the real he.json.
 * Review item 8: a run names only the models it asked, in Latin script, with
 * labelled numbers. Review item 5: when one model is over its limit the test
 * starts with the other and the toast says which limit (daily or monthly).
 * A failed run says what happened and what to do next.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Page from "@/app/[locale]/admin/ai-visibility/page";

const apiMock = vi.hoisted(() => ({ runs: [], down: false, claude: {}, models: ["gemini", "claude"], post: vi.fn() }));
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/api", () => ({
  default: {
    get: () =>
      apiMock.down ? Promise.reject(new Error("down")) : Promise.resolve({
        data: {
          usage: {
            gemini: { day: 12, month: 40, day_limit: 400, month_limit: 4000 },
            claude: { day: 120, month: 130, day_limit: 120, month_limit: 250, ...apiMock.claude },
          },
          models: apiMock.models,
          runs: apiMock.runs,
        },
      }),
    post: (...a) => apiMock.post(...a),
  },
}));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

const run = (over = {}) => ({
  id: "r1",
  business: "דבש הרמה",
  status: "done",
  answers: 10,
  gemini_calls: 10,
  claude_calls: 0,
  models: { gemini: { rate_pct: 30 } },
  error: null,
  created_at: "2026-12-15T08:00:00+00:00",
  ...over,
});

const renderPage = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <Page />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  apiMock.runs = [];
  apiMock.down = false;
  apiMock.claude = {};
  apiMock.models = ["gemini", "claude"];
  apiMock.post.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
});

describe("admin AI-visibility page", () => {
  it("names only the model a run asked, with labelled numbers", async () => {
    apiMock.runs = [run()];
    renderPage();
    const line = await screen.findByTestId("ai-visibility-run-gemini");
    expect(line.textContent).toBe("Gemini נשאל 10 פעמים, והזכיר את העסק ב-30% מהתשובות שהחזיר");
    expect(screen.queryByTestId("ai-visibility-run-claude")).toBeNull();
    expect(screen.getByTestId("ai-visibility-run").textContent).not.toMatch(/קלוד|של גוגל/);
  });

  it("a run in progress says so, and never «no answers»: its rates come at the end", async () => {
    apiMock.runs = [run({ status: "running", gemini_calls: 2, models: {} })];
    renderPage();
    const card = await screen.findByTestId("ai-visibility-run");
    expect(card).toHaveTextContent(he.admin.ai_visibility.status.running);
    expect(screen.queryByTestId("ai-visibility-run-gemini")).toBeNull();
  });

  it("each run shows its day, and done, failed and running do not look alike", async () => {
    apiMock.runs = ["done", "failed", "running"].map((status) => run({ id: status, status }));
    renderPage();
    const cards = await screen.findAllByTestId("ai-visibility-run");
    for (const card of cards) expect(card).toHaveTextContent("15.12.2026");
    const looks = screen.getAllByTestId("ai-visibility-run-status").map((el) => el.className);
    expect(new Set(looks).size).toBe(3);
    // A red with no step (`text-danger`) is no class at all: the line stayed black.
    expect(looks[1]).toMatch(/\btext-danger-\d00\b/);
  });

  it("a failed read shows the error with a retry that reads again", async () => {
    apiMock.down = true;
    renderPage();
    expect(await screen.findByTestId("ai-visibility-load-error")).toHaveTextContent(he.admin.ai_visibility.load_error);
    apiMock.down = false;
    fireEvent.click(screen.getByTestId("ai-visibility-load-error-retry"));
    expect(await screen.findByTestId("ai-visibility-usage")).toBeInTheDocument();
    expect(screen.queryByTestId("ai-visibility-load-error")).toBeNull();
  });

  it("shows the day's and the month's usage, each labelled", async () => {
    renderPage();
    expect((await screen.findByTestId("ai-visibility-usage-day")).textContent).toContain(
      "Claude 120 מתוך 120",
    );
    expect(screen.getByTestId("ai-visibility-usage-month").textContent).toContain(
      "Gemini 40 מתוך 4000 המותרות",
    );
  });

  it("a model with no question left says so before anyone starts a test", async () => {
    renderPage();
    expect(await screen.findByTestId("ai-visibility-limit-claude")).toHaveTextContent("Claude הגיע למגבלה היומית");
    expect(screen.queryByTestId("ai-visibility-limit-gemini")).toBeNull();
    // Above the button, so it is read before the press.
    const start = screen.getByRole("button", { name: he.admin.ai_visibility.start });
    const line = screen.getByTestId("ai-visibility-limit-claude");
    expect(line.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ["both limits used up: the month's", { month: 250 }, "Claude הגיע למגבלה החודשית"],
    ["one question left: nothing", { day: 119 }, null],
  ])("%s", async (_name, claude, text) => {
    apiMock.claude = claude;
    renderPage();
    await screen.findByTestId("ai-visibility-usage");
    const line = screen.queryByTestId("ai-visibility-limit-claude");
    expect(line?.textContent.includes(text) ?? null).toBe(text ? true : null);
  });

  it("a model that is not connected has no limit line", async () => {
    apiMock.models = ["gemini"];
    renderPage();
    await screen.findByTestId("ai-visibility-usage");
    expect(screen.queryByTestId("ai-visibility-limit-claude")).toBeNull();
  });

  it("a failed run says what happened and what to do next", async () => {
    apiMock.runs = [run({ status: "failed", error: "interrupted", models: {} })];
    renderPage();
    const row = await screen.findByTestId("ai-visibility-run");
    expect(row.textContent).toContain("אפשר להריץ אותה שוב");
    expect(row.textContent).toContain("נעצרה באמצע");
    expect(row.textContent).not.toContain("interrupted");
    // The run broke off before its rates were worked out: that says nothing
    // about whether the model answered.
    expect(screen.queryByTestId("ai-visibility-run-gemini")).toBeNull();
  });

  it("a run where no model answered says so", async () => {
    apiMock.runs = [run({ status: "failed", error: "no answers", models: {} })];
    renderPage();
    expect(await screen.findByTestId("ai-visibility-run-gemini")).toHaveTextContent("ולא החזיר אף תשובה");
  });

  it("a start with one model over its daily limit says so", async () => {
    apiMock.post.mockResolvedValue({
      data: { started: ["x"], models: ["gemini"], skipped: [{ model: "claude", limit: "day" }] },
    });
    renderPage();
    await screen.findByTestId("ai-visibility-usage");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: he.admin.ai_visibility.start }));
    await waitFor(() => expect(toastMock.info).toHaveBeenCalled());
    const msg = toastMock.info.mock.calls[0][0];
    expect(msg).toContain("רק עם Gemini");
    expect(msg).toContain("Claude הגיע למגבלה היומית");
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("a start with one model over its monthly limit says monthly", async () => {
    apiMock.post.mockResolvedValue({
      data: { started: ["x"], models: ["claude"], skipped: [{ model: "gemini", limit: "month" }] },
    });
    renderPage();
    await screen.findByTestId("ai-visibility-usage");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: he.admin.ai_visibility.start }));
    await waitFor(() => expect(toastMock.info).toHaveBeenCalled());
    expect(toastMock.info.mock.calls[0][0]).toContain("Gemini הגיע למגבלה החודשית");
  });
});
