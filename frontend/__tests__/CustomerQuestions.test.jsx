import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import he from "../messages/he.json";

// MEH-4463: «שאלות שכדאי לענות עליהן בעמוד». The server sends the missing
// ids; the list shows up to 3, each with what is missing, a link to its
// field, and «לא רלוונטי לעסק שלנו», saved on the server.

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
const put = vi.fn();
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => track(...a) }));
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));

import CustomerQuestions, { QUESTION_HREF } from "@/components/CustomerQuestions";
import useDismissedHints from "@/hooks/useDismissedHints";

// «לא רלוונטי» lives in each row's ⋮ menu (Sapir 08/12: not a line under every row).
const menus = () => screen.getAllByRole("button", { name: /^אפשרויות עבור: / });
const notRelevant = (i = 0) => {
  fireEvent.click(menus()[i]);
  fireEvent.click(screen.getByRole("menuitem", { name: Q.not_relevant }));
};

function Card({ producer }) {
  const dh = useDismissedHints(producer);
  return <CustomerQuestions producer={producer} dh={dh} />;
}
const producer = (missing, hints = []) => ({ id: 7, customer_questions_missing: missing, dismissed_hints: hints });

describe("CustomerQuestions", () => {
  beforeEach(() => put.mockReset());
  afterEach(cleanup);

  it("renders nothing when every question is answered", () => {
    const { container } = render(<Card producer={producer([])} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("one missing question: what is missing, and a link to its field", () => {
    render(<Card producer={producer(["payment"])} />);
    expect(screen.getByText(PAY)).toBeTruthy();
    expect(screen.getByText(Q.items.payment.hint)).toBeTruthy();
    const link = screen.getByRole("link", { name: new RegExp(Q.answer) });
    expect(link.getAttribute("href")).toBe("/producer/dashboard/edit#payment-info");
    expect(screen.getByText(Q.title)).toBeTruthy();
  });

  it("many missing: the first 3 in the server's order, each with its hint", () => {
    render(<Card producer={producer(["prices", "delivery_fee", "payment", "allergens"])} />);
    const items = screen.getAllByTestId(/^customer-question-(?!dismiss)/);
    expect(items.map((el) => el.dataset.testid)).toEqual([
      "customer-question-prices",
      "customer-question-delivery_fee",
      "customer-question-payment",
    ]);
    expect(screen.getByText(Q.items.prices.hint)).toBeTruthy();
    expect(screen.getByText(Q.items.delivery_fee.hint)).toBeTruthy();
    expect(screen.queryByText(Q.items.allergens.q)).toBeNull();
  });

  it("an unknown id from a newer server is skipped, not shown as a key", () => {
    render(<Card producer={producer(["future_q", "payment"])} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("every question can be marked not relevant: saved on the server, then «ביטול» brings it back", async () => {
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["question:prices"], customer_questions_missing: ["payment"] } });
    render(<Card producer={producer(["prices", "payment"])} />);
    expect(menus()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: Q.not_relevant })).toBeNull();
    notRelevant(0);
    await waitFor(() => expect(screen.getByText(Q.hidden)).toBeTruthy());
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "question:prices", dismissed: true });
    expect(screen.queryByText(Q.items.prices.q)).toBeNull();

    put.mockResolvedValueOnce({ data: { dismissed_hints: [], customer_questions_missing: ["prices", "payment"] } });
    fireEvent.click(screen.getByRole("button", { name: he.rescue.dashboard.leftover_undo }));
    await waitFor(() => expect(screen.getByText(Q.items.prices.q)).toBeTruthy());
    expect(put).toHaveBeenLastCalledWith("/producers/me/dismissed-hints", { key: "question:prices", dismissed: false });
  });

  it("after hiding, an optional reason is one tap: counted, then the reason row closes", async () => {
    track.mockReset();
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["question:kosher"], customer_questions_missing: ["payment"] } });
    render(<Card producer={producer(["kosher", "payment"])} />);
    expect(screen.queryByTestId("customer-question-reasons")).toBeNull();
    notRelevant(0);
    const row = await screen.findByTestId("customer-question-reasons");
    fireEvent.click(screen.getByRole("button", { name: Q.reasons.dont_have }));
    expect(track).toHaveBeenCalledWith("customer_question_not_relevant", { question: "kosher", reason: "dont_have" });
    expect(row.isConnected).toBe(false);
    expect(screen.getByText(Q.hidden)).toBeTruthy();
  });

  it("a failed save keeps the question on screen", async () => {
    put.mockRejectedValueOnce(new Error("500"));
    render(<Card producer={producer(["kosher"])} />);
    notRelevant(0);
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(screen.getByText(Q.items.kosher.q)).toBeTruthy();
    expect(screen.queryByText(Q.hidden)).toBeNull();
  });

  it("every question id in he.json (plus the shared payment chip) has a link target and a hint", () => {
    const ids = Object.keys(Q.items);
    expect(new Set(Object.keys(QUESTION_HREF))).toEqual(new Set(ids));
    for (const id of ids) expect(Q.items[id].hint, id).toBeTruthy();
  });
});
