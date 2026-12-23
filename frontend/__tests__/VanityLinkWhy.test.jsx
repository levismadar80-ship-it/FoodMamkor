import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import VanityLinkCard from "@/components/producer/VanityLinkCard";

/**
 * MEH-4459 (Sapir 08/12): the «?» next to «החנות של העסק» says why sharing the
 * link helps and cites Google's own page. Rendered with the real Hebrew
 * catalog so a missing key or a wrong namespace fails here.
 */
function renderCard() {
  return render(
    <NextIntlClientProvider locale="he" messages={he}>
      <VanityLinkCard slug="farm" />
    </NextIntlClientProvider>,
  );
}

describe("VanityLinkCard «?» — why share the link", () => {
  it("is closed at first and names its question for screen readers", () => {
    renderCard();
    const trigger = screen.getByTestId("vanity-why");
    expect(trigger.getAttribute("aria-label")).toBe("למה כדאי לשתף את הקישור?");
    expect(screen.queryByTestId("vanity-why-content")).toBeNull();
  });

  it("opens with the reason and Google's page as the source", () => {
    renderCard();
    fireEvent.click(screen.getByTestId("vanity-why"));
    const content = screen.getByTestId("vanity-why-content");
    expect(content.textContent).toContain("גוגל מוצא עמודים דרך קישורים מאתרים אחרים.");
    const source = screen.getByText("ככה גוגל מסביר את זה");
    expect(source.getAttribute("href")).toBe(
      "https://developers.google.com/search/docs/fundamentals/how-search-works?hl=he",
    );
    expect(source.getAttribute("rel")).toBe("noopener noreferrer");
    expect(source.getAttribute("target")).toBe("_blank");
  });
});
