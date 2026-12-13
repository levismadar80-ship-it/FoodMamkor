/**
 * MEH-4410 (Sapir 07/12, decision card): «שאלות נפוצות» and the AI
 * assistant's box are one question block on the business page — the FAQ
 * section, then the box right under it. Every cell of (FAQ 0 / 1+) ×
 * (assistant shown / hidden), plus the FAQ's «עוד שאלות» closed and open.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

describe("one question block: «שאלות נפוצות» then the assistant (MEH-4410)", () => {
  it("FAQ + assistant: the FAQ section, then the box as its next sibling", () => {
    const { container } = renderBlock(WITH_FAQ);
    const faq = container.querySelector("#section-faq");
    const box = screen.getByTestId("business-chat-prompt");
    expect(faq).not.toBeNull();
    expect(faq.nextElementSibling).toBe(box);
    expect(screen.getByRole("heading", { name: he.whatsapp.question_chips.common_questions })).toBeInTheDocument();
    // Joined, not 8 apart: the sibling rule tightens the gap.
    expect(box.className).toContain("[#section-faq+&]:mt-4");
  });

  it("assistant only (no FAQ question left): just the box, as before", () => {
    const { container } = renderBlock(NO_FAQ);
    expect(container.querySelector("#section-faq")).toBeNull();
    expect(screen.getByTestId("business-chat-prompt")).toBeInTheDocument();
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

  it("many FAQ questions, «עוד שאלות» closed then open: the box stays right under the section", () => {
    const many = { ...WITH_FAQ, custom_questions: ["ש1", "ש2", "ש3", "ש4"] };
    const { container } = renderBlock(many);
    const faq = container.querySelector("#section-faq");
    const box = screen.getByTestId("business-chat-prompt");
    const more = screen.getByTestId("more-questions");
    const closedCount = faq.querySelectorAll("li").length;
    expect(faq.nextElementSibling).toBe(box);
    fireEvent.click(more);
    expect(faq.querySelectorAll("li").length).toBeGreaterThan(closedCount);
    expect(faq.nextElementSibling).toBe(box);
  });
});
