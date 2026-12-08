import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import he from "../messages/he.json";

// MEH-4463: «שאלות שלקוחות שואלים». The server sends the missing ids; the
// list shows up to 3, each a link to its field; kosher can be dismissed.

const Q = he.dashboard.producer.questions;
const PAY = he.whatsapp.question_chips.payment_q;
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => {
    const v = [...ns.split("."), ...key.split(".")].reduce((o, k) => o?.[k], he);
    return typeof v === "string" ? v : key;
  },
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import CustomerQuestions, { QUESTION_HREF } from "@/components/CustomerQuestions";

const producer = (missing, id = 7) => ({ id, customer_questions_missing: missing });

describe("CustomerQuestions", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(cleanup);

  it("renders nothing when every question is answered", () => {
    const { container } = render(<CustomerQuestions producer={producer([])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("one missing question: shown as a link to its field", () => {
    render(<CustomerQuestions producer={producer(["payment"])} />);
    const link = screen.getByRole("link", { name: /איך משלמים\?/ });
    expect(link.getAttribute("href")).toBe("/producer/dashboard/edit#payment-info");
    expect(screen.getByText(Q.title)).toBeTruthy();
  });

  it("many missing: the first 3 in the server's order, with hints", () => {
    render(<CustomerQuestions producer={producer(["prices", "delivery_fee", "payment", "allergens"])} />);
    const items = screen.getAllByTestId(/^customer-question-(?!dismiss)/);
    expect(items.map((el) => el.dataset.testid)).toEqual([
      "customer-question-prices",
      "customer-question-delivery_fee",
      "customer-question-payment",
    ]);
    expect(screen.getByText(Q.items.prices.hint)).toBeTruthy();
    expect(screen.queryByText(Q.items.allergens.q)).toBeNull();
  });

  it("an unknown id from a newer server is skipped, not shown as a key", () => {
    render(<CustomerQuestions producer={producer(["future_q", "payment"])} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("kosher «לא רלוונטי לנו» hides it, and it stays hidden after a reload", () => {
    render(<CustomerQuestions producer={producer(["kosher", "payment"])} />);
    fireEvent.click(screen.getByRole("button", { name: Q.not_relevant }));
    expect(screen.queryByText(Q.items.kosher.q)).toBeNull();
    cleanup();
    render(<CustomerQuestions producer={producer(["kosher", "payment"])} />);
    expect(screen.queryByText(Q.items.kosher.q)).toBeNull();
    expect(screen.getByText(PAY)).toBeTruthy();
  });

  it("a dismissal belongs to one business only", () => {
    render(<CustomerQuestions producer={producer(["kosher"], 1)} />);
    fireEvent.click(screen.getByRole("button", { name: Q.not_relevant }));
    cleanup();
    render(<CustomerQuestions producer={producer(["kosher"], 2)} />);
    expect(screen.getByText(Q.items.kosher.q)).toBeTruthy();
  });

  it("only kosher can be dismissed", () => {
    render(<CustomerQuestions producer={producer(["prices", "payment"])} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("every question id in he.json (plus the shared payment chip) has a link target", () => {
    expect([...Object.keys(Q.items), "payment"].sort()).toEqual(Object.keys(QUESTION_HREF).sort());
  });
});
