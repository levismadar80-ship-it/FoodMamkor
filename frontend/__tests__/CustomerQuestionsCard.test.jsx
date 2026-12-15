import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "../messages/he.json";

// MEH-4463 (15/12): a live business with a complete page never sees the setup
// checklist, so the questions get a card of their own on its dashboard home,
// shown only while a question is still open.

const Q = he.dashboard.producer.questions;
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    const v = [...ns.split("."), ...key.split(".")].reduce((o, k) => o?.[k], he);
    if (typeof v !== "string") return key;
    return vars ? v.replace(/\{(\w+)\}/g, (_, k) => String(vars[k])) : v;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
const put = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));
vi.mock("@/lib/owner-page-updated", () => ({ openOwnerAssistant: () => {} }));

import CustomerQuestionsCard from "@/components/producer/CustomerQuestionsCard";

const producer = (missing, asked = missing, hints = []) => ({
  id: 7,
  customer_questions_missing: missing,
  customer_questions_asked: asked,
  dismissed_hints: hints,
});

describe("CustomerQuestionsCard", () => {
  beforeEach(() => put.mockReset());
  afterEach(cleanup);

  it("renders nothing when every question is answered", () => {
    const { container } = render(<CustomerQuestionsCard producer={producer([], ["payment"])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("an open question: its own card, the title as the card's h2, no top rule", () => {
    render(<CustomerQuestionsCard producer={producer(["payment"], ["kosher", "payment"])} />);
    expect(screen.getByTestId("customer-questions-card")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: Q.title })).toBeInTheDocument();
    expect(screen.getByTestId("customer-questions").className).not.toMatch(/border-t/);
    expect(screen.getByTestId("customer-questions-progress")).toHaveTextContent("1");
  });

  it("hiding the last open question keeps the card for «ביטול», and restore is there", async () => {
    put.mockResolvedValue({
      data: { dismissed_hints: ["question:payment"], customer_questions_missing: [], customer_questions_asked: [] },
    });
    render(<CustomerQuestionsCard producer={producer(["payment"])} />);
    fireEvent.click(screen.getByRole("button", { name: /^אפשרויות עבור: / }));
    fireEvent.click(screen.getByRole("menuitem", { name: Q.not_relevant }));
    await waitFor(() => expect(screen.getByTestId("customer-question-hidden")).toBeInTheDocument());
    expect(screen.getByTestId("dismissed-hints-restore")).toHaveTextContent(Q.restore);
  });
});
