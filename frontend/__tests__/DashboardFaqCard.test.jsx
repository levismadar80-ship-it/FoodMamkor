/**
 * MEH-3506 — «שאלות ותשובות» in the owner's questions card. Real he.json copy.
 *
 * Cells: 0 (form open, no cancel) · 1 / many (list, form behind the button) ·
 * 10 (full note, edit still works) × form closed / open; create, edit, delete;
 * the server's own message on a refusal; unsaved text reported to the page.
 * Topics the assistant could not answer: 0 / 1 / many × the list 0 / some /
 * full; answer, cancel, hide, undo, a failed hide.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import SHARED from "../lib/server-constants.json";

const api = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

import { FaqCard } from "@/app/[locale]/producer/dashboard/edit/cards/FaqCard";

const T = he.dashboard.producer.faq;
const faq = (n) => ({ id: `f${n}`, question: `שאלה ${n}?`, answer: `תשובה ${n}` });
const many = (n) => Array.from({ length: n }, (_, i) => faq(i));

/** The page around the card: it holds the profile. */
function Host({ faqs, topics, hidden, products, reportDirty }) {
  const [profile, setProfile] = useState({ id: "p", faqs, unanswered_topics: topics, dismissed_hints: hidden, products });
  return (
    <FaqCard
      profile={profile}
      reportDirty={reportDirty}
      onChange={(update) => setProfile((p) => ({ ...p, faqs: update(p.faqs) }))}
      onTopicAnswered={(topic) => setProfile((p) => ({ ...p, unanswered_topics: p.unanswered_topics.filter((r) => r.topic !== topic) }))}
    />
  );
}
const openCard = (faqs, reportDirty = vi.fn(), { topics, hidden, products } = {}) => {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <Host faqs={faqs} topics={topics} hidden={hidden} products={products} reportDirty={reportDirty} />
    </NextIntlClientProvider>,
  );
  return reportDirty;
};
const write = (question, answer) => {
  fireEvent.change(screen.getByLabelText(T.question_label), { target: { value: question } });
  fireEvent.change(screen.getByLabelText(T.answer_label), { target: { value: answer } });
};
const refusal = (status, detail) => ({ response: { status, data: { detail } } });

beforeEach(() => {
  api.post.mockReset();
  api.put.mockReset();
  api.delete.mockReset();
});

