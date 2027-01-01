/**
 * MEH-4467 — «הצעת ניסוח» in the update form, the answer to a question and the
 * owner story: an empty field asks for a few words and sends nothing; a
 * suggestion reaches the field only on «שימוש בהצעה», and nothing is saved.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { PostsCard } from "@/app/[locale]/producer/dashboard/offer/PostsCard";
import { FaqCard } from "@/app/[locale]/producer/dashboard/edit/cards/FaqCard";
import { OwnerStoryCard } from "@/app/[locale]/producer/dashboard/edit/cards/OwnerStoryCard";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink }));

const W = {
  ...he.settings.products.describe,
  ...he.dashboard.producer.writing_help,
  failed: he.error.api.writing_help_unavailable,
};
const URL = "/producers/me/writing-help";
const PLACES = {
  update: { ui: () => <PostsCard approved />, field: "posts-body" },
  faq: { ui: () => <FaqCard profile={{ faqs: [] }} onChange={() => {}} />, field: "faq-answer" },
  story: { ui: () => <OwnerStoryCard profile={{}} onSave={() => {}} />, field: "owner-bio-input" },
};

async function mount(kind) {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {PLACES[kind].ui()}
    </NextIntlClientProvider>,
  );
  return screen.findByTestId(PLACES[kind].field);
}
const press = () => fireEvent.click(screen.getByRole("button", { name: W.cta }));
const asked = () => api.post.mock.calls.filter(([u]) => u === URL);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
  api.post.mockResolvedValue({ data: { text: "ביום חמישי יש חלות." } });
});

describe.each(Object.keys(PLACES))("«הצעת ניסוח»: %s (MEH-4467)", (kind) => {
  it("an empty field asks for a few words and sends nothing", async () => {
    await mount(kind);
    press();
    expect(await screen.findByText(W.no_name)).toBeInTheDocument();
    expect(asked()).toHaveLength(0);
  });

  it("the edited suggestion lands in the field on «שימוש בהצעה», with the focus; nothing is saved", async () => {
    const field = await mount(kind);
    fireEvent.change(field, { target: { value: " חלות חמישי " } });
    press();
    const box = await screen.findByLabelText(W.preview_label);
    expect(asked()).toEqual([[URL, { kind, text: "חלות חמישי" }]]);
    expect(field).toHaveValue(" חלות חמישי ");
    fireEvent.change(box, { target: { value: "ביום חמישי יש חלות טריות." } });
    fireEvent.click(screen.getByRole("button", { name: W.use }));
    expect(field).toHaveValue("ביום חמישי יש חלות טריות.");
    await waitFor(() => expect(field).toHaveFocus());
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.put).not.toHaveBeenCalled();
  });

  it("«ביטול» and a failure both leave the owner's words", async () => {
    const field = await mount(kind);
    fireEvent.change(field, { target: { value: "חלות" } });
    press();
    await screen.findByLabelText(W.preview_label);
    fireEvent.click(screen.getByRole("button", { name: W.cancel }));
    api.post.mockRejectedValueOnce({ response: { status: 503 } });
    press();
    expect(await screen.findByText(W.failed)).toBeInTheDocument();
    expect(field).toHaveValue("חלות");
  });
});

describe("«הצעת ניסוח»: what differs between the places (MEH-4467)", () => {
  it("an answer sends its question too", async () => {
    const field = await mount("faq");
    fireEvent.change(screen.getByTestId("faq-question"), { target: { value: "יש משלוחים?" } });
    fireEvent.change(field, { target: { value: "כן" } });
    press();
    await screen.findByLabelText(W.preview_label);
    expect(asked()[0][1]).toEqual({ kind: "faq", text: "כן", question: "יש משלוחים?" });
  });

  it("a changed question drops the suggestion for the old one, on its way or open", async () => {
    const field = await mount("faq");
    const question = screen.getByTestId("faq-question");
    fireEvent.change(question, { target: { value: "יש משלוחים?" } });
    fireEvent.change(field, { target: { value: "כן" } });
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    press();
    fireEvent.change(question, { target: { value: "יש חניה?" } });
    answer({ data: { text: "כן, יש משלוחים." } });
    await waitFor(() => expect(screen.queryByText(W.loading)).toBeNull());
    expect(screen.queryByLabelText(W.preview_label)).toBeNull();

    press();
    await screen.findByLabelText(W.preview_label);
    fireEvent.change(question, { target: { value: "יש חניה לנכים?" } });
    expect(screen.queryByLabelText(W.preview_label)).toBeNull();
    expect(field).toHaveValue("כן");
    expect(screen.getByTestId("faq-save")).toBeEnabled();
  });
});

const SAVE = { update: "posts-publish", faq: "faq-save" };
const saveOf = (kind) =>
  kind === "story"
    ? screen.getByRole("button", { name: he.dashboard.producer.owner_story.save_cta })
    : screen.getByTestId(SAVE[kind]);

describe.each(Object.keys(PLACES))("«הצעת ניסוח» and newer words: %s (MEH-4467)", (kind) => {
  async function open() {
    const field = await mount(kind);
    if (kind === "faq") fireEvent.change(screen.getByTestId("faq-question"), { target: { value: "מתי?" } });
    fireEvent.change(field, { target: { value: "חלות" } });
    return field;
  }

  it("the save waits while a suggestion waits for a choice", async () => {
    await open();
    expect(saveOf(kind)).toBeEnabled();
    press();
    await screen.findByLabelText(W.preview_label);
    expect(saveOf(kind)).toBeDisabled();
    expect(screen.getByText(W.choose)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: W.cancel }));
    expect(saveOf(kind)).toBeEnabled();
  });

  it("words typed after the press are never replaced", async () => {
    const field = await open();
    let answer;
    api.post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    press();
    fireEvent.change(field, { target: { value: "חלות ולחם" } });
    answer({ data: { text: "יש חלות." } });
    await waitFor(() => expect(screen.queryByText(W.loading)).toBeNull());
    expect(screen.queryByLabelText(W.preview_label)).toBeNull();

    press();
    await screen.findByLabelText(W.preview_label);
    fireEvent.change(field, { target: { value: "חלות ולחם שיפון" } });
    expect(screen.queryByLabelText(W.preview_label)).toBeNull();
    expect(field).toHaveValue("חלות ולחם שיפון");
  });
});
