/**
 * MEH-4569 — «עדכונים» on the «עדכונים והטבות» page: the owner writes a short
 * update, it lists with its end date, and she can delete it. Real he.json copy.
 *
 * Cells: 0 live (empty line) · 1 live (listed) · 10 live (form gives way to the
 * cap note) · publish (sends body, image, days; clears the form) · delete
 * (asks once, then removes) · too long (publish disabled) · pending business
 * (a line says it shows after approval) · failed load (retry).
 * MEH-4467: who the alert reaches (approved · not yet) · what an update's
 * alert did (nothing known · alerted only · alerted and ordered). The WhatsApp
 * message: (0 · 1 · many live) × (just published · not), the tenth update, a
 * business customers can't open, ordering on and off.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

const useApi = vi.hoisted(() => ({ useUserApi: vi.fn(), invalidateApi: vi.fn() }));
vi.mock("@/lib/use-api", () => useApi);
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => ({ user: { id: "u1" } }) }));

import { PostsCard } from "@/app/[locale]/producer/dashboard/offer/PostsCard";

const T = he.producer.posts;
const post = (id, body = `עדכון ${id}`) => ({
  id: String(id),
  body,
  image_url: null,
  created_at: "2026-12-11T10:00:00",
  expires_at: "2027-01-10T10:00:00",
});
const renderCard = (props = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <PostsCard approved reportDirty={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.delete.mockReset();
  useApi.invalidateApi.mockReset();
  useApi.useUserApi.mockReturnValue({ data: { new_product: 0, new_post: 3, new_post_now: 3 } });
});

describe("PostsCard (MEH-4569)", () => {
  it("no live updates: the form and the empty line", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    expect(await screen.findByTestId("posts-empty")).toBeTruthy();
    expect(screen.getByTestId("posts-body")).toBeTruthy();
    expect(screen.queryByTestId("posts-not-approved")).toBeNull();
  });

  it("one live update is listed with its end date", async () => {
    api.get.mockResolvedValue({ data: [post(1, "יצאה גבינה חדשה")] });
    renderCard();
    const items = await screen.findAllByTestId("posts-item");
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain("יצאה גבינה חדשה");
    expect(items[0].textContent).toContain("מוצג עד");
  });

  it("ten live updates: the form gives way to the cap note", async () => {
    api.get.mockResolvedValue({ data: Array.from({ length: 10 }, (_, i) => post(i)) });
    renderCard();
    expect(await screen.findByTestId("posts-full")).toBeTruthy();
    expect(screen.queryByTestId("posts-body")).toBeNull();
    expect(screen.getByTestId("posts-full").textContent).toContain("10");
  });

  it("publishing sends the text and the length, then clears the form", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: post(9, "פתחנו דוכן בשוק") });
    const reportDirty = vi.fn();
    renderCard({ reportDirty });
    const box = await screen.findByTestId("posts-body");
    fireEvent.change(box, { target: { value: "  פתחנו דוכן בשוק " } });
    expect(reportDirty).toHaveBeenLastCalledWith("posts", true);
    fireEvent.click(screen.getByRole("radio", { name: T.days_7 }));
    fireEvent.click(screen.getByTestId("posts-publish"));
    await screen.findByTestId("posts-published");
    expect(api.post).toHaveBeenCalledWith("/producers/me/posts", { body: "פתחנו דוכן בשוק", image_url: null, days: 7 });
    expect(screen.getByTestId("posts-body").value).toBe("");
    expect(screen.getAllByTestId("posts-item")).toHaveLength(1);
    // The clean report comes from a passive effect, which React runs in its
    // own scheduler task after the commit that showed «posts-published». The
    // findBy above returns once that DOM is there, with only a setTimeout(0)
    // in between, so a loaded runner can read reportDirty before the effect
    // (PR 6456, vitest 3/3, 13/12: last call was still ("posts", true)).
    // Reproduced here by delaying React's scheduler 30 ms: red before, green now.
    await waitFor(() => expect(reportDirty).toHaveBeenLastCalledWith("posts", false));
  });

  it("over 300 characters: publish is disabled", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard();
    fireEvent.change(await screen.findByTestId("posts-body"), { target: { value: "א".repeat(301) } });
    expect(screen.getByTestId("posts-publish").disabled).toBe(true);
  });

  it("delete asks once, then removes the update", async () => {
    api.get.mockResolvedValue({ data: [post(1), post(2)] });
    api.delete.mockResolvedValue({ data: null });
    renderCard();
    const first = (await screen.findAllByTestId("posts-delete"))[0];
    fireEvent.click(first);
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("posts-delete-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("posts-item")).toHaveLength(1));
    expect(api.delete).toHaveBeenCalledWith("/producers/me/posts/1");
  });

  it("deleting an update whose alert waits reads the list and the number again", async () => {
    const at = "2027-01-03T06:00:00Z";
    api.get.mockResolvedValueOnce({ data: [post(2), { ...post(1), alert_at: at }] });
    api.get.mockResolvedValue({ data: [{ ...post(2), alert_at: at }] });
    api.delete.mockResolvedValue({ data: null });
    renderCard();
    fireEvent.click((await screen.findAllByTestId("posts-delete"))[1]);
    fireEvent.click(screen.getByTestId("posts-delete-confirm"));
    expect(await screen.findByTestId("posts-item-alert-at")).toBeTruthy();
    expect(screen.getAllByTestId("posts-item")).toHaveLength(1);
    expect(useApi.invalidateApi).toHaveBeenCalledWith("/producers/me/alert-reach");
  });

  it("a business not approved yet sees that updates show after approval", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard({ approved: false });
    expect((await screen.findByTestId("posts-not-approved")).textContent).toBe(T.not_approved_note);
    // The vacation switch is not on the dashboard yet, so no hint links to it.
    expect(screen.queryByTestId("posts-closed-hint")).toBeNull();
  });

  it("a failed load offers a retry that loads the list", async () => {
    api.get.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: [post(3)] });
    renderCard();
    const box = await screen.findByTestId("posts-load-error");
    fireEvent.click(box.querySelector("button"));
    expect(await screen.findAllByTestId("posts-item")).toHaveLength(1);
  });

  it("an approved business sees who the alert reaches; one not approved does not", async () => {
    api.get.mockResolvedValue({ data: [] });
    const { unmount } = renderCard();
    expect((await screen.findByTestId("alert-reach-line")).textContent).toContain("3 לקוחות");
    unmount();
    renderCard({ approved: false });
    await screen.findByTestId("posts-empty");
    expect(screen.queryByTestId("alert-reach-line")).toBeNull();
  });

  it("after publishing, the count from before it leaves, and is read again for the next update", async () => {
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: post(9) });
    renderCard();
    fireEvent.change(await screen.findByTestId("posts-body"), { target: { value: "לחם חדש" } });
    expect(useApi.invalidateApi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("posts-publish"));
    await screen.findByTestId("posts-published");
    expect(useApi.invalidateApi).toHaveBeenCalledWith("/producers/me/alert-reach");
    expect(screen.queryByTestId("alert-reach-line")).toBeNull();
    fireEvent.change(screen.getByTestId("posts-body"), { target: { value: "עוד לחם" } });
    expect(screen.getByTestId("alert-reach-line")).toBeTruthy();
  });

  it("an update whose alert waits for the morning says when", async () => {
    api.get.mockResolvedValue({ data: [{ ...post(1), alert_at: "2027-01-03T06:00:00Z" }] });
    renderCard();
    expect((await screen.findByTestId("posts-item-alert-at")).textContent).toBe("ההתראה תישלח ביום ראשון ב-08:00.");
  });

  it.each([
    ["nothing known", { alerted: null, ordered_after: null }, null],
    ["handled, and nobody got it", { alerted: 0, ordered_after: null }, "פורסם בלי התראה."],
    ["one person", { alerted: 1, ordered_after: null }, "נשלחה התראה ללקוח אחד."],
    ["many, under five ordered", { alerted: 8, ordered_after: null }, "נשלחה התראה ל-8 לקוחות."],
    ["many, five ordered", { alerted: 8, ordered_after: 5 }, "נשלחה התראה ל-8 לקוחות. 5 מהם הזמינו מכם בשבוע שאחריה."],
  ])("what the alert did: %s", async (_name, results, said) => {
    api.get.mockResolvedValue({ data: [{ ...post(1), ...results }] });
    renderCard();
    await screen.findByTestId("posts-item");
    expect(screen.queryByTestId("posts-item-alerted")?.textContent ?? null).toBe(said);
  });
});

describe("an update sent to the owner's group (MEH-4467)", () => {
  const PAGE = { url: "https://mehamakor.co.il/golan?src=wa" };
  const open = vi.fn();
  const sent = () => new URL(open.mock.calls.at(-1)[0]);
  const publish = async (text) => {
    fireEvent.change(screen.getByTestId("posts-body"), { target: { value: text } });
    fireEvent.click(screen.getByTestId("posts-publish"));
    await screen.findByTestId("posts-published");
  };
  beforeEach(() => {
    open.mockReset();
    vi.stubGlobal("open", open);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("no live updates: nothing to send", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderCard({ sharePage: PAGE });
    await screen.findByTestId("posts-empty");
    expect(screen.queryByTestId("posts-item-share")).toBeNull();
    expect(screen.queryByTestId("posts-share")).toBeNull();
  });

  it.each([
    ["ordering on", true, "להזמנה"],
    ["ordering off", false, "לכל הפרטים"],
  ])("%s: the link opens WhatsApp with the update and the page, no number", async (_, takesOrders, word) => {
    api.get.mockResolvedValue({ data: [post(1, "חלות טריות\nעד מחר ב-12:00")] });
    renderCard({ sharePage: PAGE, takesOrders });
    fireEvent.click(await screen.findByTestId("posts-item-share"));
    expect(sent().origin + sent().pathname).toBe("https://wa.me/");
    expect(sent().searchParams.get("text")).toBe(`חלות טריות\nעד מחר ב-12:00\n\n${word}: ${PAGE.url}`);
  });

  it("many live: a link on each, named by its own text", async () => {
    api.get.mockResolvedValue({ data: [post(1), post(2), post(3)] });
    renderCard({ sharePage: PAGE });
    const links = await screen.findAllByTestId("posts-item-share");
    expect(links).toHaveLength(3);
    expect(links[1]).toHaveAccessibleDescription("עדכון 2");
    fireEvent.click(links[1]);
    expect(sent().searchParams.get("text")).toContain("עדכון 2");
  });

  it.each([[0], [1], [2]])("just published over %i live: one button for the new one, links on the rest, until typing again", async (n) => {
    api.get.mockResolvedValue({ data: Array.from({ length: n }, (_, i) => post(i)) });
    api.post.mockResolvedValue({ data: post(99, "הבאצ׳ החדש") });
    renderCard({ sharePage: PAGE, takesOrders: true });
    await waitFor(() => expect(screen.queryAllByTestId("posts-item")).toHaveLength(n));
    await publish("הבאצ׳ החדש");
    expect(screen.getByTestId("posts-share").textContent).toContain(T.share_line);
    expect(screen.queryAllByTestId("posts-item-share")).toHaveLength(n);
    fireEvent.click(screen.getByTestId("posts-share-send"));
    expect(sent().searchParams.get("text")).toBe(`הבאצ׳ החדש\n\nלהזמנה: ${PAGE.url}`);
    fireEvent.change(screen.getByTestId("posts-body"), { target: { value: "עוד" } });
    expect(screen.queryByTestId("posts-share")).toBeNull();
    expect(screen.getAllByTestId("posts-item-share")).toHaveLength(n + 1);
  });

  it("a list asked for before publishing and answered after it: the button still sends the new update", async () => {
    let answer = () => {};
    api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    api.get.mockResolvedValue({ data: [post(99, "הבאצ׳ החדש"), post(1), post(2)] });
    api.post.mockResolvedValue({ data: post(99, "הבאצ׳ החדש") });
    renderCard({ sharePage: PAGE, takesOrders: true });
    await publish("הבאצ׳ החדש");
    answer({ data: [post(1), post(2)] });
    await waitFor(() => expect(screen.getAllByTestId("posts-item")).toHaveLength(3));
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.getAllByTestId("posts-item-share")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("posts-share-send"));
    expect(sent().searchParams.get("text")).toContain("הבאצ׳ החדש");
  });

  it("the first list already has the new update when the answer comes: listed once", async () => {
    let answer = () => {};
    api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    let sentBack = () => {};
    api.post.mockReturnValue(new Promise((resolve) => (sentBack = resolve)));
    renderCard({ sharePage: PAGE });
    fireEvent.change(screen.getByTestId("posts-body"), { target: { value: "חדש" } });
    fireEvent.click(screen.getByTestId("posts-publish"));
    answer({ data: [post(99, "חדש"), post(1)] });
    await waitFor(() => expect(screen.getAllByTestId("posts-item")).toHaveLength(2));
    sentBack({ data: post(99, "חדש") });
    await screen.findByTestId("posts-share-send");
    expect(screen.getAllByTestId("posts-item")).toHaveLength(2);
  });

  it("the update is gone from the list read again after publishing: no confirmation and no button", async () => {
    let answer = () => {};
    api.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    api.get.mockResolvedValue({ data: [post(1)] });
    api.post.mockResolvedValue({ data: post(99) });
    renderCard({ sharePage: PAGE });
    await publish("חדש");
    answer({ data: [post(1)] });
    await waitFor(() => expect(screen.queryByTestId("posts-published")).toBeNull());
    expect(screen.queryByTestId("posts-share")).toBeNull();
  });

  it("the tenth update: the form is gone, the button is there", async () => {
    api.get.mockResolvedValue({ data: Array.from({ length: 9 }, (_, i) => post(i)) });
    api.post.mockResolvedValue({ data: post(99) });
    renderCard({ sharePage: PAGE });
    await screen.findAllByTestId("posts-item");
    await publish("עשירי");
    expect(screen.getByTestId("posts-full")).toBeTruthy();
    expect(screen.getByTestId("posts-share-send")).toBeTruthy();
  });

  it("a page customers can't open yet: no button and no links", async () => {
    api.get.mockResolvedValue({ data: [post(1)] });
    api.post.mockResolvedValue({ data: post(99) });
    renderCard({ approved: false, sharePage: null });
    await screen.findAllByTestId("posts-item");
    await publish("חדש");
    expect(screen.queryByTestId("posts-share")).toBeNull();
    expect(screen.queryByTestId("posts-item-share")).toBeNull();
  });
});
