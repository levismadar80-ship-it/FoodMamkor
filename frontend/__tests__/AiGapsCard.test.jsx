import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AiGapsCard from "@/components/producer/AiGapsCard";

// MEH-4616 — the card hides with no gaps, lists only known gaps, links to the
// edit page and names how often assistants asked when they did.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const wrap = (ui) => render(ui);

describe("AiGapsCard", () => {
  it("renders nothing when no question is missing", () => {
    const { container } = wrap(<AiGapsCard gaps={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("lists each known gap and links to the edit page", () => {
    wrap(<AiGapsCard gaps={["hours", "prices", "bogus"]} />);
    expect(screen.getByTestId("insights-ai-gap-hours")).toBeTruthy();
    expect(screen.getByTestId("insights-ai-gap-prices")).toBeTruthy();
    expect(screen.queryByTestId("insights-ai-gap-bogus")).toBeNull();
    expect(screen.getByRole("link").getAttribute("href")).toContain("/producer/dashboard/edit");
  });

  it("says how often assistants asked when there were visits", () => {
    wrap(<AiGapsCard gaps={["story"]} opened={4} />);
    expect(screen.getByTestId("insights-ai-gaps-intro").textContent).toContain("4");
  });

  it("survives a malformed payload", () => {
    const { container } = wrap(<AiGapsCard gaps={"oops"} />);
    expect(container.firstChild).toBeNull();
  });
});
