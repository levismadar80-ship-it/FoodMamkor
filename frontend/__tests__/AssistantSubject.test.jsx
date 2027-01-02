import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * MEH-4821: the assistant opened on a page that said what it is about. What
 * travels is the kind and the id; the words in the window follow the page.
 */
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  usePathname: () => "/events/1",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const { post, trackEvent, trackChannelClick, trackPrimaryCtaClick } = vi.hoisted(() => ({
  post: vi.fn(), trackEvent: vi.fn(), trackChannelClick: vi.fn(), trackPrimaryCtaClick: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: { post, get: vi.fn(() => Promise.resolve({ data: [] })) } }));
vi.mock("@/lib/human-check", async (original) => ({ startHumanCheck: () => {}, ...(await original()), humanCheck: async () => [] }));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent }));
vi.mock("@/lib/contact-tracking", () => ({ trackChannelClick, trackPrimaryCtaClick }));

import AssistantButton from "@/components/AssistantButton";
import AssistantSubject from "@/components/AssistantSubject";
import ChatWidget from "@/components/ChatWidget";
import { openBusinessChat } from "@/lib/business-chat";
import { bagSubject, eventSubject, groupBuySubject, workshopSubject } from "@/lib/assistant-subject";
import { guideSubject, organizerSubject } from "@/lib/page-subject";
import { rootClientMessages } from "@/lib/client-messages";

const S = he.chat.subject;
const ID = "11111111-2222-3333-4444-555555555555";
const EVENT = {
  id: ID, title: "יום פתוח במשק", description: "סיור", max_participants: 20, event_date: "2027-02-01",
  producer_id: "99999999-2222-3333-4444-555555555555", producer_name: "גבינות הגליל", producer_phone: "0501234567",
};
const event = eventSubject(EVENT, { over: false, next: false });
const other = { ...event, id: "22222222-2222-3333-4444-555555555555", name: "שוק איכרים" };
const title = (name) => he.chat.business.page_title.replace("{name}", name);

