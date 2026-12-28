/**
 * Sapir 16/12 (decision card): on desktop the AI assistant box sits in the
 * side column; below lg it stays under «שאלות נפוצות».
 * Both copies are in the DOM (one hidden per width), so their title ids must
 * differ and each section must be named by its own heading.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AssistantSidebar from "@/app/[locale]/producer/[id]/components/AssistantSidebar";
import BusinessQuestions from "@/app/[locale]/producer/[id]/components/BusinessQuestions";
import { SIDE_CARD_STICKY } from "@/components/ui/side-card";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { openBusinessChat } from "@/lib/business-chat";
import { BusinessChatDraftProvider } from "@/app/[locale]/producer/[id]/components/BusinessChatPrompt";

vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));
vi.mock("@/lib/business-chat", () => ({ openBusinessChat: vi.fn(), CHAT_INPUT_MAX: 500 }));

const PRODUCER = {
  id: "11111111-2222-3333-4444-555555555555",
  name: "פרדס הדגמה",
  status: "approved",
  phone: "0501234567",
  primary_contact_method: "whatsapp",
  payment_info: { methods: ["bit"], timing: null, note: null },
};

const wrap = (node, { preview = false } = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {preview ? <PreviewModeProvider>{node}</PreviewModeProvider> : node}
    </NextIntlClientProvider>,
  );

describe("assistant box in the desktop side column (Sapir 16/12)", () => {
  it("the side column holds the box", () => {
    wrap(<AssistantSidebar producer={PRODUCER} />);
    const aside = screen.getByTestId("assistant-sidebar");
    const box = within(aside).getByTestId("business-chat-prompt");
    expect(box).toBeInTheDocument();
  });

  it("a preview shows no box in the side column", () => {
    wrap(<AssistantSidebar producer={PRODUCER} />, { preview: true });
    expect(screen.queryByTestId("business-chat-prompt")).toBeNull();
  });

  it("the main-column copy is hidden at lg+", () => {
    wrap(<BusinessQuestions producer={PRODUCER} />);
    expect(screen.getByTestId("business-chat-prompt").className).toContain("lg:hidden");
  });

  it("both copies on one page: two distinct title ids, each section named by its own heading", () => {
    wrap(
      <>
        <BusinessQuestions producer={PRODUCER} />
        <AssistantSidebar producer={PRODUCER} />
      </>,
    );
    const boxes = screen.getAllByTestId("business-chat-prompt");
    expect(boxes).toHaveLength(2);
    const ids = boxes.map((b) => b.getAttribute("aria-labelledby"));
    expect(new Set(ids).size).toBe(2);
    for (const box of boxes) {
      const heading = within(box).getByRole("heading", { level: 3 });
      expect(heading.id).toBe(box.getAttribute("aria-labelledby"));
    }
  });

  // The contact card that made this column taller than a short window left it
  // (Sapir 28/12/2026), so it sticks as every other side card does.
  it("stays on screen the way every side column does", () => {
    wrap(<AssistantSidebar producer={PRODUCER} />);
    expect(screen.getByTestId("assistant-sidebar").firstElementChild.className).toBe(SIDE_CARD_STICKY);
  });

  it("shares one page draft between responsive copies and clears both after one submit", () => {
    const other = { ...PRODUCER, id: "22222222-3333-4444-5555-666666666666" };
    const copies = (producer) => (
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <BusinessChatDraftProvider producerId={producer.id}>
          <BusinessQuestions producer={producer} />
          <AssistantSidebar producer={producer} />
        </BusinessChatDraftProvider>
      </NextIntlClientProvider>
    );
    const { rerender } = render(copies(PRODUCER));
    const [mobile, desktop] = screen.getAllByTestId("business-chat-form");
    const mobileInput = within(mobile).getByTestId("business-chat-input");
    const desktopInput = within(desktop).getByTestId("business-chat-input");
    const question = "שאלה לדוגמה";
    fireEvent.change(mobileInput, { target: { value: question } });
    expect(desktopInput).toHaveValue(question);
    expect(openBusinessChat).not.toHaveBeenCalled();
    // A breakpoint change reveals the desktop copy; submit through that copy.
    fireEvent.submit(desktop);
    expect(openBusinessChat).toHaveBeenCalledOnce();
    expect(openBusinessChat).toHaveBeenCalledWith(expect.objectContaining({ id: PRODUCER.id, ask: question }), "page");
    expect(mobileInput).toHaveValue("");
    expect(desktopInput).toHaveValue("");

    fireEvent.change(desktopInput, { target: { value: question } });
    rerender(copies(other));
    expect(screen.getAllByTestId("business-chat-input").map((input) => input.value)).toEqual(["", ""]);
    rerender(copies(PRODUCER));
    expect(screen.getAllByTestId("business-chat-input").map((input) => input.value)).toEqual(["", ""]);
    expect(openBusinessChat).toHaveBeenCalledOnce();
  });
});
