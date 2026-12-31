import { describe, it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { press } from "./helpers/press-by-name";
import he from "../messages/he.json";

// MEH-4463 (15/12): a live business with a complete page never sees the setup
// checklist, so the questions get a card of their own on its dashboard home,
// shown only while a question is still open.

const Q = he.dashboard.producer.questions;
vi.mock("next-intl", async () => {
  const actual = await vi.importActual("next-intl");
  return {
    useTranslations: (ns) => (key, vars) => {
      const v = [...ns.split("."), ...key.split(".")].reduce((o, k) => o?.[k], he);
      if (typeof v !== "string") return key;
      // The real ICU formatter, so plural forms («שאלה אחת») are what ships.
      return actual.createTranslator({ locale: "he", messages: he, namespace: ns })(key, vars);
    },
  };
});
vi.mock("@/i18n/navigation", () => ({
  // createElement, not JSX: this stands in for the router link in a test.
  Link: ({ href, children, ...rest }) => createElement("a", { href, ...rest }, children),
}));
const put = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: () => {} }));
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a), get: () => new Promise(() => {}) } }));
vi.mock("@/lib/owner-page-updated", () => ({ openOwnerAssistant: () => {} }));

import CustomerQuestionsCard from "@/components/producer/CustomerQuestionsCard";
import { saveGoogleCheck } from "@/components/producer/GoogleDetailsCheck";

const producer = (missing, asked = missing, hints = []) => ({
  id: 7,
  customer_questions_missing: missing,
  customer_questions_asked: asked,
  dismissed_hints: hints,
});

describe("CustomerQuestionsCard", () => {
  beforeEach(() => {
    put.mockReset();
    window.localStorage.clear();
  });

  it("renders nothing when every question is answered", () => {
    const { container } = render(<CustomerQuestionsCard producer={producer([], ["payment"])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("nothing open but a question hidden on an earlier visit: one line, no card, and restore works", async () => {
    put.mockResolvedValue({
      data: { dismissed_hints: [], customer_questions_missing: ["payment"], customer_questions_asked: ["payment"] },
    });
    render(<CustomerQuestionsCard producer={producer([], [], ["question:payment"])} />);
    expect(screen.queryByTestId("customer-questions-card")).toBeNull();
    expect(screen.getByTestId("customer-questions-hidden-only")).toHaveTextContent("הסתרתם שאלה אחת שלא מתאימה לעסק שלכם.");
    fireEvent.click(screen.getByTestId("dismissed-hints-restore"));
    expect(await screen.findByTestId("customer-questions-card")).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "question:payment", dismissed: false });
  });

  it("every question answered, Google shows another phone: the difference still shows (MEH-4463)", () => {
    saveGoogleCheck("ChIJabc", { name: "same", phone: "different", website: "same" });
    render(<CustomerQuestionsCard producer={{ ...producer([], ["payment"]), google_place_id: "ChIJabc" }} />);
    expect(screen.queryByTestId("customer-questions-card")).toBeNull();
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "different");
  });

  it("only a checklist tip hidden (not a question): nothing", () => {
    const { container } = render(<CustomerQuestionsCard producer={producer([], ["payment"], ["checklist:hours"])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("only an id this build doesn't know is open: nothing, not an empty card", () => {
    const { container } = render(<CustomerQuestionsCard producer={producer(["future_q"])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("an open question: its own card, the title as the card's h2, no top rule", () => {
    render(<CustomerQuestionsCard producer={producer(["payment"], ["kosher", "payment"])} />);
    expect(screen.getByTestId("customer-questions-card")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: Q.title })).toBeInTheDocument();
    expect(screen.getByTestId("customer-questions").className).not.toMatch(/border-t/);
    expect(screen.getByTestId("customer-questions-progress")).toHaveTextContent("1");
  });

  it("beside the checklist it brings back only its own questions; alone, everything", async () => {
    put.mockResolvedValue({ data: { dismissed_hints: [], customer_questions_missing: [] } });
    const hints = ["checklist:hours", "question:payment"];
    const keys = () => put.mock.calls.map(([, body]) => body.key);
    const { unmount } = render(<CustomerQuestionsCard producer={producer(["storage"], ["storage"], hints)} besideChecklist />);
    press(screen.getByTestId("dismissed-hints-restore"));
    await waitFor(() => expect(keys()).toEqual(["question:payment"]));
    unmount();
    put.mockClear();
    render(<CustomerQuestionsCard producer={producer(["storage"], ["storage"], hints)} />);
    press(screen.getByTestId("dismissed-hints-restore"));
    await waitFor(() => expect(keys()).toEqual(hints));
  });

  it("hiding the last open question keeps the card for «ביטול», and restore is there", async () => {
    put.mockResolvedValue({
      data: { dismissed_hints: ["question:payment"], customer_questions_missing: [], customer_questions_asked: [] },
    });
    render(<CustomerQuestionsCard producer={producer(["payment"])} />);
    press(screen.getByRole("button", { name: /^אפשרויות עבור: / }));
    fireEvent.click(screen.getByRole("menuitem", { name: Q.not_relevant }));
    expect(await screen.findByTestId("customer-question-hidden")).toBeInTheDocument();
    expect(screen.getByTestId("dismissed-hints-restore")).toHaveTextContent(Q.restore);
  });
});