describe("FaqCard (MEH-3506)", () => {
  it("no questions: the form is open, with nothing to cancel; save says what is missing", () => {
    openCard([]);
    fireEvent.click(screen.getByTestId("faq-save"));
    expect(screen.getByText(he.forms.missing.faq_question)).toBeInTheDocument();
    expect(screen.getByText(he.forms.missing.faq_answer)).toBeInTheDocument();
    expect(screen.getByLabelText(T.question_label)).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.queryByTestId("faq-cancel")).toBeNull();
    expect(screen.queryByTestId("faq-list")).toBeNull();
    expect(screen.queryByTestId("faq-add")).toBeNull();
  });

  it("saves the first question trimmed, lists it and closes the form", async () => {
    api.post.mockResolvedValue({ data: { id: "n", question: "יש חניה?", answer: "כן" } });
    openCard([]);
    write(" יש חניה? ", " כן ");
    fireEvent.click(screen.getByTestId("faq-save"));
    expect(await screen.findByTestId("faq-saved")).toHaveTextContent(T.saved);
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/faqs", { question: "יש חניה?", answer: "כן" }, expect.anything()));
    expect(screen.getAllByTestId("faq-item")).toHaveLength(1);
    expect(screen.queryByTestId("faq-form")).toBeNull();
  });

  it("a question with no answer cannot be saved", () => {
    openCard([]);
    write("יש חניה?", "   ");
    fireEvent.click(screen.getByTestId("faq-save"));
    expect(screen.queryByText(he.forms.missing.faq_question)).toBeNull();
    expect(screen.getByLabelText(T.answer_label)).toHaveAccessibleDescription(he.forms.missing.faq_answer);
    expect(screen.getByLabelText(T.answer_label)).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("one question: the form waits behind the button, and cancel closes it", () => {
    openCard(many(1));
    expect(screen.queryByTestId("faq-form")).toBeNull();
    fireEvent.click(screen.getByTestId("faq-add"));
    expect(screen.getByLabelText(T.question_label)).toHaveFocus();
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(screen.queryByTestId("faq-form")).toBeNull();
  });

  it("many: edits one in place and leaves the others", async () => {
    api.put.mockResolvedValue({ data: { ...faq(1), answer: "חדשה" } });
    openCard(many(3));
    fireEvent.click(screen.getAllByTestId("faq-edit")[1]);
    expect(screen.getByLabelText(T.answer_label)).toHaveValue("תשובה 1");
    expect(screen.getByTestId("faq-save")).toBeDisabled();
    write("שאלה 1?", "חדשה");
    fireEvent.click(screen.getByTestId("faq-save"));
    await screen.findByTestId("faq-saved");
    expect(api.put).toHaveBeenCalledWith("/producers/me/faqs/f1", {
      question: "שאלה 1?", answer: "חדשה", seen: { question: "שאלה 1?", answer: "תשובה 1" },
    });
    expect(screen.getAllByTestId("faq-item").map((li) => li.textContent.includes("חדשה"))).toEqual([false, true, false]);
  });

  it("the full list says so, offers no new form, and can still be edited", () => {
    openCard(many(SHARED.max_faqs));
    expect(screen.getByTestId("faq-full")).toHaveTextContent(String(SHARED.max_faqs));
    expect(screen.queryByTestId("faq-add")).toBeNull();
    fireEvent.click(screen.getAllByTestId("faq-edit")[0]);
    expect(screen.getByTestId("faq-form")).toBeInTheDocument();
  });

  it("delete asks once, then removes the row", async () => {
    api.delete.mockResolvedValue({ data: {} });
    openCard(many(2));
    fireEvent.click(screen.getAllByTestId("faq-delete")[0]);
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("faq-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("faq-item")).toHaveLength(1));
    expect(api.delete).toHaveBeenCalledWith("/producers/me/faqs/f0");
  });

  it("a row already deleted elsewhere goes; another failure keeps it and says so", async () => {
    api.delete.mockRejectedValueOnce(refusal(500)).mockRejectedValueOnce(refusal(404, "x"));
    openCard(many(2));
    fireEvent.click(screen.getAllByTestId("faq-delete")[0]);
    fireEvent.click(screen.getByTestId("faq-delete-confirm"));
    expect(await screen.findByRole("alert")).toHaveTextContent(T.delete_error);
    expect(screen.getAllByTestId("faq-item")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("faq-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("faq-item")).toHaveLength(1));
  });

  it("a refused text shows the server's words and keeps what was written", async () => {
    api.post.mockRejectedValue(refusal(422, "הטקסט לא מתאים לאתר"));
    openCard([]);
    write("ש?", "ת");
    fireEvent.click(screen.getByTestId("faq-save"));
    expect(await screen.findByTestId("faq-error")).toHaveTextContent("הטקסט לא מתאים לאתר");
    expect(screen.getByLabelText(T.answer_label)).toHaveValue("ת");
  });

  it("while a form holds unsaved text no other row opens, so nothing is lost", () => {
    openCard(many(2));
    fireEvent.click(screen.getByTestId("faq-add"));
    expect(screen.getAllByTestId("faq-edit")[0]).toBeEnabled();
    write("ש?", "ת");
    expect(screen.getAllByTestId("faq-edit")[0]).toBeDisabled();
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(screen.getAllByTestId("faq-edit")[0]).toBeEnabled();
  });

  it("a row deleted while another save runs stays deleted", async () => {
    let finish;
    api.put.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    api.delete.mockResolvedValue({ data: {} });
    openCard(many(3));
    fireEvent.click(screen.getAllByTestId("faq-edit")[0]);
    write("שאלה 0?", "חדשה");
    fireEvent.click(screen.getByTestId("faq-save"));
    fireEvent.click(screen.getAllByTestId("faq-delete")[1]);
    fireEvent.click(screen.getByTestId("faq-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("faq-item")).toHaveLength(2));
    finish({ data: { ...faq(0), answer: "חדשה" } });
    await screen.findByTestId("faq-saved");
    expect(screen.getAllByTestId("faq-item").map((li) => li.textContent.includes("שאלה 2"))).toEqual([false, false]);
  });

  it("the keyboard focus is never dropped: ask, cancel, save, delete", async () => {
    api.put.mockResolvedValue({ data: { ...faq(1), answer: "חדשה" } });
    api.delete.mockResolvedValue({ data: {} });
    openCard(many(2));
    fireEvent.click(screen.getAllByTestId("faq-delete")[1]);
    expect(screen.getByRole("button", { name: he.experiences.new.cancel })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: he.experiences.new.cancel }));
    expect(screen.getAllByTestId("faq-delete")[1]).toHaveFocus();

    fireEvent.click(screen.getAllByTestId("faq-edit")[1]);
    write("שאלה 1?", "חדשה");
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(screen.getAllByTestId("faq-edit")[1]).toHaveFocus();

    fireEvent.click(screen.getAllByTestId("faq-edit")[1]);
    write("שאלה 1?", "חדשה");
    fireEvent.click(screen.getByTestId("faq-save"));
    await screen.findByTestId("faq-saved");
    expect(screen.getAllByTestId("faq-edit")[1]).toHaveFocus();

    fireEvent.click(screen.getAllByTestId("faq-delete")[1]);
    fireEvent.click(screen.getByTestId("faq-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("faq-item")).toHaveLength(1));
    expect(screen.getByTestId("faq-add")).toHaveFocus();
  });

  it("unsaved text is reported, and cancel clears it", () => {
    const reportDirty = openCard(many(1));
    fireEvent.click(screen.getByTestId("faq-add"));
    write("ש?", "");
    expect(reportDirty).toHaveBeenLastCalledWith("faq", true);
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(reportDirty).toHaveBeenLastCalledWith("faq", false);
  });
});

const PARKING = { topic: "parking", asked: 2 };
const VISITS = { topic: "visits", asked: 1 };
const withTopics = (faqs, topics, more = {}) => openCard(faqs, vi.fn(), { topics, ...more });
const answer = (i = 0) => fireEvent.click(screen.getAllByTestId("unanswered-answer")[i]);

describe("topics the assistant could not answer (MEH-3506)", () => {
  it("none, only hidden ones or only unknown ones: nothing is drawn", () => {
    withTopics([], [PARKING, { topic: "from_a_newer_server", asked: 3 }], { hidden: ["chat_topic:parking"] });
    expect(screen.queryByTestId("unanswered-topics")).toBeNull();
    expect(screen.getByTestId("faq-form")).toBeInTheDocument();
  });

  it("many: each with its name and its own count, in the server's order", () => {
    withTopics(many(1), [{ topic: "how_made", asked: 7 }, PARKING, VISITS]);
    const rows = within(screen.getByTestId("unanswered-topics")).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    [
      [T.topics.how_made, "שאלו על זה 7 פעמים"],
      [T.topics.parking, "שאלו על זה פעמיים"],
      [T.topics.visits, "שאלו על זה פעם אחת"],
    ].forEach(([topic, count], i) => {
      expect(within(rows[i]).getByText(topic)).toBeInTheDocument();
      expect(within(rows[i]).getByText(count)).toBeInTheDocument();
    });
  });

  it("the answer opens with the question written and the cursor on the answer; saving clears the topic", async () => {
    api.post.mockResolvedValue({ data: { id: "n", question: T.topic_questions.parking, answer: "כן" } });
    withTopics([], [PARKING, VISITS]);
    answer(0);
    expect(screen.getAllByTestId("faq-form")).toHaveLength(1);
    expect(screen.getByLabelText(T.question_label)).toHaveValue(T.topic_questions.parking);
    expect(screen.getByLabelText(T.answer_label)).toHaveFocus();
    fireEvent.click(screen.getByTestId("faq-save"));
    expect(screen.getByText(he.forms.missing.faq_answer)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(T.answer_label), { target: { value: "כן" } });
    fireEvent.click(screen.getByTestId("faq-save"));
    await screen.findByTestId("faq-saved");
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/faqs", { question: T.topic_questions.parking, answer: "כן", topic: "parking" }, expect.anything()));
    expect(screen.queryByTestId("unanswered-topic-parking")).toBeNull();
    expect(screen.getByTestId("unanswered-topic-visits")).toBeInTheDocument();
  });

  it("moving to another topic changes the question; unsaved text locks the others", () => {
    withTopics(many(1), [PARKING, VISITS]);
    answer(0);
    answer(1);
    expect(screen.getByLabelText(T.question_label)).toHaveValue(T.topic_questions.visits);
    fireEvent.change(screen.getByLabelText(T.answer_label), { target: { value: "כן" } });
    expect(screen.getAllByTestId("unanswered-answer")[0]).toBeDisabled();
  });

  it("cancel goes back to the topic, and a plain new question carries none", async () => {
    api.post.mockResolvedValue({ data: faq(9) });
    withTopics([], [PARKING]);
    answer();
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(screen.getByTestId("unanswered-answer")).toHaveFocus();
    expect(screen.getByLabelText(T.question_label)).toHaveValue("");
    write("ש?", "ת");
    fireEvent.click(screen.getByTestId("faq-save"));
    await screen.findByTestId("faq-saved");
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/faqs", { question: "ש?", answer: "ת" }, expect.anything()));
    expect(screen.getByTestId("unanswered-topic-parking")).toBeInTheDocument();
  });

  it("a full list still shows the topics, with no answer button", () => {
    withTopics(many(SHARED.max_faqs), [PARKING]);
    expect(screen.getByTestId("unanswered-topic-parking")).toBeInTheDocument();
    expect(screen.queryByTestId("unanswered-answer")).toBeNull();
  });

  it("not relevant: hidden with a way back; a failed save keeps the row", async () => {
    const hints = (list) => ({ data: { dismissed_hints: list, customer_questions_missing: [] } });
    api.put.mockRejectedValueOnce(refusal(500)).mockResolvedValueOnce(hints(["chat_topic:parking"])).mockResolvedValueOnce(hints([]));
    withTopics(many(1), [PARKING]);
    const hide = async () => {
      fireEvent.click(within(screen.getByTestId("unanswered-menu")).getByRole("button"));
      fireEvent.click(await screen.findByText(he.dashboard.producer.questions.not_relevant));
    };
    await hide();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByTestId("unanswered-topic-parking")).toBeInTheDocument();
    await hide();
    const notice = await screen.findByTestId("unanswered-hidden");
    expect(api.put).toHaveBeenLastCalledWith("/producers/me/dismissed-hints", { key: "chat_topic:parking", dismissed: true });
    expect(screen.queryByTestId("unanswered-topic-parking")).toBeNull();
    const undo = within(notice).getByRole("button");
    await waitFor(() => expect(undo).toHaveFocus());
    fireEvent.click(undo);
    const row = await screen.findByTestId("unanswered-topic-parking");
    await waitFor(() => expect(within(row).getByTestId("unanswered-answer")).toHaveFocus());
  });
});

describe("ReadyQuestions (MEH-3506)", () => {
  const chips = () => screen.queryAllByTestId(/^faq-ready-/).map((b) => b.textContent);
  const products = [{ id: "x" }];

  it("a tap writes the question and lands on the answer; a second tap clears it", () => {
    openCard([], undefined, { products });
    expect(chips()).toHaveLength(4);
    fireEvent.click(screen.getByTestId("faq-ready-event_orders"));
    expect(screen.getByLabelText(T.question_label)).toHaveValue(T.topic_questions.event_orders);
    expect(screen.getByLabelText(T.answer_label)).toHaveFocus();
    expect(screen.getByTestId("faq-ready-event_orders")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByTestId("faq-ready-event_orders"));
    expect(screen.getByLabelText(T.question_label)).toHaveValue("");
  });

  it("«ביטול» with no question saved leaves the keyboard in the form", async () => {
    openCard([], undefined, { products });
    fireEvent.click(screen.getByTestId("faq-ready-event_orders"));
    const cancel = screen.getByTestId("faq-cancel");
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(screen.getByLabelText(T.question_label)).toHaveFocus());
  });

  it("text she wrote is safe: the chips wait until it is saved or cleared", () => {
    openCard([], undefined, { products });
    write("יש חניה?", "");
    expect(screen.getByTestId("faq-ready-event_orders")).toBeDisabled();
    write("", "");
    expect(screen.getByTestId("faq-ready-event_orders")).toBeEnabled();
  });

  it("with questions saved, the topics wait behind the add button", () => {
    openCard(many(2), undefined, { products });
    expect(chips()).toEqual([]);
    fireEvent.click(screen.getByTestId("faq-add"));
    expect(chips()).toHaveLength(4);
  });

  it("leaves out what she answered, hid, or already sees as unanswered", () => {
    const answered = { id: "a", question: T.topic_questions.event_orders, answer: "כן" };
    openCard([answered], undefined, { products, topics: [{ topic: "how_made", asked: 1 }], hidden: ["chat_topic:raw_materials"] });
    fireEvent.click(screen.getByTestId("faq-add"));
    expect(chips()).toEqual(["visits", "parking", "freezing_serving", "custom_orders"].map((k) => T.topics[k]));
  });

  it("a business with no products gets only topics that fit it", () => {
    openCard([], undefined, { products: [] });
    expect(chips()).toEqual(["visits", "parking", "order_changes"].map((k) => T.topics[k]));
  });

  it("nothing left to offer: no label is left behind", () => {
    openCard([], undefined, { products: [], hidden: ["chat_topic:visits", "chat_topic:parking", "chat_topic:order_changes"] });
    expect(screen.queryByTestId("faq-ready")).toBeNull();
  });
});
