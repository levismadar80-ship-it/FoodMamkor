/**
 * MEH-4573 — «מענה אוטומטי בוואטסאפ»: a ready greeting with the order link,
 * to paste into WhatsApp Business.
 *
 * States: no business name or link → no card / closed → only the title /
 * open → the message with the business name and the ?src=wa link, «העתקה»
 * only (no «שליחה בוואטסאפ»: she pastes it, she does not send it), and the
 * three steps. Rendered with the real he.json.
 *
 * Discrimination: drop copyOnly → the «no send button» case goes red; build
 * the link without ?src=wa → the link case goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const copyOrThrow = vi.fn();
vi.mock("@/lib/clipboard", () => ({ copyOrThrow: (...a) => copyOrThrow(...a) }));

import WhatsAppGreetingCard from "@/components/dashboard/orders/WhatsAppGreetingCard";
import { SITE_URL } from "@/lib/env";

const business = { id: "b1", name: "המאפייה של דנה", slug: "dana-bakery" };

function renderCard(b = business) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <WhatsAppGreetingCard business={b} />
    </NextIntlClientProvider>,
  );
}

describe("WhatsAppGreetingCard", () => {
  beforeEach(() => copyOrThrow.mockReset().mockResolvedValue(undefined));

  it("no business name → no card", () => {
    renderCard({ id: "b1", name: null, slug: "x" });
    expect(screen.queryByTestId("wa-greeting")).toBeNull();
  });

  it("closed: only the title, no message", () => {
    renderCard();
    expect(screen.getByTestId("wa-greeting")).toHaveTextContent("מענה אוטומטי בוואטסאפ");
    expect(screen.queryByTestId("wa-greeting-text")).toBeNull();
  });

  it("open: the business name, the order link with ?src=wa, copy only, three steps", async () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /מענה אוטומטי בוואטסאפ/ }));
    const text = screen.getByTestId("wa-greeting-text").textContent;
    expect(text).toContain("שלום, הגעתם להמאפייה של דנה.");
    expect(text).toContain(`${SITE_URL}/dana-bakery?src=wa`);
    expect(text).not.toMatch(/!/);
    expect(screen.queryByTestId("wa-greeting-whatsapp")).toBeNull();
    expect(screen.getByTestId("wa-greeting-steps").querySelectorAll("li")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("wa-greeting-copy"));
    await waitFor(() => expect(copyOrThrow).toHaveBeenCalledWith(text));
  });
});
