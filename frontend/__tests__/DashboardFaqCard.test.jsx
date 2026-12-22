/**
 * MEH-3506 — «שאלות ותשובות» in the owner's questions card. Real he.json copy.
 *
 * Cells: 0 (form open, no cancel) · 1 / many (list, form behind the button) ·
 * 10 (full note, edit still works) × form closed / open; create, edit, delete;
 * the server's own message on a refusal; unsaved text reported to the page.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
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
function Host({ faqs, reportDirty }) {
  const [profile, setProfile] = useState({ id: "p", faqs });
  return <FaqCard profile={profile} reportDirty={reportDirty} onChange={(update) => setProfile((p) => ({ ...p, faqs: update(p.faqs) }))} />;
}
const openCard = (faqs, reportDirty = vi.fn()) => {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <Host faqs={faqs} reportDirty={reportDirty} />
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
  it("no questions: the form is open, with nothing to cancel and save off", () => {
    openCard([]);
    expect(screen.getByTestId("faq-save")).toBeDisabled();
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
    expect(api.post).toHaveBeenCalledWith("/producers/me/faqs", { question: "יש חניה?", answer: "כן" });
    expect(screen.getAllByTestId("faq-item")).toHaveLength(1);
    expect(screen.queryByTestId("faq-form")).toBeNull();
  });

  it("a question with no answer cannot be saved", () => {
    openCard([]);
    write("יש חניה?", "   ");
    expect(screen.getByTestId("faq-save")).toBeDisabled();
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
    expect(api.put).toHaveBeenCalledWith("/producers/me/faqs/f1", { question: "שאלה 1?", answer: "חדשה" });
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
