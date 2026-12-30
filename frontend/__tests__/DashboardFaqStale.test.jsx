// MEH-3506: an answer not gone over for half a year asks «is it still right?».
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import { FaqCard } from "@/app/[locale]/producer/dashboard/edit/cards/FaqCard";

vi.unmock("next-intl");
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const FAQS = ["a", "b", "c"].map((id) => ({ id, question: `שאלה ${id}?`, answer: `תשובה ${id}` }));
let conflicts = [];

function Host({ faqs, stale }) {
  const [p, setP] = useState({ id: "p", faqs, stale_faq_ids: stale });
  return (
    <NextIntlClientProvider locale="he" messages={he}>
      <FaqCard
        profile={p}
        active
        onChange={(u) => setP((x) => ({ ...x, faqs: u(x.faqs) }))}
        onStillRight={(id) => setP((x) => ({ ...x, stale_faq_ids: x.stale_faq_ids.filter((y) => y !== id) }))}
      />
    </NextIntlClientProvider>
  );
}
const lines = () => screen.queryAllByTestId("faq-stale");
const note = () => screen.queryByTestId("faq-stale-note")?.textContent ?? null;
const ONE = "יש תשובה אחת שלא בדקתם יותר מחצי שנה. היא עדיין נכונה?";

beforeEach(() => {
  conflicts = [];
  api.post.mockReset().mockImplementation(async (url) => ({ data: url.endsWith("/check") ? conflicts : { detail: "confirmed" } }));
  api.put.mockReset();
});

describe("an old answer in the owner's list", () => {
  it.each([
    [[], 0, null],
    [["b"], 1, ONE],
    [["a", "c"], 2, "יש שתי תשובות שלא בדקתם יותר מחצי שנה. הן עדיין נכונות?"],
    [["a", "b", "c"], 3, "יש 3 תשובות שלא בדקתם יותר מחצי שנה. הן עדיין נכונות?"],
    [undefined, 0, null],
  ])("ids %j draw %i buttons, and the question once over the list", async (stale, count, question) => {
    render(<Host faqs={FAQS} stale={stale} />);
    expect(lines()).toHaveLength(count);
    expect(note()).toBe(question);
  });

  it("«כן» sends that answer's id and only its line goes", async () => {
    render(<Host faqs={FAQS} stale={["a", "b"]} />);
    fireEvent.click(within(lines()[1]).getByRole("button", { name: "כן, עדיין נכונה: שאלה b?" }));
    await waitFor(() => expect(lines()).toHaveLength(1));
    expect(note()).toBe(ONE);
    expect(api.post).toHaveBeenCalledWith("/producers/me/faqs/b/confirm");
    expect(within(screen.getAllByTestId("faq-item")[0]).queryByTestId("faq-stale")).toBeTruthy();
    expect(screen.getAllByTestId("faq-edit")[1]).toHaveFocus();
  });

  it("a failure keeps the line and says so", async () => {
    render(<Host faqs={FAQS} stale={["a"]} />);
    api.post.mockRejectedValueOnce(new Error("down"));
    fireEvent.click(screen.getByTestId("faq-stale-yes"));
    await screen.findByText(he.error.generic);
    expect(lines()).toHaveLength(1);
    expect(screen.getByTestId("faq-stale-yes")).toBeEnabled();
  });

  it("an answer that contradicts the page shows that line instead", async () => {
    conflicts = [{ id: "a", subject: "delivery" }];
    render(<Host faqs={FAQS} stale={["a", "b"]} />);
    await screen.findByTestId("faq-conflict");
    expect(lines()).toHaveLength(1);
    expect(note()).toBe(ONE);
  });

  it("saving the answer also takes the line away", async () => {
    render(<Host faqs={FAQS} stale={["a"]} />);
    api.put.mockResolvedValue({ data: { ...FAQS[0], answer: "חדשה" } });
    fireEvent.click(screen.getAllByTestId("faq-edit")[0]);
    fireEvent.change(screen.getByDisplayValue("תשובה a"), { target: { value: "חדשה" } });
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.faq.save_cta }));
    await waitFor(() => expect(lines()).toHaveLength(0));
  });
});
