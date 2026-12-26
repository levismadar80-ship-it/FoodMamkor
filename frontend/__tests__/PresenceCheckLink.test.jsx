// MEH-4407 prefill (Sapir 23/12): the opening question, and the website link
// it leads to, mark some answers in advance; a read that fails, or
// nothing picked, leaves the check as it was.
import { Activity } from "react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import PresenceCheck from "@/components/join/PresenceCheck";
import api from "@/lib/api";
import { trackEvent } from "@/lib/analytics";

vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

const SHOP = {
  ok: true, url: "https://bakery.example.co.il/", products: [{ name: "חלה", price_min: "22" }],
  opening_hours: ["Sunday 08:00-14:00"], store: "shopify", whatsapp_link: false,
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/he/join/check");
  api.post.mockReset();
});
afterEach(() => window.history.replaceState(null, "", "/"));

const question = () => screen.getByTestId("presence-question");
const pressed = () => within(question()).queryAllByRole("button", { pressed: true }).map((b) => b.dataset.testid);
const place = (id) => fireEvent.click(screen.getByTestId(`presence-place-${id}`));
const start = () => fireEvent.click(screen.getByTestId("presence-start"));
const giveSite = (url) => {
  place("site");
  fireEvent.change(screen.getByTestId("presence-url"), { target: { value: url } });
};
const answer = (id) => fireEvent.click(screen.getByTestId(`presence-answer-${id}`));

it("no link: the check starts as before and nothing is fetched", () => {
  renderHe(<PresenceCheck />);
  start();
  expect(question().dataset.question).toBe("type");
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByTestId("presence-suggested")).toBeNull();
});

it("her website: nothing is read until she ticks that it is hers", () => {
  renderHe(<PresenceCheck />);
  giveSite("bakery.example.co.il");
  start();
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.getByTestId("presence-link-error")).toBeInTheDocument();
  expect(screen.queryByTestId("presence-question")).toBeNull();
});

it("her website: the found answers are pre-selected and she can pick another", async () => {
  api.post.mockResolvedValue({ data: SHOP });
  renderHe(<PresenceCheck />);
  giveSite("bakery.example.co.il");
  fireEvent.click(screen.getByTestId("presence-owner"));
  start();
  await screen.findByTestId("presence-question");
  expect(api.post).toHaveBeenCalledWith("/register/producer/import/scan", { url: "bakery.example.co.il", owner_confirmed: true }, expect.anything());
  expect(pressed()).toEqual([]); // type: nothing says it
  answer("bakery");
  answer("unsure"); // maps
  expect(question().dataset.question).toBe("website"); // how it reads on a phone is hers to say
  expect(pressed()).toEqual([]);
  answer("yes");
  answer("yes");
  answer("unknown"); // ai
  expect(pressed()).toEqual(["presence-answer-with_prices"]);
  expect(screen.getByTestId("presence-suggested")).toHaveTextContent("האתר");
  answer("no_prices"); // her own answer wins
  fireEvent.click(screen.getByTestId("presence-back"));
  expect(pressed()).toEqual(["presence-answer-no_prices"]);
  answer("with_prices");
  expect(pressed()).toEqual(["presence-answer-online"]);
});

it("a scan that fails marks nothing from the site and says so", async () => {
  api.post.mockRejectedValue(new Error("429"));
  renderHe(<PresenceCheck />);
  giveSite("bakery.example.co.il");
  fireEvent.click(screen.getByTestId("presence-owner"));
  start();
  expect(await screen.findByTestId("presence-scan-failed")).toBeInTheDocument();
  for (const id of ["bakery", "unsure", "yes", "yes", "unknown"]) answer(id);
  expect(screen.queryByTestId("presence-scan-failed")).toBeNull();
  expect(question().dataset.question).toBe("products");
  expect(pressed()).toEqual([]);
});

it("an Instagram link is never fetched and needs no tick", () => {
  renderHe(<PresenceCheck />);
  giveSite("instagram.com/some_bakery");
  expect(screen.queryByTestId("presence-owner")).toBeNull();
  start();
  expect(api.post).not.toHaveBeenCalled();
  for (const id of ["bakery", "unsure"]) answer(id);
  expect(question().dataset.question).toBe("website");
  expect(pressed()).toEqual(["presence-answer-social_only"]);
});

