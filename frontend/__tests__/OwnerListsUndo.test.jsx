/**
 * Refs MEH-4467: a deleted recipe, event or workshop can be brought back
 * (lib/use-undo-rows.js). The row goes with no question, the DELETE leaves
 * when the toast closes, «ביטול המחיקה» sends nothing. An event people signed
 * up for still asks, because deleting it mails them.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { press } from "./helpers/press-by-name";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import Toaster from "@/components/Toaster";
import { UNDO_MS } from "@/lib/use-undo-delete";
import { SWRConfig } from "swr";

const auth = vi.hoisted(() => ({ user: { id: "u1", role: "producer", email_verified: true, producer_status: "approved" }, loading: false }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth, useOptionalAuth: () => auth }));
const router = vi.hoisted(() => ({ push: () => {} }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("./helpers/plain-link")).PlainLink, useRouter: () => router }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: api }));

const OWNER = he.dashboard.producer;
const base = { event_time: "18:00:00", city: "חיפה", status: "approved", is_active: true, created_at: "2026-12-01T10:00:00Z" };
const three = (over = {}) => ["ראשון", "שני", "שלישי"].map((title, i) => ({ ...base, id: `r${i + 1}`, title, event_date: `2099-01-0${i + 1}`, ...over }));

const SCREENS = {
  recipes: { page: () => import("@/app/[locale]/producer/dashboard/recipes/page"), read: "/producers/me/recipes", url: "/producers/me/recipes/r2", toast: he.recipes.dashboard.toast_deleted, failed: he.recipes.dashboard.toast_delete_error },
  events: { page: () => import("@/app/[locale]/producer/dashboard/events/page"), read: "/events/mine", url: "/events/r2", toast: OWNER.manage_events.toast_deleted, failed: he.producer.posts.delete_error },
  experiences: { page: () => import("@/app/[locale]/producer/dashboard/experiences/page"), read: "/experiences/mine", url: "/experiences/r2", toast: OWNER.manage_experiences.toast_deleted, failed: he.producer.posts.delete_error },
};

const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const shown = () => ["ראשון", "שני", "שלישי"].filter((title) => screen.queryByRole("heading", { name: title }));

let rows; // what the server holds
let view;
let cache; // one per test, kept when a screen closes and opens again, as in the app
const Swr = ({ children }) => <SWRConfig value={{ provider: () => cache }}>{children}</SWRConfig>;
async function open(name) {
  const { default: Page } = await SCREENS[name].page();
  view = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}><main><Page /></main><Toaster /></NextIntlClientProvider>,
    { wrapper: Swr },
  );
  await tick(50);
}
function remove() {
  press(screen.getByRole("button", { name: `אפשרויות עבור: שני` }));
  fireEvent.click(screen.getByRole("menuitem", { name: OWNER.manage_experiences.action_delete }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00Z") });
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  rows = three();
  cache = new Map();
  api.get.mockImplementation(async (url) => ({ data: url.endsWith("/mine") || url.endsWith("/recipes") ? rows : [] }));
  api.delete.mockImplementation(async (url) => { rows = rows.filter((item) => !url.endsWith(item.id)); return { status: 204 }; });
});
afterEach(async () => {
  view.unmount();
  await tick(20_000);
  vi.useRealTimers();
});

describe.each(Object.keys(SCREENS))("undo a delete: %s", (name) => {
  const { url, toast, failed } = SCREENS[name];

  it("a screen reader hears which item «עריכה» opens: no two rows sound the same", async () => {
    await open(name);
    const names = screen.getAllByRole("link", { name: /^עריכה/ }).map((link) => link.getAttribute("aria-label"));
    expect(names).toEqual(["עריכה: ראשון", "עריכה: שני", "עריכה: שלישי"]);
  });

  it("the row goes with no question, and «ביטול המחיקה» brings it back with nothing sent", async () => {
    await open(name);
    expect(shown()).toEqual(["ראשון", "שני", "שלישי"]);
    remove();
    await tick();
    expect(screen.queryByTestId("ask-first")).toBeNull();
    expect(shown()).toEqual(["ראשון", "שלישי"]);
    expect(screen.getByText(toast)).toBeTruthy();
    fireEvent.click(screen.getByTestId("toast-action"));
    await tick();
    expect(shown()).toEqual(["ראשון", "שני", "שלישי"]);
    expect(screen.getAllByText((_, el) => el?.dataset.ownerRow === "r2")[0]).toHaveFocus();
    await tick(UNDO_MS * 2);
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("without «ביטול המחיקה» the DELETE leaves once, when the toast closes", async () => {
    await open(name);
    remove();
    await tick(UNDO_MS - 1);
    expect(api.delete).not.toHaveBeenCalled();
    await tick(1);
    expect(api.delete.mock.calls).toEqual([[url, { keepalive: true }]]);
    await tick(50);
    expect(shown()).toEqual(["ראשון", "שלישי"]);
  });

  it("a refused delete puts the row back and gives the server's reason", async () => {
    api.delete.mockRejectedValue({ response: { status: 409, data: { detail: "יש כאן סיבה" } } });
    await open(name);
    remove();
    await tick(UNDO_MS);
    expect(shown()).toEqual(["ראשון", "שני", "שלישי"]);
    expect(screen.getByText("יש כאן סיבה")).toBeTruthy();
  });

  it("no answer from the server: the row is back with the screen's own words", async () => {
    api.delete.mockRejectedValue(new Error("Network Error"));
    await open(name);
    remove();
    await tick(UNDO_MS);
    expect(shown()).toEqual(["ראשון", "שני", "שלישי"]);
    expect(screen.getByText(failed)).toBeTruthy();
  });

  it("deleting the same row again closes its «not deleted»", async () => {
    api.delete.mockRejectedValue(new Error("Network Error"));
    await open(name);
    remove();
    await tick(UNDO_MS);
    expect(screen.getByText(failed)).toBeTruthy();
    remove();
    await tick();
    expect(screen.queryByText(failed)).toBeNull();
    expect(screen.getByText(toast)).toBeTruthy();
  });

  it("already deleted elsewhere (404) is done, not an error", async () => {
    api.delete.mockImplementation(async () => { rows = rows.filter((item) => item.id !== "r2"); throw Object.assign(new Error(), { response: { status: 404 } }); });
    await open(name);
    remove();
    await tick(UNDO_MS + 50);
    expect(shown()).toEqual(["ראשון", "שלישי"]);
    expect(screen.queryByText(failed)).toBeNull();
  });

  it("leaving the screen sends the delete, and once it is answered the list opened next has no such row", async () => {
    let answer;
    api.delete.mockImplementation(() => new Promise((res) => { answer = () => { rows = rows.filter((item) => item.id !== "r2"); res({ status: 204 }); }; }));
    await open(name);
    remove();
    view.unmount();
    expect(api.delete).toHaveBeenCalledTimes(1);
    await open(name);
    answer();
    await tick(50);
    expect(shown()).toEqual(["ראשון", "שלישי"]);
  });
});

it("a new recipe waits for the deleted one to leave, so the cap of 50 does not count it", async () => {
  let answer;
  api.delete.mockImplementation(() => new Promise((res) => { answer = () => res({ status: 204 }); }));
  api.post.mockResolvedValue({ data: {} });
  await open("recipes");
  fireEvent.click(screen.getByRole("button", { name: he.recipes.dashboard.btn_open_form }));
  const field = (name) => screen.getByRole("textbox", { name: (label) => label.startsWith(name) });
  fireEvent.change(field(he.recipes.form.title_label), { target: { value: "מרק עדשים" } });
  fireEvent.change(field(he.recipes.form.ingredients_label), { target: { value: "עדשים" } });
  fireEvent.change(field(he.recipes.form.instructions_label), { target: { value: "מבשלים שעה" } });
  remove();
  fireEvent.click(screen.getByRole("button", { name: he.recipes.form.submit }));
  await tick();
  expect(api.delete).toHaveBeenCalledTimes(1);
  expect(api.post).not.toHaveBeenCalled();
  answer();
  await tick(50);
  expect(api.post).toHaveBeenCalledWith("/producers/me/recipes", expect.objectContaining({ title: "מרק עדשים" }));
});

describe.each(["events", "experiences"])("people signed up: %s", (name) => {
  it.each([
    ["with sign-ups", { registered_count: 2 }],
    // The count leaves out the waiting list and whoever signed up a minute ago.
    ["that takes sign-ups on the site, count 0", { registration_method: "site_form", registered_count: 0 }],
  ])("a coming one %s asks first, and cancelling the question keeps it", async (_, over) => {
    rows = three(over);
    await open(name);
    remove();
    expect(screen.getByTestId("ask-first")).toHaveTextContent("שני");
    expect(shown()).toEqual(["ראשון", "שני", "שלישי"]);
    fireEvent.click(screen.getByTestId("ask-first-cancel"));
    expect(screen.queryByTestId("ask-first")).toBeNull();
    await tick(UNDO_MS * 2);
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("one that is over mails nobody, so it does not ask", async () => {
    rows = three({ registered_count: 2, event_date: "2026-01-01" });
    await open(name);
    remove();
    expect(screen.queryByTestId("ask-first")).toBeNull();
    expect(screen.getByText(SCREENS[name].toast)).toBeTruthy();
  });
});
