/**
 * MEH-4292, MEH-4467 — the counter card: a large number per step, the
 * four code boxes only on the «ask» step, the no-show case on its own line,
 * and an A5 page rule for print.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

// MEH-4314: the brand row reads the business name; no signed-in user here.
vi.mock("@/lib/use-api", () => ({ useUserApi: () => ({ data: undefined }) }));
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

const STEPS = ["ask", "check", "hand", "mark"];

describe("MEH-4292 counter card design", () => {
  it("every step has its large number, in order, and no icon", async () => {
    render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    STEPS.forEach((key, i) => {
      expect(screen.getByTestId(`counter-step-${key}-number`).textContent).toBe(String(i + 1));
      expect(screen.getByTestId(`counter-step-${key}`).querySelector("svg")).toBeNull();
    });
  });

  it("the four code boxes sit on the «ask» step only", async () => {
    render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const boxes = screen.getAllByTestId("counter-code-boxes");
    expect(boxes).toHaveLength(1);
    expect(screen.getByTestId("counter-step-ask").contains(boxes[0])).toBe(true);
    expect(boxes[0].children).toHaveLength(4);
  });

  it("the no-show case is its own line under «mark», nowhere else", async () => {
    render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const mark = screen.getByTestId("counter-step-mark");
    expect(within(mark).getByText("rescue.counter_card.step.mark")).toBeTruthy();
    expect(within(mark).getByText("rescue.counter_card.step.mark_no_show")).toBeTruthy();
    expect(screen.getAllByText("rescue.counter_card.step.mark_no_show")).toHaveLength(1);
  });

  it("shows the brand row and the payment line", async () => {
    const { container } = render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    expect(container.querySelector('img[src="/logo.svg"]')).not.toBeNull();
    expect(screen.getByText("rescue.counter_card.footer")).toBeTruthy();
  });

  // The @page rule is a config shape nothing else runs in vitest; the one-page
  // A5 fit is measured on the rendered page (PDF in the PR evidence).
  it("prints on an A5 page with no margin", async () => {
    const { container } = render(await CounterCardPage({ params: Promise.resolve({ locale: "he" }) }));
    const css = [...container.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(css).toMatch(/@page\s*{\s*size:\s*A5;\s*margin:\s*0;?\s*}/);
  });
});
