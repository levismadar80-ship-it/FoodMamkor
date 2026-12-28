/**
 * MEH-4467 (Sapir 28/12) — the description under the name: two
 * lines, «עוד» only where text is really hidden, and the whole text stays in
 * the page. Matrix: fits / cut × closed / open.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import BusinessTagline from "@/app/[locale]/producer/[id]/components/BusinessTagline";

const TEXT = "תערובות צמחי מרפא לחליטה, לשגרת היום, לפני השינה ועוד. משלוחים לכל הארץ.";
// jsdom has no layout: the two heights the component compares are given.
const heights = (scroll, client) => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(scroll);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(client);
};
const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <BusinessTagline text={TEXT} />
    </NextIntlClientProvider>,
  );

afterEach(() => vi.restoreAllMocks());

describe("BusinessTagline", () => {
  it("fits in two lines: no button", () => {
    heights(52, 52);
    show();
    expect(screen.getByTestId("business-tagline")).toHaveTextContent(TEXT);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("cut: «עוד» opens the whole text, «פחות» closes it, the focus stays", () => {
    heights(104, 52);
    show();
    const text = screen.getByTestId("business-tagline");
    const button = screen.getByRole("button", { name: "קראו עוד" });
    expect(text).toHaveTextContent(TEXT);
    expect(text.className).toContain("line-clamp-2");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", text.id);

    button.focus();
    fireEvent.click(button);
    expect(text.className).not.toContain("line-clamp");
    expect(screen.getByRole("button", { name: "הצגת פחות" })).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(button);
    expect(text.className).toContain("line-clamp-2");
  });
});