it("Back to the opening screen keeps the link, and starting again reads nothing new", async () => {
  api.post.mockResolvedValue({ data: SHOP });
  renderHe(<PresenceCheck />);
  giveSite("bakery.example.co.il");
  fireEvent.click(screen.getByTestId("presence-owner"));
  start();
  await screen.findByTestId("presence-question");
  fireEvent.click(screen.getByTestId("presence-back"));
  expect(screen.getByTestId("presence-url")).toHaveValue("bakery.example.co.il");
  start();
  await screen.findByTestId("presence-question");
  for (const id of ["bakery", "unsure", "yes", "yes", "unknown"]) answer(id);
  expect(pressed()).toEqual(["presence-answer-with_prices"]);
  expect(api.post).toHaveBeenCalledTimes(1);
});

it("a Wolt link is not read, and the mark says it comes from what she gave at the start", () => {
  renderHe(<PresenceCheck />);
  giveSite("https://wolt.com/he/isr/haifa/venue/x");
  start();
  expect(api.post).not.toHaveBeenCalled();
  for (const id of ["bakery", "unsure"]) answer(id);
  expect(question().dataset.question).toBe("website"); // a Wolt page is not her website: ask
  expect(pressed()).toEqual([]);
  for (const id of ["yes", "yes", "unknown", "with_prices"]) answer(id);
  expect(pressed()).toEqual(["presence-answer-online"]);
  expect(screen.getByTestId("presence-suggested")).toHaveTextContent("בהתחלה");
});

it("leaving the page while the site is read moves no step afterwards", async () => {
  let finish;
  api.post.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const view = renderHe(<PresenceCheck />);
  giveSite("bakery.example.co.il");
  fireEvent.click(screen.getByTestId("presence-owner"));
  start();
  const before = window.location.href;
  view.unmount();
  finish({ data: SHOP });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(window.location.href).toBe(before);
});

it("the link is asked only of a business that has a website", () => {
  renderHe(<PresenceCheck />);
  expect(screen.queryByTestId("presence-url")).toBeNull();
  place("social");
  expect(screen.queryByTestId("presence-url")).toBeNull();
  place("site");
  expect(screen.getByTestId("presence-url")).toBeInTheDocument();
});

it("Instagram and WhatsApp, not on Google: only what is still open is asked", () => {
  renderHe(<PresenceCheck />);
  place("social");
  place("whatsapp");
  start();
  answer("cooking");
  // Maps is open: customers may not come from there and she is still listed.
  expect(pressed()).toEqual([]);
  answer("no");
  const asked = [];
  /** @type {Record<string, unknown>} */
  const marked = {};
  while (screen.queryByTestId("presence-question")) {
    asked.push(question().dataset.question);
    marked[question().dataset.question] = pressed();
    answer(question().dataset.question === "reviews" ? "almost_none" : within(question()).getAllByRole("button").find((b) => b.dataset.testid?.startsWith("presence-answer-")).dataset.testid.slice("presence-answer-".length));
  }
  expect(asked).toEqual(["ai", "products", "ordering", "hours", "faq", "updates", "reviews", "mentions"]);
  expect(marked.ordering).toEqual(["presence-answer-whatsapp"]);
  expect(screen.getByTestId("presence-result")).toBeInTheDocument();
});

it("not online yet: five questions, maps marked, and a score at the end", () => {
  renderHe(<PresenceCheck />);
  place("none");
  start();
  expect(screen.getByTestId("presence-progress")).toHaveTextContent("מתוך 5");
  answer("cooking");
  expect(pressed()).toEqual(["presence-answer-no"]);
  fireEvent.click(screen.getByTestId("presence-next"));
  for (const id of ["phone", "no"]) answer(id);
  expect(question().dataset.question).toBe("mentions");
  answer("none");
  expect(screen.getByTestId("presence-result")).toBeInTheDocument();
});

