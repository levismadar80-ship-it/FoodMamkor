/**
 * MEH-4799 — «נרשמו מחוץ לאתר» on a workshop with dates: a number per date,
 * never the workshop-wide one, which took no place on any date.
 * Cells: 0 dates · 1 · up to 4 · many closed / open · old number left over ·
 * two quick saves · a failed save · sign-up off the site.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
const router = vi.hoisted(() => ({ push: () => {}, replace: () => {} }));
vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => router,
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("@/lib/auth-context", () => {
  // One object, as in the app: a new user on every render reloads the list.
  const auth = { user: { id: "u1", role: "producer" }, loading: false };
  const useAuth = () => auth;
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() }, dismissToast: vi.fn() }));

import { dismissToast } from "@/lib/toast";
import ManageExperiencesPage from "@/app/[locale]/producer/dashboard/experiences/page";

const M = he.dashboard.producer.manage_experiences;
const day = (n, count = 0, left = 8 - count) => ({
  date: `2099-11-${String(n).padStart(2, "0")}`, time: "10:00", participants_count: count, spots_left: left,
});
const BASE = {
  id: "x-1", title: "סדנת מחמצת", description: "סדנה של בוקר שלם", event_date: null, is_recurring: true,
  city: "חיפה", location_type: "public", status: "approved", is_active: true, max_participants: 8,
  participants_count: 0, registration_method: "site_form",
};
async function dash(row) {
  api.get.mockResolvedValue({ data: [{ ...BASE, ...row }] });
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><ManageExperiencesPage /></NextIntlClientProvider>,
  );
  expect(await screen.findByText(BASE.title)).toBeInTheDocument();
}
const group = () => screen.getByRole("group", { name: he.registration.list.offline_label });
const fields = () => within(group()).getAllByRole("spinbutton");
const type = (field, n) => {
  fireEvent.change(field, { target: { value: String(n) } });
  fireEvent.blur(field);
};
const counts = (call) => call[1].sessions.map((s) => s.participants_count);

beforeEach(() => vi.resetAllMocks());

describe("a number per date", () => {
  it("no dates → the one workshop-wide field", async () => {
    await dash({ sessions: [] });
    expect(screen.getByTestId("experience-signup-count")).toBeInTheDocument();
    expect(screen.queryByTestId("experience-date-counts")).toBeNull();
  });

  it("one date → its own field, named by day and hour, and no workshop-wide one", async () => {
    await dash({ sessions: [day(5, 2)] });
    expect(fields()).toHaveLength(1);
    expect(fields()[0]).toHaveAccessibleName(/5\sבנובמבר, 10:00/);
    expect(fields()[0]).toHaveValue(2);
    expect(screen.queryByTestId("experience-signup-count")).toBeNull();
    expect(screen.queryByText(M.signed_up_hint)).toBeNull();
  });

  it("four dates show in full; a longer list opens from three", async () => {
    await dash({ sessions: [1, 2, 3, 4].map((n) => day(n)) });
    expect(fields()).toHaveLength(4);
    expect(screen.queryByTestId("experience-date-counts-more")).toBeNull();
  });

  it("many dates: three closed, all of them after a tap", async () => {
    await dash({ sessions: [1, 2, 3, 4, 5, 6].map((n) => day(n)) });
    expect(fields()).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "הצגת עוד 3 מועדים" }));
    expect(fields()).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "הצגת פחות מועדים" }));
    expect(fields()).toHaveLength(3);
  });

  it("a date filled from both sides says how many came through the site", async () => {
    await dash({ sessions: [day(1, 5, 0), day(2, 5)] });
    expect(fields()[0]).toHaveAccessibleName(/10:00 · 3 באתר$/);
    expect(within(group()).getAllByText(M.count_full)).toHaveLength(1);
    expect(fields()[1]).toHaveAccessibleName(/10:00$/);
  });

  it("says when a date is full, and that a save went through", async () => {
    await dash({ sessions: [day(1, 8), day(2)] });
    expect(within(group()).getByText(M.count_autosaves)).toBeInTheDocument();
    expect(within(group()).getAllByText(M.count_full)).toHaveLength(1);
    api.put.mockResolvedValue({ data: { ...BASE, sessions: [day(1, 8), day(2, 2)] } });
    type(fields()[1], 2);
    expect(await within(group()).findByText("נשמר")).toBeVisible();
  });

  it("dates with sign-up on WhatsApp → no number field at all", async () => {
    await dash({ sessions: [day(1)], registration_method: "whatsapp" });
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });

  it("saves the whole list with one number changed, held to the places left", async () => {
    // 8 places, 1 here off the site and 3 on it: 4 left, so 5 is the most.
    const stored = [day(1, 1, 4), day(2, 2)];
    await dash({ sessions: stored });
    api.put.mockResolvedValue({ data: { ...BASE, sessions: [day(1, 5, 0), day(2, 2)] } });
    type(fields()[0], 9);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [url, body] = api.put.mock.calls[0];
    expect(url).toBe("/experiences/x-1");
    expect(body.sessions).toEqual([
      { date: "2099-11-01", time: "10:00", participants_count: 5 },
      { date: "2099-11-02", time: "10:00", participants_count: 2 },
    ]);
    expect(body.seen.sessions).toEqual(stored);
    await waitFor(() => expect(fields()[0]).toHaveValue(5));
  });

  it("two quick edits: the second is built on what the first stored", async () => {
    await dash({ sessions: [day(1), day(2)] });
    let answerFirst;
    api.put
      .mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }))
      .mockResolvedValueOnce({ data: { ...BASE, sessions: [day(1, 3), day(2, 4)] } });
    type(fields()[0], 3);
    type(fields()[1], 4);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    answerFirst({ data: { ...BASE, sessions: [day(1, 3), day(2)] } });
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(counts(api.put.mock.calls[1])).toEqual([3, 4]);
    expect(api.put.mock.calls[1][1].seen.sessions[0].participants_count).toBe(3);
  });

  it("a failed save puts the number back, says why, and lets the next one through", async () => {
    await dash({ sessions: [day(1, 1), day(2)] });
    api.put
      .mockRejectedValueOnce({ response: { data: { detail: "המועד הזה כבר עבר" } } })
      .mockResolvedValueOnce({ data: { ...BASE, sessions: [day(1, 1), day(2, 2)] } });
    type(fields()[0], 4);
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith("המועד הזה כבר עבר"));
    expect(fields()[0]).toHaveValue(1);
    type(fields()[1], 2);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(counts(api.put.mock.calls[1])).toEqual([1, 2]);
  });
});

describe("a date or a number that changed meanwhile", () => {
  it("a waiting save for a date that is gone sends nothing and says so", async () => {
    await dash({ sessions: [day(1), day(2), day(3, 6)] });
    let answerFirst;
    api.put.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }));
    type(fields()[0], 3);
    type(fields()[1], 4);
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    answerFirst({ data: { ...BASE, sessions: [day(1, 3), day(3, 6)] } });
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(M.date_gone));
    expect(api.put).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fields().map((f) => f.value)).toEqual(["3", "6"]));
  });

  it("a save whose answer no longer has the date is not called saved", async () => {
    await dash({ sessions: [day(1), day(2)] });
    api.put.mockResolvedValueOnce({ data: { ...BASE, sessions: [day(2)] } });
    type(fields()[0], 3);
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith(M.date_gone));
    expect(fields()).toHaveLength(1);
  });

  it("an untouched field follows the stored number, and leaving it sends nothing", async () => {
    await dash({ sessions: [day(1, 1), day(2, 2)] });
    api.put.mockResolvedValueOnce({ data: { ...BASE, sessions: [day(1, 3), day(2, 6)] } });
    type(fields()[0], 3);
    await waitFor(() => expect(fields()[1]).toHaveValue(6));
    fireEvent.focus(fields()[1]);
    fireEvent.blur(fields()[1]);
    expect(api.put).toHaveBeenCalledTimes(1);
  });
});

describe("a number kept from before the dates", () => {
  it("is named, and one tap removes it when the undo toast is gone", async () => {
    await dash({ sessions: [day(1)], participants_count: 5 });
    expect(screen.getByTestId("experience-old-count")).toHaveTextContent("5 משתתפים בלי תאריך");
    api.put.mockResolvedValue({ data: { ...BASE, participants_count: 0, sessions: [day(1)] } });
    fireEvent.click(screen.getByRole("button", { name: M.old_count_remove }));
    expect(screen.queryByTestId("experience-old-count")).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("pagehide")); // sends what is waiting, as the toast's end does
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith("/experiences/x-1", { participants_count: 0, seen: { participants_count: 5 } });
    expect(screen.queryByTestId("experience-old-count")).toBeNull();
  });

  it("a refused removal puts it back and says why; the message leaves when she removes it again (MEH-4467)", async () => {
    await dash({ sessions: [day(1)], participants_count: 5 });
    api.put.mockRejectedValue({ response: { status: 500, data: {} } });
    fireEvent.click(screen.getByRole("button", { name: M.old_count_remove }));
    window.dispatchEvent(new Event("pagehide"));
    expect(await screen.findByTestId("experience-old-count")).toBeInTheDocument();
    expect(showToast.error).toHaveBeenCalledTimes(1);
    const [why, { id }] = showToast.error.mock.calls[0];
    expect(why).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: M.old_count_remove }));
    expect(dismissToast).toHaveBeenCalledWith(id);
  });

  it("«ביטול» keeps it and sends nothing", async () => {
    await dash({ sessions: [day(1)], participants_count: 5 });
    fireEvent.click(screen.getByRole("button", { name: M.old_count_remove }));
    const [, toast] = showToast.success.mock.calls[0];
    expect(toast.action.label).toBe("ביטול");
    act(() => toast.action.onClick());
    expect(screen.getByTestId("experience-old-count")).toBeInTheDocument();
    window.dispatchEvent(new Event("pagehide"));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("stays until she removes it: one filled date may not be all of them", async () => {
    await dash({ sessions: [day(1, 2)], participants_count: 5 });
    expect(screen.getByTestId("experience-old-count")).toBeInTheDocument();
  });

  it("no old number → no line", async () => {
    await dash({ sessions: [day(1, 2)] });
    expect(screen.queryByTestId("experience-old-count")).toBeNull();
  });
});

describe("a minimum and no limit (MEH-4467)", () => {
  const open = { max_participants: null, min_participants: 4 };

  it("the workshop-wide number can be typed, with no «of N» and no line about places", async () => {
    await dash({ ...open, is_recurring: false, event_date: "2099-11-05" });
    const field = screen.getByRole("spinbutton");
    api.put.mockResolvedValue({ data: { ...BASE, ...open, is_recurring: false, event_date: "2099-11-05", participants_count: 5 } });
    type(field, 5);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/experiences/x-1", { participants_count: 5 }));
    expect(screen.queryByText(M.signed_up_hint)).toBeNull();
  });

  it("each date has its own number", async () => {
    await dash({ ...open, sessions: [day(5, 2, null), day(12, 0, null)] });
    expect(fields()).toHaveLength(2);
    api.put.mockResolvedValue({ data: { ...BASE, ...open, sessions: [day(5, 2, null), day(12, 6, null)] } });
    type(fields()[1], 6);
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(counts(api.put.mock.calls[0])).toEqual([2, 6]);
  });

  it.each([null, 1])("minimum %s and no limit → nothing reads a number, no field", async (min) => {
    await dash({ max_participants: null, min_participants: min, sessions: [day(5, 0, null)] });
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });
});

describe("calling off while an edit is in review (MEH-4467)", () => {
  it.each([
    ["pending", 2, true],
    ["changes_requested", 1, true],
    ["pending", 0, false],
    ["rejected", 2, false],
  ])("%s with %i sign-ups → «ביטול» offered: %s", async (status, registered_count, offered) => {
    await dash({ status, registered_count, sessions: [] });
    fireEvent.click(screen.getByRole("button", { name: /אפשרויות עבור/ }));
    expect(await screen.findByRole("menuitem", { name: M.action_delete })).toBeInTheDocument();
    expect(Boolean(screen.queryByRole("menuitem", { name: M.action_cancel }))).toBe(offered);
  });

  it("one that was called off can be switched back on", async () => {
    await dash({ status: "pending", is_active: false, registered_count: 0, sessions: [] });
    fireEvent.click(screen.getByRole("button", { name: /אפשרויות עבור/ }));
    expect(await screen.findByRole("menuitem", { name: M.action_activate })).toBeInTheDocument();
  });
});
