/**
 * MEH-4410 (Sapir 07/12, decision card): «שאלות נפוצות» and the AI
 * assistant are one question block on the business page; since 26/12 one box,
 * the assistant its last row. Every cell of (FAQ 0 / 1+) ×
 * (assistant shown / hidden), plus the FAQ's «עוד שאלות» closed and open.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import BusinessQuestions from "@/app/[locale]/producer/[id]/components/BusinessQuestions";
import { PreviewModeProvider } from "@/lib/preview-mode";

vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

// No delivery section on the page and one payment answer → one FAQ question.
const WITH_FAQ = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "פרדס הדגמה",
  status: "approved",
  phone: "0501234567",
  primary_contact_method: "whatsapp",
  payment_info: { methods: ["bit"], timing: null, note: null },
};
// Delivery shown in its own section, no payment, no owner questions → no FAQ.
const NO_FAQ = { ...WITH_FAQ, offers_delivery: true, payment_info: null };

const renderBlock = (producer, { preview = false } = {}) => {
  const block = <BusinessQuestions producer={producer} />;
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {preview ? <PreviewModeProvider>{block}</PreviewModeProvider> : block}
    </NextIntlClientProvider>,
  );
};

/** The rows of the questions' box, top to bottom. */
const rowsInOrder = () =>
  within(screen.getByTestId("question-chips"))
    .getAllByTestId(/^(quick-answer|question-link|more-questions|business-chat-prompt)$/)
    .map((el) => el.dataset.testid);

describe("one question block: «שאלות נפוצות» then the assistant (MEH-4410)", () => {
  it("FAQ + assistant: one box, the assistant its last row", () => {
    const { container } = renderBlock(WITH_FAQ);
    const faq = container.querySelector("#section-faq");
    const row = screen.getByTestId("business-chat-prompt");
    expect(faq).toContainElement(row);
    expect(rowsInOrder()).toEqual(["quick-answer", "question-link", "business-chat-prompt"]);
    expect(container.children).toHaveLength(1);
    expect(screen.getByRole("heading", { name: he.whatsapp.question_chips.common_questions })).toBeInTheDocument();
    // A row, not a second framed card; at lg+ the side column has the assistant.
    expect(row.className).not.toMatch(/(^| )border( |$)/);
    expect(row.className).toContain("lg:hidden");
  });

  // DESIGN.md «Question rows»: whatever its source, a question that opens to
  // its answer is a FaqRow in the one FaqList, and one that leaves for WhatsApp
  // stands after all of them.
  it("every question is a row of the one box: answers first, then WhatsApp", () => {
    renderBlock({
      ...WITH_FAQ,
      custom_questions: ["ש1"],
      faqs: [{ id: 7, question: "יש חניה?", answer: "כן" }],
    });
    // No delivery data: the delivery question leaves for WhatsApp too.
    expect(rowsInOrder()).toEqual(["quick-answer", "quick-answer", "question-link", "more-questions", "business-chat-prompt"]);
    screen.getAllByTestId("quick-answer").forEach((q) => expect(q.tagName).toBe("DETAILS"));
  });

  it("assistant only (no FAQ question left): just the box, as before", () => {
    const { container } = renderBlock(NO_FAQ);
    expect(container.querySelector("#section-faq")).toBeNull();
    expect(screen.getByTestId("business-chat-prompt").className).toMatch(/(^| )border( |$)/);
    expect(container.children).toHaveLength(1);
  });

  it("FAQ only (preview, no assistant): the FAQ section alone", () => {
    const { container } = renderBlock(WITH_FAQ, { preview: true });
    expect(container.querySelector("#section-faq")).not.toBeNull();
    expect(screen.queryByTestId("business-chat-prompt")).toBeNull();
  });

  it("FAQ only (not approved yet): the FAQ section alone", () => {
    const { container } = renderBlock({ ...WITH_FAQ, status: "pending" });
    expect(container.querySelector("#section-faq")).not.toBeNull();
    expect(screen.queryByTestId("business-chat-prompt")).toBeNull();
  });

  it("neither: nothing at all", () => {
    const { container } = renderBlock({ ...NO_FAQ, status: "pending" });
    expect(container.children).toHaveLength(0);
  });

  it("many FAQ questions, «עוד שאלות» closed then open: the assistant stays last", () => {
    renderBlock({ ...WITH_FAQ, custom_questions: ["ש1", "ש2", "ש3", "ש4"] });
    const links = () => screen.getAllByTestId("question-link").length;
    const last = () => rowsInOrder().at(-1);
    const closedCount = links();
    expect(last()).toBe("business-chat-prompt");
    fireEvent.click(screen.getByTestId("more-questions"));
    expect(links()).toBeGreaterThan(closedCount);
    // The rows it opened follow the button, so the next Tab reaches them.
    expect(rowsInOrder().indexOf("more-questions")).toBe(3);
    expect(last()).toBe("business-chat-prompt");
  });
});
