import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * MEH-4821 (Sapir 25/12/2026): every way into the AI assistant on a phone, now
 * that no button floats there. Each opens the one panel, says what it answers
 * about, and is counted by where it was tapped.
 */
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(() => Promise.resolve({ data: [] })) } }));
const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent }));

import AssistantButton, { AssistantRow } from "@/components/AssistantButton";
import AccountSheet from "@/components/AccountSheet";
import ChatWidget from "@/components/ChatWidget";
import { openBusinessChat, openSiteChat } from "@/lib/business-chat";
import api from "@/lib/api";

const BUSINESS = { id: "11111111-2222-3333-4444-555555555555", name: "מאפיית הדגמה", topics: [] };
const businessTitle = he.chat.business.page_title.replace("{name}", BUSINESS.name);
const intl = (ui) => <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>;

beforeEach(() => {
  trackEvent.mockClear();
  window.matchMedia = vi.fn((query) => ({
    matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});

describe("the assistant on a phone (MEH-4821)", () => {
  it("the button beside the search opens the site assistant", () => {
    render(intl(<><AssistantButton /><ChatWidget launcher={false} /></>));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: he.chat.launcher_open_label }));
    expect(screen.getByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith("assistant_opened", { from: "header", about: "site" });
  });

  it("on a business page the same button opens it about that business", () => {
    render(intl(<><AssistantButton askBusiness={(from) => openBusinessChat(BUSINESS, from)} /><ChatWidget launcher={false} /></>));
    fireEvent.click(screen.getByRole("button", { name: he.chat.business.find_ask }));
    expect(screen.getByRole("dialog", { name: businessTitle })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith("assistant_opened", { from: "header", about: "business" });
  });

  it("the site button after a business chat starts a site conversation, not the business's", () => {
    render(intl(<><AssistantButton /><ChatWidget launcher={false} /></>));
    fireEvent.click(screen.getByTestId("header-assistant")); // mounts and closes once, so the listener is live
    fireEvent.click(screen.getByRole("button", { name: he.chat.panel_close_label }));
    openBusinessChatInAct();
    expect(screen.getByRole("dialog", { name: businessTitle })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: he.chat.panel_close_label }));
    fireEvent.click(screen.getByTestId("header-assistant"));
    expect(screen.getByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
  });

  it("a tap before the lazy panel has loaded still opens it", () => {
    const { rerender } = render(intl(<AssistantButton />));
    fireEvent.click(screen.getByTestId("header-assistant"));
    rerender(intl(<><AssistantButton /><ChatWidget launcher={false} /></>));
    expect(screen.getByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
  });

  it("closing it the first time returns focus to the button, though the panel loaded after the tap", () => {
    const { rerender } = render(intl(<AssistantButton />));
    const button = screen.getByTestId("header-assistant");
    fireEvent.click(button);
    rerender(intl(<><AssistantButton /><ChatWidget launcher={false} /></>));
    screen.getByLabelText(he.chat.input_label).focus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("the row in the search says in words what it is", () => {
    const onClick = vi.fn();
    render(intl(<AssistantRow onClick={onClick} />));
    const row = screen.getByTestId("search-ask-assistant");
    expect(row).toHaveTextContent(he.chat.launcher_open_label);
    expect(row).toHaveTextContent(he.chat.ask_row_hint);
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("the row leaves a computer only where nothing was typed", () => {
    const { rerender } = render(intl(<AssistantRow onClick={() => {}} />));
    expect(screen.getByTestId("search-ask-assistant")).not.toHaveClass("md:hidden");
    rerender(intl(<AssistantRow phoneOnly onClick={() => {}} />));
    expect(screen.getByTestId("search-ask-assistant")).toHaveClass("md:hidden");
  });

  const sheet = (props) => render(intl(<><AccountSheet open onClose={props.onClose ?? (() => {})} user={{ name: "דנה כהן", role: "user" }} logout={() => {}} {...props} /><ChatWidget launcher={false} /></>));

  it.each([["before the panel has loaded", ""], ["with the panel loaded", "loaded"], ["with the window already open", "open"]])(
    "the words of a search that found nothing are asked as the panel opens, and not counted: %s",
    async (_name, before) => {
      api.post.mockReset().mockResolvedValue({ data: { reply: "תשובה" } });
      if (before) render(intl(<ChatWidget launcher={false} />));
      if (before === "open") act(() => openSiteChat("header"));
      act(() => openSiteChat("no_results", " איך עובדת קבוצת רכישה "));
      if (!before) render(intl(<ChatWidget launcher={false} />));
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
      expect(api.post.mock.calls[0][1].messages.at(-1)).toEqual({ role: "user", content: "איך עובדת קבוצת רכישה" });
      expect(trackEvent).toHaveBeenCalledWith("assistant_opened", { from: "no_results", about: "site" });
    },
  );

  it("the account menu has the row, and it closes the menu", async () => {
    const onClose = vi.fn();
    sheet({ onClose });
    fireEvent.click(within(screen.getByRole("dialog")).getByTestId("account-ask-assistant"));
    expect(onClose).toHaveBeenCalled();
    expect(await screen.findByRole("dialog", { name: he.chat.panel_title })).toBeInTheDocument();
    expect(trackEvent).toHaveBeenCalledWith("assistant_opened", { from: "account_menu", about: "site" });
  });

  it("not in the dashboard's or the admin's account menu: the chat is not there", () => {
    sheet({ workArea: true });
    expect(screen.queryByTestId("account-ask-assistant")).toBeNull();
  });
});

function openBusinessChatInAct() {
  // A page control outside React opens it, as BusinessQuickFind does.
  render(<button type="button" onClick={() => openBusinessChat(BUSINESS)}>b</button>); // eslint-disable-line design-system/no-html-button -- a test double
  fireEvent.click(screen.getByText("b"));
}
