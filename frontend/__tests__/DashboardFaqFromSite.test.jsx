// MEH-3506: the questions on the business's own website, offered in its list.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import { FaqCard } from "@/app/[locale]/producer/dashboard/edit/cards/FaqCard";

vi.unmock("next-intl");
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const T = he.dashboard.producer.faq;
const row = (n, more = {}) => ({ question: `שאלה ${n}?`, answer: `תשובה ${n}.`, shortened: false, ...more });
let site;

function Host({ website = "https://x.co.il", faqs = [] }) {
  const [p, setP] = useState({ id: "p", website, faqs });
  return (
    <NextIntlClientProvider locale="he" messages={he}>
      <FaqCard profile={p} onChange={(u) => setP((x) => ({ ...x, faqs: u(x.faqs) }))} />
    </NextIntlClientProvider>
  );
}
const read = () => fireEvent.click(screen.getByTestId("faq-from-site-read"));
const rows = () => screen.queryAllByTestId("faq-site-row");

beforeEach(() => {
  site = { status: "found", items: [row(1), row(2)] };
  api.post.mockReset().mockImplementation(async (url, body) => {
    if (url.endsWith("/from-site")) return { data: site };
    return { data: { id: `new-${body.question}`, ...body } };
  });
});
afterEach(cleanup);

describe("questions from her own website", () => {
  it("is offered only with a website, and not when the list is full", () => {
    const { unmount } = render(<Host website={null} />);
    expect(screen.queryByTestId("faq-from-site")).toBeNull();
    unmount();
    render(<Host faqs={Array.from({ length: 10 }, (_, n) => ({ id: `${n}`, question: `ש${n}?`, answer: "כ" }))} />);
    expect(screen.queryByTestId("faq-from-site")).toBeNull();
  });

  it.each([1, 2, 10])("%i found", async (count) => {
    site.items = Array.from({ length: count }, (_, n) => row(n));
    render(<Host />);
    read();
    await waitFor(() => expect(rows()).toHaveLength(count));
    expect(screen.queryByTestId("faq-from-site-read")).toBeNull();
  });

  it("opens a question in the form, saves it as she left it, and drops only its row", async () => {
    render(<Host faqs={[{ id: "a", question: "קיימת?", answer: "כן" }]} />);
    read();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(within(rows()[1]).getByRole("button", { name: "לבדיקה ולשמירה: שאלה 2?" }));
    expect(screen.getByTestId("faq-question")).toHaveValue("שאלה 2?");
    const answer = screen.getByTestId("faq-answer");
    expect(answer).toHaveValue("תשובה 2.");
    expect(answer).toHaveFocus();
    // It is unsaved text: another row must not wipe it.
    expect(screen.getAllByTestId("faq-site-pick")[0]).toBeDisabled();
    fireEvent.change(answer, { target: { value: "תשובה שתיקנתי" } });
    fireEvent.click(screen.getByTestId("faq-save"));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(api.post).toHaveBeenCalledWith("/producers/me/faqs", { question: "שאלה 2?", answer: "תשובה שתיקנתי" });
    expect(screen.getAllByTestId("faq-item")).toHaveLength(2);
    expect(within(rows()[0]).getByText("שאלה 1?")).toBeTruthy();
  });

  it("«ביטול» keeps the row and saves nothing", async () => {
    render(<Host />);
    read();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId("faq-site-pick")[0]);
    fireEvent.click(screen.getByTestId("faq-cancel"));
    expect(rows()).toHaveLength(2);
    expect(screen.getByTestId("faq-question")).toHaveValue("");
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("says when the site's answer was cut, and only then", async () => {
    site.items = [row(1, { shortened: true }), row(2)];
    render(<Host />);
    read();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId("faq-site-pick")[0]);
    expect(screen.getByTestId("faq-site-shortened")).toHaveTextContent(T.from_site_shortened);
    fireEvent.click(screen.getByTestId("faq-cancel"));
    fireEvent.click(screen.getAllByTestId("faq-site-pick")[1]);
    expect(screen.queryByTestId("faq-site-shortened")).toBeNull();
  });

  it.each([
    ["none", T.from_site_none],
    ["all_here", T.from_site_all_here],
    ["unread", T.from_site_unread],
    ["something_new", T.from_site_unread],
  ])("status %s says why there is nothing", async (status, text) => {
    site = { status, items: [] };
    render(<Host />);
    read();
    await screen.findByText(text);
    expect(screen.getByTestId("faq-from-site-read")).toBeEnabled();
  });

  it("a failed call is not blamed on the site, and the server's own words win", async () => {
    render(<Host />);
    api.post.mockRejectedValueOnce(new Error("timeout"));
    read();
    expect(await screen.findByText(T.from_site_error)).toBeTruthy();
    // the limiter's own body: {"error": …}, no `detail` (slowapi)
    api.post.mockRejectedValueOnce({ response: { status: 429, data: { error: "Rate limit exceeded: 6 per 1 hour" } } });
    read();
    expect(await screen.findByText(T.from_site_limit)).toBeTruthy();
    api.post.mockRejectedValueOnce({ response: { status: 403, data: { detail: "אין הרשאה" } } });
    read();
    expect(await screen.findByText("אין הרשאה")).toBeTruthy();
    expect(screen.queryByText(T.from_site_unread)).toBeNull();
  });

  it("focus moves to the first question found, not to the top of the page", async () => {
    site.items = [row(1), row(2)];
    render(<Host />);
    screen.getByTestId("faq-from-site-read").focus();
    read();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(document.activeElement).toBe(screen.getAllByTestId("faq-site-pick")[0]);
  });
});