it("counts the start and each question once, and never sends an answer", () => {
  trackEvent.mockClear();
  renderHe(<PresenceCheck />);
  place("none");
  start();
  answer("cooking");
  fireEvent.click(screen.getByTestId("presence-back"));
  answer("cooking");
  expect(trackEvent.mock.calls).toEqual([
    ["presence_check_started", { places: "none" }],
    ["presence_check_question", { question: "type" }],
    ["presence_check_question", { question: "maps" }],
  ]);
});

it("leaving during a read and coming back finds the opening screen usable", async () => {
  let finish;
  api.post.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const page = (mode) => <Activity mode={mode}><PresenceCheck /></Activity>;
  const view = renderHe(page("visible"));
  giveSite("bakery.example.co.il");
  fireEvent.click(screen.getByTestId("presence-owner"));
  start();
  view.rerender(page("hidden"));
  await act(async () => { finish({ data: SHOP }); });
  view.rerender(page("visible"));
  expect(screen.getByTestId("presence-start")).toBeEnabled();
  expect(screen.queryByTestId("presence-question")).toBeNull();
});

it("the Google Maps question opens a search for the name she typed, and sends nothing", () => {
  renderHe(<PresenceCheck />);
  start();
  answer("bakery");
  const link = () => new URL(screen.getByTestId("presence-maps-open").getAttribute("href"));
  expect(link().pathname).toBe("/maps");
  fireEvent.change(screen.getByTestId("presence-maps-name"), { target: { value: "מאפיית השכונה, חיפה" } });
  expect(link().searchParams.get("query")).toBe("מאפיית השכונה, חיפה");
  expect(api.post).not.toHaveBeenCalled();
});

it("the ChatGPT question opens there with her town in it, and sends us nothing", () => {
  renderHe(<PresenceCheck />);
  place("social");
  start();
  answer("bakery");
  answer("no");
  expect(question().dataset.question).toBe("ai");
  const link = () => new URL(screen.getByTestId("presence-ask-ai-open").getAttribute("href"));
  expect(link().origin).toBe("https://chatgpt.com");
  expect(link().searchParams.get("q")).toBe("איפה יש מאפייה טובה באזור שלי?");
  fireEvent.change(screen.getByTestId("presence-ask-ai-city"), { target: { value: " צפת " } });
  expect(link().searchParams.get("q")).toBe("איפה יש מאפייה טובה בצפת?");
  expect(api.post).not.toHaveBeenCalled();
});

it("a website that is hard to read on a phone: the result says that, not that there is no page", () => {
  renderHe(<PresenceCheck />);
  place("site");
  start();
  while (screen.queryByTestId("presence-question")) {
    const first = within(question()).getAllByRole("button").find((b) => b.dataset.testid?.startsWith("presence-answer-"));
    answer(question().dataset.question === "website" ? "yes_not_mobile" : first.dataset.testid.slice("presence-answer-".length));
  }
  expect(screen.getAllByTestId("presence-gap")).toHaveLength(1);
  expect(screen.getByTestId("presence-gap")).toHaveTextContent("האתר לא נוח לקריאה בטלפון");
  expect(screen.getByTestId("presence-gap")).not.toHaveTextContent("אין עמוד אחד");
});

it("the ChatGPT gap opens our Ora score, the mentions gap offers a post, and no other card has a second line", () => {
  renderHe(<PresenceCheck />);
  start();
  while (screen.queryByTestId("presence-question")) {
    const buttons = within(question()).getAllByRole("button").filter((b) => b.dataset.testid?.startsWith("presence-answer-"));
    answer(buttons.at(-1).dataset.testid.slice("presence-answer-".length));
  }
  fireEvent.click(screen.getByTestId("presence-gaps-more"));
  const ora = screen.getByTestId("presence-ora");
  expect(ora).toHaveAttribute("href", "https://ora.ai/score/mehamakor.co.il");
  expect(ora).toHaveTextContent("דירוג A");
  expect(ora.closest("[data-fill]").dataset.fill).toBe("ai");
  const post = screen.getByTestId("presence-shared-post");
  expect(post).toHaveTextContent("אם תסכימו");
  expect(post.closest("[data-fill]").dataset.fill).toBe("mentions");
});
