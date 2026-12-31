/**
 * MEH-4314 — the business's own name on the counter card's brand row, from
 * GET /producers/me; an empty slot until it arrives or when the read fails.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const meRead = vi.fn();
vi.mock("@/lib/use-api", () => ({ useUserApi: (path) => meRead(path) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
// The print button is a client part (29/12/2026), so it reads next-intl itself.
vi.mock("next-intl", () => ({ useTranslations: (scope) => (key) => `${scope}.${key}` }));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async (scope) => (key) => `${scope}.${key}`,
}));
vi.mock("@/lib/rescue", () => ({ rescueBagsEnabled: () => true }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import CounterCardPage from "@/app/[locale]/producer/dashboard/rescue/counter-card/page";

describe("MEH-4314 counter card business name", () => {
  beforeEach(() => meRead.mockReset());

  it("prints the owner's business name, read from /producers/me", async () => {
    meRead.mockReturnValue({ data: { name: "  מאפיית הגבעה " } });
    render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(meRead).toHaveBeenCalledWith("/producers/me");
    expect(screen.getByTestId("counter-card-business-name").textContent).toBe("מאפיית הגבעה");
  });

  it.each([
    ["still loading", { data: undefined }],
    ["the read failed", { data: undefined, error: new Error("x") }],
  ])("leaves the slot empty while %s", async (_label, result) => {
    meRead.mockReturnValue(result);
    render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(screen.getByTestId("counter-card-business-name").textContent).toBe("");
  });
});
