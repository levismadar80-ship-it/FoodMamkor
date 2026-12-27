/** MEH-4467: someone with an allergy is told to talk to the business before ordering. */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";
import OrderSheetAllergy from "@/components/public/OrderSheetAllergy";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";

vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));

const show = (producer, { locale = "he", preview = false } = {}) => {
  const line = <OrderSheetAllergy producer={{ id: "p1", name: "מאפייה", ...producer }} />;
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en}>
      {preview ? <PreviewModeProvider>{line}</PreviewModeProvider> : line}
    </NextIntlClientProvider>,
  );
};
const link = () => screen.queryByTestId("order-sheet-allergy-link");

describe("OrderSheetAllergy", () => {
  beforeEach(() => vi.mocked(trackPrimaryCtaClick).mockReset());

  it("says it in full, and the words open the business's own channel", () => {
    show({ primary_contact_method: "whatsapp", phone: "0521234567" });
    expect(screen.getByTestId("order-sheet-allergy").textContent).toBe("יש אלרגיה? דברו עם בית העסק לפני שמזמינים.");
    expect(link().getAttribute("href")).toContain("972521234567");
    fireEvent.click(link());
    expect(trackPrimaryCtaClick).toHaveBeenCalledWith("p1", "whatsapp");
  });

  it("an order form is not a place to ask: the phone instead", () => {
    show({ primary_contact_method: "external_order", external_order_form: "https://forms.example.com/a", phone: "04-6701234" });
    expect(link().getAttribute("href")).toBe("tel:046701234");
  });

  it.each([
    ["whatsapp", { phone: "0521234567" }],
    ["instagram", { instagram: "bakery" }],
  ])("%s opens in a new tab, so what she typed stays", (method, fields) => {
    show({ primary_contact_method: method, ...fields });
    expect(link().getAttribute("target")).toBe("_blank");
  });

  it("a landline with WhatsApp as the default channel: a call", () => {
    show({ phone: "04-6701234" });
    expect(link().getAttribute("href")).toBe("tel:046701234");
  });

  it("only a website: the line stays, with no link", () => {
    show({ primary_contact_method: "website", website: "https://bakery.example.com" });
    expect(screen.getByTestId("order-sheet-allergy")).toBeTruthy();
    expect(link()).toBeNull();
  });

  it("the owner's preview: the words, with no link", () => {
    show({ primary_contact_method: "whatsapp", phone: "0521234567" }, { preview: true });
    expect(screen.getByTestId("order-sheet-allergy").textContent).toContain("דברו עם בית העסק");
    expect(link()).toBeNull();
  });

  it("in English", () => {
    show({ phone: "0521234567" }, { locale: "en" });
    expect(screen.getByTestId("order-sheet-allergy").textContent).toBe("Have an allergy? Talk to the business before you order.");
  });
});
