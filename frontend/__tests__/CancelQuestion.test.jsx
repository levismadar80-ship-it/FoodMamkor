/**
 * MEH-4467: «אפשר לבטל הזמנה?» on the business page, with the real texts of
 * both languages: every number of hours a business can choose reads as a
 * sentence, and the server's 0 is an answer, not a missing one.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
  trackContactClick: vi.fn(),
}));

import he from "../messages/he.json";
import en from "../messages/en.json";
import WhatsAppQuestionChips from "@/components/WhatsAppQuestionChips";

const MESSAGES = { he, en };
const show = (hours, locale = "he") =>
  render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="Asia/Jerusalem">
      <WhatsAppQuestionChips producer={{ id: 1, name: "מאפייה", primary_contact_method: "email", order_cancel_cutoff_hours: hours }} />
    </NextIntlClientProvider>,
  );

const REST = " המועד, כל עוד היא לא מוכנה.";

describe("«אפשר לבטל הזמנה?»", () => {
  it.each([
    [0, "כן, בעמוד ההזמנה, עד תחילת"],
    [1, "כן, בעמוד ההזמנה, עד שעה לפני"],
    [2, "כן, בעמוד ההזמנה, עד שעתיים לפני"],
    [24, "כן, בעמוד ההזמנה, עד 24 שעות לפני"],
    [48, "כן, בעמוד ההזמנה, עד 48 שעות לפני"],
    [72, "כן, בעמוד ההזמנה, עד 3 ימים לפני"],
    [96, "כן, בעמוד ההזמנה, עד 4 ימים לפני"],
    [120, "כן, בעמוד ההזמנה, עד 5 ימים לפני"],
    [168, "כן, בעמוד ההזמנה, עד שבוע לפני"],
  ])("%i hours", (hours, start) => {
    show(hours);
    expect(screen.getByTestId("cancel-answer").textContent).toBe(start + REST);
  });

  it("English", () => {
    show(24, "en");
    expect(screen.getByTestId("cancel-answer").textContent).toBe(
      "Yes, on the order page, up to 24 hours before its time, as long as it is not ready yet.",
    );
  });

  it("the page's only answer is open; a business with no site orders has no section", () => {
    const { unmount } = show(24);
    expect(screen.getByTestId("cancel-answer")).toBeVisible();
    unmount();
    expect(show(null).container.innerHTML).toBe("");
  });
});