// The root catalog, so a key the layout does not ship fails here.
const page = (subject, locale = "he") => (
  <NextIntlClientProvider locale={locale} messages={rootClientMessages(locale === "he" ? he : en)}>
    {subject && <AssistantSubject key={subject.id} subject={subject} />}
    <AssistantButton />
    <ChatWidget />
  </NextIntlClientProvider>
);
const press = () => fireEvent.click(screen.getByTestId("header-assistant"));
const settle = () => act(() => Promise.resolve());
const ask = async (name) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
};
const body = (n = -1) => post.mock.calls.at(n)[1];

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { reply: "תשובה" } });
  window.matchMedia = vi.fn((query) => ({
    matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});

describe("the assistant on a page with a subject", () => {
  it("opens about the event, says so, and sends only its kind and id", async () => {
    render(page(event));
    press();
    expect(screen.getByRole("dialog", { name: title(EVENT.title) })).toBeInTheDocument();
    expect(screen.getByText(S.opening.event.replace("{name}", EVENT.title))).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith("assistant_opened", { from: "header", about: "event" });
    await ask(S.prompts.places);
    expect(body()).toEqual({
      messages: [{ role: "user", content: S.prompts.places }], locale: "he", subject: { kind: "event", id: ID },
    });
  });

  it("offers to ask who runs it, with the event's name before the question", async () => {
    render(page(event));
    press();
    await ask(S.prompts.sign_up);
    const link = screen.getByTestId("business-chat-handoff");
    expect(link).toHaveTextContent(EVENT.producer_name);
    const text = new URL(link.getAttribute("href")).searchParams.get("text");
    expect(text).toContain(`${EVENT.title}: ${S.prompts.sign_up}`);
    fireEvent.click(link);
    expect(trackChannelClick).toHaveBeenCalledWith(EVENT.producer_id, "whatsapp");
    expect(trackPrimaryCtaClick).not.toHaveBeenCalled();
  });

  it("no number on the page: no direct link", async () => {
    render(page(eventSubject({ ...EVENT, producer_phone: null }, { over: false, next: false })));
    press();
    await ask(S.prompts.sign_up);
    expect(screen.queryByTestId("business-chat-handoff")).toBeNull();
  });

  const contactOf = (over, state = {}) =>
    eventSubject({ ...EVENT, spots_left: 5, registration_method: "site_form", ...over }, { over: false, next: false, ...state }).contact;

  it.each([
    ["no sign-up needed", { registration_method: "none" }],
    ["signs up on another site", { registration_method: "external_url" }],
    ["sign-up closed", { signup_closed: true }],
    ["full, and signs up on WhatsApp", { registration_method: "whatsapp", spots_left: 0 }],
    ["over", {}, { over: true }],
  ])("%s: the page shows no number, so neither does the chat", (_, over, state) => {
    expect(contactOf(over, state)).toBeUndefined();
  });

  it("the page's own channel: a call where it only calls, and a full form still has its question button", () => {
    expect(contactOf({ registration_method: "phone" }).primary_contact_method).toBe("phone");
    expect(contactOf({ registration_method: "whatsapp" }).primary_contact_method).toBeUndefined();
    expect(contactOf({ spots_left: 0 }).id).toBe(EVENT.producer_id);
    const host = { producer_id: ID, producer_name: "מארחת", producer_phone: "0501234567" };
    const workshop = { id: ID, title: "סדנה", status: "approved", host };
    expect(workshopSubject(workshop, { over: false }).contact.name).toBe("מארחת");
    expect(workshopSubject(workshop, { over: true }).contact).toBeUndefined();
  });

  it("a guide travels by its key and has its own title", async () => {
    render(page(guideSubject("product_pricing", "איך לתמחר מוצר")));
    press();
    expect(screen.getByRole("dialog", { name: S.guide_title })).toBeInTheDocument();
    await ask(S.prompts.guide_main);
    expect(body().subject).toEqual({ kind: "guide", key: "product_pricing" });
  });

  it("a business picked on the map is asked about as on its own page", async () => {
    render(page({ kind: "business", id: ID, name: "מאפיית הדגמה" }));
    press();
    fireEvent.change(screen.getByLabelText(he.chat.input_label), { target: { value: "פתוח היום?" } });
    await ask(he.chat.send_label);
    expect(body().producer_id).toBe(ID);
    expect(body().subject).toBeUndefined();
  });

  it("a page that leaves takes its subject with it", () => {
    const { rerender } = render(page(event));
    rerender(page(null));
    press();
    expect(screen.getByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
  });
});

describe("going on to another page with the window open", () => {
  it("offers the new page, keeps what was said, and sends only what follows", async () => {
    const { rerender } = render(page(event));
    press();
    expect(screen.queryByTestId("chat-ask-this-page")).toBeNull();
    await ask(S.prompts.places);
    const log = screen.getByRole("log");
    Object.defineProperty(log, "scrollHeight", { value: 900, configurable: true });
    rerender(page(other));
    expect(screen.getByRole("dialog", { name: title(EVENT.title) })).toBeInTheDocument();
    expect(log.scrollTop).toBe(900); // the offer is the last line: brought into view
    fireEvent.click(screen.getByTestId("chat-ask-this-page"));
    expect(screen.getByRole("dialog", { name: title(other.name) })).toBeInTheDocument();
    expect(screen.getByText("תשובה")).toBeInTheDocument();
    expect(screen.getByText(S.opening.event.replace("{name}", other.name))).toBeInTheDocument();
    await ask(S.prompts.places);
    expect(body().messages).toEqual([{ role: "user", content: S.prompts.places }]);
    expect(body().subject.id).toBe(other.id);
  });

  it("an answer that arrives late stays under its own question", async () => {
    let answer;
    post.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { rerender } = render(page(event));
    press();
    await ask(S.prompts.places);
    rerender(page(other));
    press();
    await act(async () => { answer({ data: { reply: "תשובה מאוחרת" } }); });
    const log = screen.getByRole("log").textContent;
    expect(log.indexOf("תשובה מאוחרת")).toBeLessThan(log.indexOf(other.name));
  });

  it("a failure that arrives late is said under its own question too", async () => {
    let fail;
    post.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const { rerender } = render(page(event));
    press();
    await ask(S.prompts.places);
    rerender(page(other));
    press();
    await act(async () => { fail(new Error("network")); });
    const log = screen.getByRole("log").textContent;
    expect(log).toContain(he.chat.error_generic);
    expect(log.indexOf(he.chat.error_generic)).toBeLessThan(log.indexOf(other.name));
  });

  it("a failure is not wiped by the next question that waits behind it", async () => {
    let fail;
    post.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    act(() => openBusinessChat({ id: ID, name: "מאפיית הדגמה", prompts: [], ask: "פתוח היום?" }));
    render(page(null));
    await settle();
    act(() => openBusinessChat({ id: ID, name: "מאפיית הדגמה", prompts: [], ask: "יש חניה?" }));
    await act(async () => { fail(new Error("network")); });
    const log = screen.getByRole("log").textContent;
    expect(log.indexOf(he.chat.error_generic)).toBeGreaterThan(log.indexOf("פתוח היום?"));
    expect(log.indexOf(he.chat.error_generic)).toBeLessThan(log.indexOf("יש חניה?"));
  });

  it("nothing asked yet: the opening line is replaced, not repeated", () => {
    const { rerender } = render(page(event));
    press();
    rerender(page(other));
    press();
    expect(screen.queryByText(S.opening.event.replace("{name}", EVENT.title))).toBeNull();
  });

  it("a business's conversation still starts afresh", async () => {
    render(page(event));
    press();
    await ask(S.prompts.places);
    act(() => openBusinessChat({ id: ID, name: "מאפיית הדגמה", prompts: [] }));
    expect(screen.queryByText("תשובה")).toBeNull();
  });
});

describe("the English site", () => {
  it("tells the server, in every kind of chat", async () => {
    render(page(null, "en"));
    press();
    fireEvent.change(screen.getByLabelText(en.chat.input_label), { target: { value: "Hello" } });
    await ask(en.chat.send_label);
    expect(body()).toEqual({ messages: [{ role: "user", content: "Hello" }], locale: "en" });
  });
});

describe("was this helpful", () => {
  it.each(["yes", "no"])("%s is counted once, with no words of the visitor", async (helped) => {
    render(page(event));
    press();
    expect(screen.queryByTestId("answer-helped")).toBeNull();
    await ask(S.prompts.places);
    const row = within(screen.getByTestId("answer-helped"));
    fireEvent.click(row.getByRole("button", { name: he.chat.helped[helped] }));
    expect(trackEvent).toHaveBeenLastCalledWith("assistant_answer_rated", { helped, about: "event" });
    expect(row.getByRole("status")).toHaveTextContent(he.chat.helped.thanks);
    expect(row.queryByRole("button")).toBeNull();
  });

  it("asks again under the next answer", async () => {
    render(page(event));
    press();
    await ask(S.prompts.places);
    fireEvent.click(screen.getByRole("button", { name: he.chat.helped.yes }));
    await ask(S.prompts.sign_up);
    expect(screen.getByRole("button", { name: he.chat.helped.yes })).toBeInTheDocument();
  });
});

describe("the questions a page offers", () => {
  const ids = (subject) => subject.prompts.map((p) => p.id);

  it("only what the page answers, three at most", () => {
    expect(ids(event)).toEqual(["places", "sign_up", "what_happens"]);
    expect(ids(eventSubject({ ...EVENT, max_participants: null, description: "" }, { over: false, next: false }))).toEqual(["sign_up"]);
    expect(ids(eventSubject(EVENT, { over: true, next: true }))).toEqual(["next_date", "what_happens"]);
    const workshop = { id: ID, title: "סדנה", status: "approved", max_participants: 8, included: "חומרים", requirements: "סינר", allergens: ["milk"] };
    expect(ids(workshopSubject(workshop, { over: false }))).toEqual(["places", "included", "bring"]);
    expect(ids(workshopSubject({ ...workshop, included: null, requirements: null, allergens: [] }, { over: true }))).toEqual([]);
    expect(ids(groupBuySubject({ id: ID, title: "קמח" }, { joinable: true }))).toEqual(["join_until"]);
    expect(ids(bagSubject({ id: ID, state: "sold_out" }, "סל"))).toEqual([]);
    expect(ids(organizerSubject({ id: ID, name: "שוק", upcoming_events: [] }))).toEqual([]);
  });

  it("a workshop waiting for approval has no subject", () => {
    expect(workshopSubject({ id: ID, title: "סדנה", status: "pending" }, { over: false })).toBeNull();
  });

  it("every question and kind has words in both languages, and none is left over", () => {
    const source = ["lib/assistant-subject.js", "lib/page-subject.js"].map((f) => readFileSync(join(process.cwd(), f), "utf8")).join("\n");
    for (const messages of [he, en]) {
      for (const id of Object.keys(messages.chat.subject.prompts)) expect(source, id).toContain(`"${id}"`);
      expect(Object.keys(messages.chat.subject.opening)).toEqual(["event", "group_buy", "rescue_bag", "organizer", "guide"]);
    }
  });

  it("every guide page's key is one the server has", () => {
    const guides = JSON.parse(readFileSync(join(process.cwd(), "../backend/app/data/chat_guides.json"), "utf8")).guides.map((g) => g.key);
    const owner = readFileSync(join(process.cwd(), "lib/owner-guides.js"), "utf8");
    const slugs = [...owner.matchAll(/\{ slug: "([a-z-]+)"/g)].map((m) => m[1].replaceAll("-", "_"));
    expect(slugs.length).toBeGreaterThan(5);
    for (const key of [...slugs, "orders", "group_buys", "rescue"]) expect(guides).toContain(key);
  });
});
