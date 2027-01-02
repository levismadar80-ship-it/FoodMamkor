import { createElement } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * Refs MEH-4467 — /help: the questions of customers and of businesses on one
 * page, with a search. States: no search (all closed) · 0 / 1 / many matches.
 * The page runs on the real catalogs, so a key that does not exist throws.
 */
const CATALOG = { he, en };
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async ({ locale, namespace }) => createTranslator({
    locale, namespace, messages: CATALOG[locale], onError: (e) => { throw e; },
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => createElement("a", { href, ...rest }, children),
  usePathname: () => "/help",
}));

import HelpPage from "@/app/[locale]/help/page";
import { businessHelp, customerHelp } from "@/lib/help-topics";
import { indexGuideCards } from "@/lib/owner-guides";

async function open(locale = "he") {
  const ui = await HelpPage({ params: Promise.resolve({ locale }) });
  return render(<NextIntlClientProvider locale={locale} messages={CATALOG[locale]} onError={(e) => { throw e; }}>{ui}</NextIntlClientProvider>);
}
// <details>: a question, or a row that folds a whole topic (or the guides).
const folds = () => screen.queryAllByTestId(/^help-topic-|^help-guides$/).filter((d) => d.tagName === "DETAILS");
const rows = () => screen.queryAllByRole("group").filter((d) => !folds().includes(d));
const jump = (name) => screen.queryByRole("link", { name });
const search = (text) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const allTopics = () => [...customerHelp(), ...businessHelp()].flatMap((g) => g.topics);

afterEach(() => vi.unstubAllEnvs());

