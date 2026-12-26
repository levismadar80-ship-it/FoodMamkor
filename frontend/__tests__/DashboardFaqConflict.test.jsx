/**
 * MEH-3506 — the line under an answer that contradicts the page. Real he.json.
 *
 * Cells: 0 / 1 / many conflicts × card closed / open; a failed check; closing;
 * a save asks again; an old answer of the server after a newer one; every
 * subject has words and a registered link.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import he from "../messages/he.json";
import { ANCHOR_TO_KEY, KEY_TO_GROUP } from "../lib/dashboard-edit-anchors";

const api = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

import { FaqCard } from "@/app/[locale]/producer/dashboard/edit/cards/FaqCard";
import { SUBJECT_ANCHOR } from "@/app/[locale]/producer/dashboard/edit/cards/FaqConflict";

const CHECK = "/producers/me/faqs/check";
const T = he.dashboard.producer.faq;
const faq = (n) => ({ id: `f${n}`, question: `שאלה ${n}?`, answer: `תשובה ${n}` });
const many = (n) => Array.from({ length: n }, (_, i) => faq(i));

function Host({ faqs, active }) {
  const [profile, setProfile] = useState({ id: "p", faqs });
  return <FaqCard profile={profile} active={active} onChange={(update) => setProfile((p) => ({ ...p, faqs: update(p.faqs) }))} />;
}
const page = (faqs, active) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <Host faqs={faqs} active={active} />
  </NextIntlClientProvider>
);
const checks = () => api.post.mock.calls.filter(([url]) => url === CHECK).length;

beforeEach(() => {
  api.post.mockReset();
  api.put.mockReset();
});

describe("FaqConflict (MEH-3506)", () => {
  it("asks when the card opens with an answer, not while closed and not with none", async () => {
    api.post.mockResolvedValue({ data: [] });
    const view = render(page(many(1), false));
    expect(checks()).toBe(0);
    view.rerender(page(many(1), true));
    await waitFor(() => expect(checks()).toBe(1));
    expect(screen.queryByTestId("faq-conflict")).toBeNull();
    view.unmount();
    render(page([], true));
    expect(checks()).toBe(1);
  });

  it("many: a line only under the answers that conflict, linked to the right card", async () => {
    api.post.mockResolvedValue({ data: [{ id: "f0", subject: "delivery" }, { id: "f2", subject: "pickup" }] });
    render(page(many(3), true));
    expect(await screen.findAllByTestId("faq-conflict")).toHaveLength(2);
    const [first, second, third] = screen.getAllByTestId("faq-item");
    expect(within(first).getByTestId("faq-conflict")).toHaveTextContent("על המשלוחים");
    expect(within(first).getByTestId("faq-conflict-link")).toHaveAttribute("href", "#delivery");
    expect(within(second).queryByTestId("faq-conflict")).toBeNull();
    expect(within(third).getByTestId("faq-conflict-link")).toHaveAttribute("href", "#locations");
  });

  it("a failed check says nothing", async () => {
    api.post.mockRejectedValue(new Error("429"));
    render(page(many(1), true));
    await waitFor(() => expect(checks()).toBe(1));
    expect(screen.queryByTestId("faq-conflict")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a closed line stays closed when the card is opened again", async () => {
    api.post.mockResolvedValue({ data: [{ id: "f0", subject: "hours" }] });
    const view = render(page(many(1), true));
    fireEvent.click(await screen.findByTestId("faq-conflict-close"));
    expect(screen.queryByTestId("faq-conflict")).toBeNull();
    view.rerender(page(many(1), false));
    view.rerender(page(many(1), true));
    await waitFor(() => expect(checks()).toBe(2));
    await vi.mocked(api.post).mock.results[1].value; // the second reply is in
    view.rerender(page(many(1), true));
    expect(screen.queryByTestId("faq-conflict")).toBeNull();
  });

  it("saving an answer drops its line, asks again, and an older reply does not bring it back", async () => {
    let old;
    api.post.mockResolvedValueOnce({ data: [{ id: "f0", subject: "hours" }] });
    const view = render(page(many(1), true));
    await screen.findByTestId("faq-conflict");
    view.rerender(page(many(1), false));
    api.post.mockReturnValueOnce(new Promise((done) => { old = done; }));
    view.rerender(page(many(1), true)); // asked before the save, answers after it
    api.put.mockResolvedValue({ data: { ...faq(0), answer: "מתוקנת" } });
    api.post.mockResolvedValueOnce({ data: [] });
    fireEvent.click(screen.getByTestId("faq-edit"));
    fireEvent.change(screen.getByLabelText(T.answer_label), { target: { value: "מתוקנת" } });
    fireEvent.click(screen.getByTestId("faq-save"));
    await screen.findByTestId("faq-saved");
    await waitFor(() => expect(checks()).toBe(3));
    await act(async () => old({ data: [{ id: "f0", subject: "hours" }] }));
    expect(screen.queryByTestId("faq-conflict")).toBeNull();
  });

  it("every subject the server can send has words and a link that opens a card", () => {
    const source = readFileSync("../backend/app/services/faq_page_check.py", "utf8");
    const subjects = [...source.match(/SUBJECTS = \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    expect(subjects.length).toBeGreaterThan(0);
    expect(Object.keys(SUBJECT_ANCHOR).sort()).toEqual([...subjects].sort());
    for (const subject of subjects) {
      expect(T.conflict_about[subject], subject).toBeTruthy();
      expect(KEY_TO_GROUP[ANCHOR_TO_KEY[SUBJECT_ANCHOR[subject]]], subject).toBeTruthy();
    }
  });
});
