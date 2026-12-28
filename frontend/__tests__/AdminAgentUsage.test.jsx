// Refs MEH-2109: the admin card «סוכני AI באתר». 12/12/2026: questions by AI
// assistants, not every request; what was left out is said, not hidden.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AdminAgentUsage from "../components/admin/AdminAgentUsage";

function renderCard(usage) {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AdminAgentUsage usage={usage} />
    </NextIntlClientProvider>,
  );
}

const EMPTY = "אף סוכן AI לא שאל את האתר ב-30 הימים האחרונים.";

describe("AdminAgentUsage", () => {
  it("0 questions and nothing left out: the empty line only", () => {
    renderCard({ questions: 0, active_days: 0, assistants: [], tools: [], left_out: { ours: 0, other: 0 }, since: null });
    expect(screen.getByText(EMPTY)).toBeTruthy();
    expect(screen.queryByText("לפי סוכן")).toBeNull();
    expect(screen.queryByText(/לא נספר/)).toBeNull();
  });

  it("no usage field at all (older backend): the empty state, not a crash", () => {
    renderCard(undefined);
    expect(screen.getByText(EMPTY)).toBeTruthy();
  });

  it("0 questions but admin-server and script calls: still empty, and says what was left out", () => {
    renderCard({ questions: 0, active_days: 0, assistants: [], tools: [], left_out: { ours: 48, other: 1 } });
    expect(screen.getByText(EMPTY)).toBeTruthy();
    expect(screen.getByText("48 שאלות שלנו לא נספרו: עבודה בכלי המנהל.")).toBeTruthy();
    expect(screen.getByText("שאלה אחת של סקריפט או תוכנה שלא זוהתה כסוכן AI לא נספרה.")).toBeTruthy();
  });

  it("1 question: the singular total, the assistant and the kind of question in Hebrew", () => {
    renderCard({
      questions: 1,
      active_days: 1,
      assistants: [{ name: "Claude", count: 1 }],
      tools: [{ name: "get_business", count: 1 }],
    });
    expect(screen.getByText("שאלה אחת, ביום אחד מתוך 30")).toBeTruthy();
    expect(screen.getByText("Claude")).toBeTruthy();
    expect(screen.getByText("פתיחת דף עסק")).toBeTruthy();
  });

  it("many questions: every assistant and kind in the given order; an unknown tool keeps its name", () => {
    renderCard({
      questions: 12,
      active_days: 4,
      assistants: [{ name: "Claude", count: 9 }, { name: "ChatGPT", count: 3 }],
      tools: [
        { name: "search_businesses", count: 5 },
        { name: "quote_order", count: 4 },
        { name: "list_my_orders", count: 3 },
      ],
    });
    expect(screen.getByText("12 שאלות, ב-4 ימים מתוך 30")).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Claude9", "ChatGPT3", "חיפוש עסקים5", "חישוב מחיר להזמנה4", "list_my_orders3"]);
  });

  it("a window only partly counted: says from which day", () => {
    renderCard({ questions: 2, active_days: 1, assistants: [{ name: "Claude", count: 2 }], tools: [], since: "2026-12-13" });
    expect(screen.getByText("הספירה הזאת התחילה ב-13 בדצמבר, ולכן הימים שלפני כן לא מופיעים.")).toBeTruthy();
  });
});