describe("/help", () => {
  it.each(["he", "en"])("[%s] with no search shows every question, all closed, and every guide", async (locale) => {
    await open(locale);
    expect(rows()).toHaveLength(allTopics().length);
    expect(rows().filter((d) => d.open)).toHaveLength(0);
    const guides = within(screen.getByTestId("help-guides")).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(guides).toEqual(indexGuideCards().flatMap((g) => g.cards.map((c) => c.href)));
    expect(guides.length).toBeGreaterThan(10);
  });

  it("no search: every topic is the same row, and only the first of each part is open", async () => {
    await open();
    const [c, b] = [customerHelp(), businessHelp()];
    expect(folds()).toHaveLength(c.length + b.length + 1);
    expect(folds().filter((d) => d.open)).toEqual([folds()[0], folds()[c.length]]);
    expect(rows().filter((d) => !folds().some((f) => f.contains(d)))).toHaveLength(0);
    fireEvent.click(folds()[1].querySelector("summary"));
    expect(folds()[1].open).toBe(true);
    expect(within(folds()[1]).getAllByRole("group")).toHaveLength(c[1].topics.length);
  });

  it("every topic and the guides are headings, so a screen reader can jump between them", async () => {
    await open();
    for (const d of folds()) expect(within(d.querySelector("summary")).getByRole("heading", { level: 3 })).toBeInTheDocument();
  });

  it("a guide found by its first line shows that line", async () => {
    await open();
    const card = indexGuideCards().flatMap((g) => g.cards)[0];
    const preview = card.preview.split(".").reduce((o, k) => o?.[k], he) ?? card.preview;
    expect(screen.queryByText(preview)).toBeNull();
    search(preview);
    expect(screen.getByText(preview)).toBeInTheDocument();
  });

  // `group-open:` follows every open <details> above it: with an unnamed group
  // the arrow of each closed question turned when its topic opened.
  it("a question's arrow follows its own row, not the topic around it", async () => {
    await open();
    for (const d of rows()) {
      expect(d.className.split(/\s+/)).toContain("group/faq");
      expect(d.querySelector("svg").getAttribute("class")).toContain("group-open/faq:rotate-180");
    }
  });

  it("a search unfolds: no match hides behind a topic row", async () => {
    await open();
    search("תשלום");
    const topics = folds().filter((d) => d.dataset.testid !== "help-guides");
    expect(topics.length).toBeGreaterThan(1);
    expect(topics.filter((d) => !d.open)).toHaveLength(0);
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(folds().filter((d) => d.open)).toHaveLength(2);
  });

  it("no answer has markup this page would print as it is", async () => {
    const { container } = await open();
    expect(container.textContent).not.toMatch(/\*\*|<link>|\{\w+\}/);
  });

  it("emits no FAQPage JSON-LD: the page that owns each question does", async () => {
    const { container } = await open();
    expect(container.innerHTML).not.toContain("application/ld+json");
  });

  // Sapir 1/1/2027: "ללקוחות" stood twice, as a jump link and as the heading under it.
  it("the two parts are two tabs: one shows at a time, and a tab's name is not drawn again as a heading", async () => {
    await open();
    const business = he.nav.footer.group_business_heading;
    expect(screen.getByRole("tab", { name: he.help.customers })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: he.help.customers })).toHaveClass("sr-only");
    fireEvent.click(screen.getByRole("tab", { name: business }));
    expect(screen.getByRole("tab", { name: business })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: business })).toHaveClass("sr-only");
  });

  it("many matches: only matching rows, closed, headings of empty parts gone", async () => {
    await open();
    search("תשלום");
    const n = rows().length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThan(allTopics().length);
    expect(rows().filter((d) => d.open)).toHaveLength(0);
    expect(jump(he.help.customers)).toBeNull();
  });

  it("one match: the question opens; clearing the search closes it again", async () => {
    await open();
    search("בעילום שם");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].open).toBe(true);
    expect(screen.queryByRole("region", { name: he.help.customers })).toBeNull();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(rows()).toHaveLength(allTopics().length);
    expect(rows().filter((d) => d.open)).toHaveLength(0);
  });

  it("an order that went wrong: one tap to «ההזמנות שלי», and the way without an account", async () => {
    await open();
    const box = screen.getByRole("region", { name: he.help.order_problem.title });
    expect(within(box).getByRole("link", { name: he.my_orders.title })).toHaveAttribute("href", "/my-orders");
    expect(box).toHaveTextContent("הקישור להזמנה מגיע בוואטסאפ כשבית העסק עונה.");
    // Sapir 2/1/2027: the business first; we are a link under it, on the order topic.
    expect(box).toHaveTextContent(he.help.order_problem.lead);
    expect(within(box).getAllByRole("link").map((l) => l.textContent)).toEqual([he.my_orders.title, he.nav.footer.contact]);
    expect(within(box).getByRole("link", { name: he.nav.footer.contact })).toHaveAttribute("href", "/contact?topic=order");
    for (const word of ["בעיה בהזמנה", "ביטול", "החזר"]) {
      search(word);
      expect(screen.getByRole("region", { name: he.help.order_problem.title })).toBeInTheDocument();
    }
    search("רישיון");
    expect(screen.queryByRole("region", { name: he.help.order_problem.title })).toBeNull();
  });

  it("zero matches: says so and offers the contact form", async () => {
    await open();
    expect(screen.getByRole("searchbox")).toHaveClass("rounded-full");
    search("קסדת אופנוע");
    expect(rows()).toHaveLength(0);
    expect(screen.getByText(he.help.empty_title)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: he.nav.footer.contact })).toHaveAttribute("href", "/contact");
  });

  // What people type is not always the word the answer uses.
  it.each([
    ["משלוחים", he.shopper_faq.items.pickup.q],
    ["ביטול", he.group_buys.faq.items.cancel.q],
    ["אשראי", he.shopper_faq.items.pay.q],
    ["מנוי", he.about_business.faq.cost.q],
    ["אקסל", he.join.faq.q_integrations],
    ["רישיון", he.about_business.faq.license.q],
  ])("searching «%s» finds «%s»", async (word, question) => {
    await open();
    search(word);
    expect(screen.getByText(question)).toBeInTheDocument();
  });

  it("rescue bags are listed only while the feature is live", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    await open();
    expect(screen.queryByText(he.rescue.faq.items.contents.q)).toBeNull();
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    await open();
    expect(screen.getByText(he.rescue.faq.items.contents.q)).toBeInTheDocument();
  });

  it("every extra search word belongs to a question that is on the page", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const ids = new Set(allTopics().map((t) => t.id));
    for (const [group, words] of Object.entries(he.help.words)) {
      for (const key of Object.keys(words)) expect(ids).toContain(`${group}.${key}`);
    }
  });
});
