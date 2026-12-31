import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import he from "../messages/he.json";

// MEH-4463: «שאלות שכדאי לענות עליהן בעמוד». The server sends the missing
// ids; the card groups them by topic with «X מתוך Y», each with what is missing, a link to its
// field, and «לא רלוונטי לעסק שלנו», saved on the server.

const Q = he.dashboard.producer.questions;
const PAY = he.whatsapp.question_chips.payment_q;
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
  Link: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
}));
const put = vi.fn();
const track = vi.fn();
vi.mock("@/lib/analytics", () => ({ trackEvent: (...a) => track(...a) }));
vi.mock("@/lib/api", () => ({ default: { put: (...a) => put(...a) } }));
const openAssistant = vi.fn();
vi.mock("@/lib/owner-page-updated", () => ({ openOwnerAssistant: (...a) => openAssistant(...a) }));

import CustomerQuestions, { QUESTION_HREF, QUESTION_TOPICS } from "@/components/CustomerQuestions";
import useDismissedHints from "@/hooks/useDismissedHints";
import { shownText } from "./helpers/shown-text";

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
const producer = (missing, hints = [], asked = []) => ({
  id: 7,
  customer_questions_missing: missing,
  customer_questions_asked: asked,
  dismissed_hints: hints,
});
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));

describe("CustomerQuestions", () => {
  beforeEach(() => put.mockReset());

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

  it("many missing: every one shown under its topic, filter questions first; only the first open one carries hint, why and actions", () => {
    render(<Card producer={producer(["allergens", "prices", "delivery_fee", "payment", "storage"])} />);
    const items = screen.getAllByTestId(/^customer-question-(?!dismiss|hidden|reasons)/);
    expect(items.map((el) => el.dataset.testid)).toEqual([
      "customer-question-allergens",
      "customer-question-prices",
      "customer-question-delivery_fee",
      "customer-question-payment",
      "customer-question-storage",
    ]);
    expect(screen.getByText(Q.items.allergens.hint)).toBeTruthy();
    expect(screen.getByText(shownText(Q.why.allergens))).toBeTruthy();
    // MEH-4451: the two actions are said once, not under every row.
    expect(screen.getAllByRole("button", { name: Q.ask_assistant })).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: new RegExp(Q.answer) })).toHaveLength(1);
    expect(screen.queryByText(Q.items.prices.hint)).toBeNull();
    // Another row opens on tap, and the first closes: still one of each.
    const toggle = screen.getByRole("button", { name: Q.items.storage.q });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(Q.items.storage.hint)).toBeTruthy();
    expect(screen.queryByText(Q.items.allergens.hint)).toBeNull();
    expect(screen.getAllByRole("button", { name: Q.ask_assistant })).toHaveLength(1);
    // Closing the open one leaves none expanded.
    fireEvent.click(toggle);
    expect(screen.queryByRole("button", { name: Q.ask_assistant })).toBeNull();
  });

  it("counts «X מתוך Y» for the card and for each topic from the asked list", () => {
    render(
      <Card
        producer={producer(["kosher", "payment"], [], ["kosher", "allergens", "prices", "delivery_fee", "payment", "ingredients"])}
      />,
    );
    expect(screen.getByTestId("customer-questions-progress").textContent).toBe("כבר יש תשובה בחנות שלכם: 4 מתוך 6 שאלות");
    const topic = (id) => screen.getByTestId(`customer-questions-topic-${id}`);
    expect(topic("filters").textContent).toContain(fill(Q.topic_count, { done: 1, total: 2 }));
    expect(topic("price").textContent).toContain(fill(Q.topic_count, { done: 2, total: 3 }));
    // A topic with nothing missing shows its count and no rows.
    expect(topic("product").textContent).toContain(fill(Q.topic_count, { done: 1, total: 1 }));
    expect(within(topic("product")).queryAllByRole("button")).toHaveLength(0);
    // Answered ones are listed with a check, so the count adds up on screen.
    expect(screen.getByTestId("customer-question-answered-ingredients").textContent).toBe(Q.items.ingredients.q);
    expect(screen.getByTestId("customer-question-answered-delivery_fee")).toBeTruthy();
    expect(screen.queryByTestId("customer-question-answered-kosher")).toBeNull();
  });

  it("one asked question: «0 מתוך 1», one topic only", () => {
    render(<Card producer={producer(["payment"], [], ["payment"])} />);
    expect(screen.getByTestId("customer-questions-progress").textContent).toBe("כבר יש תשובה בחנות שלכם: 0 מתוך שאלה אחת");
    expect(screen.queryByTestId("customer-questions-topic-filters")).toBeNull();
    expect(screen.getByTestId("customer-questions-topic-price")).toBeTruthy();
  });

  it("«לנסח תשובה עם העוזרת» opens the owner assistant on that question", () => {
    openAssistant.mockReset();
    render(<Card producer={producer(["kosher", "payment"])} />);
    expect(screen.getAllByRole("button", { name: Q.ask_assistant })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: Q.ask_assistant }));
    expect(openAssistant).toHaveBeenCalledWith("q_kosher");
    // Open the second row: its button asks about that question.
    fireEvent.click(screen.getByRole("button", { name: PAY }));
    fireEvent.click(screen.getByRole("button", { name: Q.ask_assistant }));
    expect(openAssistant).toHaveBeenLastCalledWith("q_payment");
    expect(he.owner_assistant.prompts.q_payment).toBeTruthy();
  });

  it("keeps the remaining question actionable after closing the open one and hiding the other", async () => {
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["question:payment"], customer_questions_missing: ["kosher"] } });
    const { container } = render(<Card producer={producer(["kosher", "payment"])} />);
    // Inside the checklist the questions are one closed row until tapped.
    const fold = container.querySelector("details");
    expect(fold.open).toBe(false);
    fold.open = true;
    const toggle = screen.getByRole("button", { name: Q.items.kosher.q });
    expect(toggle).toHaveAttribute("aria-controls", "customer-question-body-kosher");
    expect(screen.getByRole("button", { name: Q.ask_assistant })).toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).not.toHaveAttribute("aria-controls");
    expect(screen.queryByRole("button", { name: Q.ask_assistant })).toBeNull();

    notRelevant(1);
    await screen.findByText(Q.hidden);
    expect(screen.queryByRole("button", { name: Q.items.kosher.q })).toBeNull();
    expect(screen.getByRole("button", { name: Q.ask_assistant })).toBeTruthy();
    expect(screen.getByRole("link", { name: new RegExp(Q.answer) })).toBeTruthy();

    put.mockResolvedValueOnce({ data: { dismissed_hints: [], customer_questions_missing: ["kosher", "payment"] } });
    fireEvent.click(screen.getByRole("button", { name: he.common.undo }));
    expect(await screen.findByRole("button", { name: PAY })).toBeTruthy();
    expect(screen.queryByRole("button", { name: Q.ask_assistant })).toBeNull();
  });

  it("the vegan question (20/12) sits under the filter topic and links to the products", () => {
    render(<Card producer={producer(["vegan"], [], ["kosher", "allergens", "vegan"])} />);
    expect(screen.getByText(Q.items.vegan.q)).toBeTruthy();
    expect(screen.getByText(Q.items.vegan.hint)).toBeTruthy();
    const topic = screen.getByTestId("customer-questions-topic-filters");
    expect(within(topic).getByTestId("customer-question-vegan")).toBeTruthy();
    const link = screen.getByRole("link", { name: new RegExp(Q.answer) });
    expect(link.getAttribute("href")).toBe("/producer/dashboard/edit#profile-products");
  });

  it("the day questions (22/12) sit under their own topic, each linking to the card that holds the days", () => {
    for (const [id, href] of [["delivery_day", "#delivery"], ["pickup_day", "#locations"]]) {
      const { unmount } = render(<Card producer={producer([id], [], ["kosher", id])} />);
      const topic = screen.getByTestId("customer-questions-topic-when");
      expect(topic.textContent).toContain(Q.topics.when);
      expect(within(topic).getByText(Q.items[id].hint)).toBeTruthy();
      expect(within(topic).getByText(Q.why[id])).toBeTruthy();
      expect(within(topic).getByRole("link", { name: new RegExp(Q.answer) }).getAttribute("href")).toBe(`/producer/dashboard/edit${href}`);
      unmount();
    }
  });

  it("an unknown id from a newer server is skipped, not shown as a key", () => {
    render(<Card producer={producer(["future_q", "payment"])} />);
    // Rows only: the Google details line under the list has its own link.
    const rows = screen.getAllByTestId(/^customer-question-[a-z_]+$/);
    expect(rows.map((r) => r.dataset.testid)).toEqual(["customer-question-payment"]);
    expect(within(rows[0]).getAllByRole("link")).toHaveLength(1);
  });

  it("every question can be marked not relevant: saved on the server, then «ביטול» brings it back", async () => {
    put.mockResolvedValueOnce({ data: { dismissed_hints: ["question:prices"], customer_questions_missing: ["payment"] } });
    render(<Card producer={producer(["prices", "payment"])} />);
    expect(menus()).toHaveLength(2);
    expect(screen.queryByRole("button", { name: Q.not_relevant })).toBeNull();
    notRelevant(0);
    expect(await screen.findByText(Q.hidden)).toBeTruthy();
    expect(put).toHaveBeenCalledWith("/producers/me/dismissed-hints", { key: "question:prices", dismissed: true });
    expect(screen.queryByText(Q.items.prices.q)).toBeNull();

    put.mockResolvedValueOnce({ data: { dismissed_hints: [], customer_questions_missing: ["prices", "payment"] } });
    fireEvent.click(screen.getByRole("button", { name: he.common.undo }));
    expect(await screen.findByText(Q.items.prices.q)).toBeTruthy();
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

  it("every question id in he.json (plus the shared payment chip) has a link target, a hint, a why, a topic and an assistant prompt", () => {
    const ids = Object.keys(Q.items);
    expect(new Set(Object.keys(QUESTION_HREF))).toEqual(new Set(ids));
    expect(new Set(QUESTION_TOPICS.flatMap((x) => x.questions))).toEqual(new Set(ids));
    for (const id of ids) {
      expect(Q.items[id].hint, id).toBeTruthy();
      expect(Q.why[id], id).toBeTruthy();
      expect(he.owner_assistant.prompts[`q_${id}`], id).toBeTruthy();
    }
    for (const topic of QUESTION_TOPICS) expect(Q.topics[topic.id], topic.id).toBeTruthy();
  });
});
