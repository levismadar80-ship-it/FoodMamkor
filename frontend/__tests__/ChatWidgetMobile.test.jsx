import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

// No floating button at any width (MEH-4821 on a phone, Sapir 29/12 on a
// computer): the header's button, the search rows and the account row open the
// panel (AssistantEntries.test.jsx).
// The widget imports `@/lib/api`; stub it so these render-only tests stay
// offline and deterministic.
//
// MEH-1617 — the widget's copy moved to the `chat.*` namespace, so it now
// needs a real NextIntlClientProvider (same harness as the EditTab* cards).
// The Hebrew assertions below are unchanged: the values in he.json are the
// same strings that used to be hardcoded, which is the point of a move.
// MEH-1981: the surface now renders CollectionNotice, whose privacy link is
// the next-intl Link — stubbed like the register/EventForm suites do, so the
// key-echo next-intl mock above/below does not drag next/navigation in.
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import api from "@/lib/api";
import ChatWidget from "@/components/ChatWidget";
import { openSiteChat } from "@/lib/business-chat";

const ask = () => act(() => openSiteChat("header"));

function mockMatchMedia(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function renderWidget(locale = "he") {
  const messages = locale === "he" ? he : en;
  return render(
    <NextIntlClientProvider locale={locale} messages={messages} onError={() => {}}>
      <ChatWidget />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("no floating button at any width", () => {
  it.each([["phone", false], ["desktop", true]])("%s: draws nothing until something opens it", (_label, desktop) => {
    mockMatchMedia(desktop);
    const { container } = renderWidget();
    expect(container).toBeEmptyDOMElement();
    ask();
    expect(screen.getByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
    // MEH-4467: at once. A question typed in the first moment is not lost.
    expect(screen.getByPlaceholderText(he.chat.input_placeholder)).toHaveFocus();
  });
});

describe("ChatWidget copy lock (MEH-1617)", () => {
  // The assertions above read their expected text from he.json, which keeps
  // them alive across a key rename but makes them blind to a copy CHANGE. This
  // is the one place that pins the literal, because "the copy does not change"
  // is the whole claim of the MEH-1617 move: these are the exact strings that
  // were hardcoded in ChatWidget.jsx before it. Changing the Hebrew copy is a
  // product decision and should red this test, not slip through an i18n edit.
  it("keeps the pre-move Hebrew copy byte-for-byte", () => {
    // MEH-4821: one name for the assistant everywhere (was «שאלו אותנו»).
    expect(he.chat.launcher_open_label).toBe("שאלו את העוזרת");
    expect(he.chat.input_placeholder).toBe("הקלידו שאלה…");
    expect(he.chat.prompts.register).toBe("איך נרשמים כבית עסק?");
    // MEH-2100: the answer is ONE line now (the register flow gained a step,
    // and the copy was rewritten as a single sentence), so the embedded-newline
    // assertion no longer applies. The half that still matters is kept: a
    // LITERAL backslash-n must never appear — that was the actual
    // escape-decoding bug this move shipped and then fixed, and it is
    // orthogonal to how many lines the string has.
    expect(he.chat.answers.register).not.toContain("\\n");
  });
});

describe("ChatWidget i18n (MEH-1617)", () => {
  it("renders in English under the en locale", () => {
    mockMatchMedia(true);
    renderWidget("en");
    ask();
    expect(screen.getByRole("dialog", { name: en.chat.panel_title })).toBeInTheDocument();
  });

  // Sapir 26/12: three questions, not six.
  it("offers three suggested questions, as one named group", () => {
    mockMatchMedia(true);
    renderWidget("he");
    ask();
    const group = screen.getByRole("list", { name: he.chat.panel_title });
    const { register, find_nearby, is_free } = he.chat.prompts;
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual([register, find_nearby, is_free]);
    // After an answer the ones not asked yet stay on offer.
    fireEvent.click(screen.getByRole("button", { name: register }));
    const after = screen.getByRole("list", { name: he.chat.panel_title });
    expect(within(after).getAllByRole("button").map((b) => b.textContent)).toEqual([find_nearby, is_free]);
  });

  it.each([
    ["he", he.chat.prompts.register, he.chat.answers.register],
    ["en", en.chat.prompts.register, en.chat.answers.register],
  ])(
    "answers a suggested prompt from the message file without an API call (%s)",
    (locale, promptText, answerText) => {
      // The regression this locks: HARDCODED_ANSWERS used to be keyed by the
      // Hebrew question string and matched byte-for-byte. Once the prompts
      // became translation keys, that lookup would miss on /en — the click
      // would fall through to POST /chat, losing the instant answer and paying
      // for it. Keying on a locale-independent id is what keeps this green in
      // BOTH locales; a text-keyed lookup reds the en row.
      mockMatchMedia(true);
      renderWidget(locale);

      ask();
      fireEvent.click(screen.getByRole("button", { name: promptText }));

      // Asserted against the log region's raw textContent rather than
      // getByText: the answers carry embedded newlines (rendered via
      // whitespace-pre-line), and getByText's whitespace normalisation will
      // not match a multi-line string.
      // 20/11: a site path in the answer renders as a link labelled with the
      // page name (ChatMessageText), so compare against the rendered form.
      const messages = locale === "he" ? he : en;
      const rendered = answerText.replace(/\/register\/producer|\/map/g, (p) =>
        messages.chat.pages[p === "/map" ? "map" : "register_business"]);
      expect(screen.getByRole("log").textContent).toContain(rendered);
      expect(api.post).not.toHaveBeenCalled();
    },
  );
});
