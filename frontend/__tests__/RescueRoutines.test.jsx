/**
 * MEH-4480 — the weekly surprise-bag schedule of a business with several
 * pickup points: one card per schedule, one form for the points picked.
 *
 * Copy is read from the real messages/he.json. Dates come from a fixed
 * Thursday passed as `today`, so nothing reads the runner's clock.
 *
 * Cells (5-state rule): schedules 0 / 1 / many × form closed / open; points
 * ticked 0 / 1 / many; a save that all, some or none of the points took;
 * skipped days 0 / 1 / many; pause and remove, closed and asked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";

const get = vi.fn();
const put = vi.fn();
/** «שמירת הלוח» stays pressable: it sends nothing and says why. */
const refuses = () => {
  put.mockClear();
  fireEvent.click(screen.getByTestId("rescue-schedule-save"));
  expect(put).not.toHaveBeenCalled();
  expect(screen.getByTestId("rescue-schedule-problem").textContent).not.toBe("");
};
const del = vi.fn();
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), put: (...a) => put(...a), post: vi.fn(), delete: (...a) => del(...a) },
}));

const { default: Form } = await import("@/components/dashboard/RescueScheduleForm");

const THU = "2026-12-10";
const s = he.rescue.schedule;
const SUN_TUE = 1 | 4;
const FRIDAY = 32;
const id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const url = (n) => `/producers/me/rescue/locations/${id(n)}/schedule`;
const sched = (over = {}) => ({
  weekdays: SUN_TUE, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 60, qty: 4,
  price_agorot: 1500, value_min_agorot: null, value_max_agorot: null, paused: false, skip_dates: [], day_hours: [], ...over,
});
const point = (n, label, schedule, over = {}) => ({
  producer_location_id: id(n), label, address: "הנשיא 1", city: "חיפה",
  exact: true, publishing: true, closed_days: [], schedule, ...over,
});

/** Four points: two share a schedule, one has its own, one has none. */
const FOUR = () => [
  point(1, "כרמל", sched()),
  point(2, "השוק", sched({ skip_dates: ["2026-12-20"] })),
  point(3, "הנמל", sched({ weekdays: FRIDAY, qty: 1, price_agorot: 2000 })),
  point(4, "עכו", null),
];

let rows;
/** The server: keeps what it is told, per point; `refuse` holds the points that fail. */
let refuse;
beforeEach(() => {
  rows = FOUR();
  refuse = new Set();
  const at = (u) => rows.findIndex((r) => u.includes(r.producer_location_id));
  const answer = (u, schedule) => {
    const i = at(u);
    if (refuse.has(rows[i].producer_location_id)) return Promise.reject({ response: { status: 429, data: {} } });
    rows[i] = { ...rows[i], schedule };
    return Promise.resolve({ data: rows[i] });
  };
  get.mockReset().mockImplementation(() => Promise.resolve({ data: rows }));
  put.mockReset().mockImplementation((u, body) => answer(u, { ...body, skip_dates: rows[at(u)].schedule?.skip_dates ?? [] }));
  del.mockReset().mockImplementation((u) => answer(u, null));
});

const groups = () => screen.queryAllByTestId("rescue-schedule-group");
const names = (el) => within(el).getAllByRole("listitem").map((li) => li.textContent);
const editor = () => screen.queryByTestId("rescue-schedule-editor");
const pick = (label) => within(screen.getByTestId("rescue-schedule-points")).getByRole("checkbox", { name: new RegExp(`^${label}`) });
const save = () => fireEvent.click(screen.getByTestId("rescue-schedule-save"));
const note = () => screen.getByTestId("rescue-schedule-note").textContent;
async function openList() {
  render(<Form today={THU} />);
  return screen.findByTestId("rescue-schedule-list");
}
/** Opens the form of the first schedule (כרמל, השוק). */
async function openFirst() {
  await openList();
  fireEvent.click(screen.getAllByTestId("rescue-schedule-edit")[0]);
  return editor();
}

describe("the list of schedules", () => {
  it("points with the same schedule are one card, whatever each one skips", async () => {
    await openList();
    expect(groups().map(names)).toEqual([["כרמל", "השוק"], ["הנמל"]]);
    expect(groups()[0].textContent).toContain("ראשון, שלישי");
    expect(groups()[0].textContent).toContain("4 סלים בכל נקודה");
    expect(groups()[0].textContent).toContain("15\u00A0₪ לסל");
    expect(groups()[1].textContent).toContain("סל אחד");
    expect(groups()[1].textContent).not.toContain("בכל נקודה");
    expect(names(screen.getByTestId("rescue-schedule-empty"))).toEqual(["עכו"]);
    expect(editor()).toBeNull();
    expect(screen.getByRole("button", { name: "עריכה: כרמל, השוק" })).toBeTruthy();
  });

  it("no schedule yet: only «להוסיף לוח», no coming days and no holiday", async () => {
    rows = [point(1, "כרמל", null), point(2, "השוק", null)];
    await openList();
    expect(groups()).toHaveLength(0);
    expect(names(screen.getByTestId("rescue-schedule-empty"))).toEqual(["כרמל", "השוק"]);
    expect(screen.queryByTestId("rescue-schedule-upcoming-toggle")).toBeNull();
    expect(screen.queryByTestId("rescue-holiday-toggle")).toBeNull();
  });

  it("every day, a paused schedule and a day with other hours are said on the card", async () => {
    rows = [point(1, "כרמל", sched({ weekdays: 127, paused: true, day_hours: [{ weekday: FRIDAY, pickup_start: "12:00", pickup_end: "13:00", qty: 7 }] })), point(2, "השוק", sched())];
    await openList();
    const [first, second] = groups();
    expect(within(first).getByRole("heading").textContent).toBe(`${s.every_day}${s.paused_mark}`);
    expect(within(first).getByTestId("rescue-schedule-group-day").textContent).toBe("שישי: 12:00–13:00 · 7 סלים");
    expect(within(second).queryByTestId("rescue-schedule-paused-mark")).toBeNull();
  });

  it("points without an exact address are named in one sentence, with the way to fix it", async () => {
    rows = [...FOUR(), point(5, "הדוכן", null, { exact: false })];
    await openList();
    const line = screen.getByTestId("rescue-schedule-not-exact");
    expect(line.textContent).toContain("לנקודה אחת אין כתובת מדויקת, ולכן אי אפשר לפרסם בה: הדוכן.");
    expect(within(line).getByRole("link").getAttribute("href")).toBe("/producer/dashboard/edit#locations");
  });

  it("one point with an exact address and one without: the form is open and says whose it is", async () => {
    rows = [point(1, "כרמל", sched()), point(5, "הדוכן", null, { exact: false })];
    render(<Form today={THU} />);
    expect(within(await screen.findByTestId("rescue-schedule-editor")).getByRole("heading").textContent).toBe("הלוח של כרמל");
    expect(screen.queryByTestId("rescue-schedule-points")).toBeNull();
    expect(screen.queryByTestId("rescue-schedule-back")).toBeNull();
  });
});

describe("the coming days and the holiday, under the list", () => {
  const sub = (testId) => screen.getByTestId(testId).textContent;

  it("one skipped day is named with its point; closed, then open with each point's days", async () => {
    await openList();
    const toggle = screen.getByTestId("rescue-schedule-upcoming-toggle");
    expect(toggle.textContent).toBe(`${s.upcoming_title}מדלגים: ראשון 20/12, השוק`);
    expect(sub("rescue-holiday-toggle")).toBe(`${s.holiday_title}${s.holiday_sub}`);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("rescue-schedule-upcoming")).toBeNull();
    fireEvent.click(toggle);
    const shown = within(screen.getByTestId("rescue-schedule-upcoming")).getAllByRole("group");
    expect(shown).toHaveLength(3);
    ["כרמל", "השוק", "הנמל"].forEach((name, i) => expect(shown[i]).toHaveAccessibleName(name));
  });

  it("no skipped day has no line; several say how many; a paused point is left out", async () => {
    rows = [point(1, "כרמל", sched()), point(2, "השוק", sched({ paused: true, skip_dates: ["2026-12-20"] }))];
    const { unmount } = render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-upcoming-toggle")).textContent).toBe(s.upcoming_title);
    unmount();
    rows = [point(1, "כרמל", sched({ skip_dates: ["2026-12-20", "2026-12-22"] })), point(2, "השוק", sched())];
    render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-upcoming-toggle")).textContent).toBe(`${s.upcoming_title}מדלגים על יומיים`);
  });

  it("a day everyone skips is named without the points", async () => {
    rows = [1, 2].map((n) => point(n, `נקודה ${n}`, sched({ skip_dates: ["2026-12-20"] })));
    await openList();
    expect(sub("rescue-schedule-upcoming-toggle")).toBe(`${s.upcoming_title}מדלגים: ראשון 20/12`);
  });

  it("a refused skip says so and the day stays", async () => {
    await openList();
    fireEvent.click(screen.getByTestId("rescue-schedule-upcoming-toggle"));
    refuse.add(id(1));
    const [first] = screen.getAllByTestId("rescue-schedule-upcoming-day");
    fireEvent.click(first);
    expect((await screen.findByTestId("rescue-schedule-upcoming-error")).textContent).toBe(s.save_failed);
    expect(first.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("one form for several points", () => {
  it("opens on the points of the card, with its fields and the focus", async () => {
    const form = await openFirst();
    expect(within(form).getByRole("heading").textContent).toBe("הלוח של שתי נקודות");
    await waitFor(() => expect(form).toHaveFocus());
    expect([pick("כרמל"), pick("השוק"), pick("הנמל"), pick("עכו")].map((c) => c.checked)).toEqual([true, true, false, false]);
    expect(within(screen.getByTestId("rescue-schedule-points")).getByText(/יש כבר לוח: שישי/)).toBeTruthy();
    expect(within(form).getByLabelText(s.qty_each).value).toBe("4");
    expect(screen.queryByTestId("rescue-schedule-replaces")).toBeNull();
    expect(screen.queryByTestId("rescue-schedule-drops")).toBeNull();
  });

  it("the save goes to every ticked point, keeps the skipped days and closes the form", async () => {
    await openFirst();
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "6" } });
    save();
    await waitFor(() => expect(editor()).toBeNull());
    expect(put.mock.calls.map((c) => c[0])).toEqual([url(1), url(2)]);
    expect(put.mock.calls[0][1]).toMatchObject({ weekdays: SUN_TUE, qty: 6, price_agorot: 1500, paused: false });
    expect(put.mock.calls[0][1]).not.toHaveProperty("skip_dates");
    expect(note()).toBe(s.saved);
    // The focus moves in an effect after the form closes, so it can land a moment later.
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-note")).toHaveFocus());
    expect(names(groups()[0])).toEqual(["כרמל", "השוק"]);
    expect(groups()[0].textContent).toContain("6 סלים");
  });

  it("a point with its own schedule is named before it is replaced, one left out before it is removed", async () => {
    await openFirst();
    fireEvent.click(pick("הנמל"));
    fireEvent.click(pick("השוק"));
    expect(screen.getByTestId("rescue-schedule-replaces").textContent).toBe("השמירה תחליף את הלוח שכבר קבעתם ב: הנמל.");
    expect(screen.getByTestId("rescue-schedule-drops").textContent).toBe("השמירה תסיר את הלוח מ: השוק.");
    expect(put).not.toHaveBeenCalled();
    save();
    await waitFor(() => expect(editor()).toBeNull());
    expect(put.mock.calls.map((c) => c[0])).toEqual([url(3)]);
    expect(del.mock.calls.map((c) => c[0])).toEqual([url(2)]);
    expect(groups().map(names)).toEqual([["כרמל", "הנמל"]]);
    expect(names(screen.getByTestId("rescue-schedule-empty"))).toEqual(["השוק", "עכו"]);
  });

  it("no point ticked: says so, and the save says it too; «לבחור את כולן» ticks them", async () => {
    const form = await openFirst();
    fireEvent.click(pick("כרמל"));
    expect(within(form).getByRole("heading").textContent).toBe("הלוח של השוק");
    fireEvent.click(pick("השוק"));
    expect(within(form).getByRole("heading").textContent).toBe(s.title_plain);
    expect(screen.getByTestId("rescue-schedule-points-none").textContent).toBe(s.points_none);
    refuses();
    fireEvent.click(screen.getByTestId("rescue-schedule-points-all"));
    expect(within(form).getByRole("heading").textContent).toBe("הלוח של ארבע נקודות");
    expect(screen.queryByTestId("rescue-schedule-points-all")).toBeNull();
    expect(screen.queryByTestId("rescue-schedule-problem")).toBeNull();
  });

  it("«להוסיף לוח» starts empty with the points that have none", async () => {
    await openList();
    fireEvent.click(screen.getByTestId("rescue-schedule-add"));
    expect(pick("עכו").checked).toBe(true);
    expect(pick("כרמל").checked).toBe(false);
    refuses();
    expect(screen.queryByTestId("rescue-schedule-remove")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-schedule-day-5"));
    save();
    await waitFor(() => expect(editor()).toBeNull());
    expect(put.mock.calls.map((c) => c[0])).toEqual([url(4)]);
    expect(screen.queryByTestId("rescue-schedule-empty")).toBeNull();
  });

  it("back closes without saving, and the focus returns to the card's button", async () => {
    await openFirst();
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "9" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-back"));
    expect(editor()).toBeNull();
    expect(put).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByTestId("rescue-schedule-edit")[0]).toHaveFocus());
    expect(groups()[0].textContent).toContain("4 סלים");
  });

  it("opening another card while a form is open swaps the fields", async () => {
    await openFirst();
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "9" } });
    fireEvent.click(screen.getAllByTestId("rescue-schedule-edit")[1]);
    expect(screen.getByTestId("rescue-schedule-qty").value).toBe("1");
    expect(pick("הנמל").checked).toBe(true);
    expect(pick("כרמל").checked).toBe(false);
  });
});

describe("a save some points did not take", () => {
  it("says who took it and who did not, keeps the fields, and tries again only where it failed", async () => {
    await openFirst();
    fireEvent.click(pick("עכו"));
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "6" } });
    refuse.add(id(4));
    save();
    const said = await screen.findByTestId("rescue-schedule-note");
    expect(said.textContent).toContain("הלוח נשמר בשתי נקודות.");
    expect(said.textContent).toContain("לא הצלחנו לשמור ב: עכו.");
    expect(screen.getByTestId("rescue-schedule-qty").value).toBe("6");
    refuse.clear();
    put.mockClear();
    fireEvent.click(screen.getByTestId("rescue-schedule-retry"));
    await waitFor(() => expect(editor()).toBeNull());
    expect(put.mock.calls.map((c) => c[0])).toEqual([url(4)]);
    expect(names(groups()[0])).toEqual(["כרמל", "השוק", "עכו"]);
  });

  it("none took it: no «נשמר» line; the server's own words are added", async () => {
    await openFirst();
    put.mockRejectedValue({ response: { data: { detail: "האזור עוד לא פתוח לסלים" } } });
    save();
    const said = await screen.findByTestId("rescue-schedule-note");
    expect(said.textContent).toBe(`לא הצלחנו לשמור ב: כרמל, השוק. האזור עוד לא פתוח לסלים${he.error.retry}`);
  });
});

describe("pause and remove", () => {
  it("pausing sends the saved schedule, not what is being typed, and can be undone", async () => {
    await openFirst();
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "9" } });
    const pause = screen.getByTestId("rescue-schedule-pause");
    expect(pause.textContent).toBe(s.paused);
    fireEvent.click(pause);
    await waitFor(() => expect(note()).toBe(s.paused_help));
    expect(put.mock.calls.map((c) => c[1])).toMatchObject([{ qty: 4, paused: true }, { qty: 4, paused: true }]);
    expect(screen.getByTestId("rescue-schedule-qty").value).toBe("9");
    expect(screen.getByTestId("rescue-schedule-pause").textContent).toBe(s.resume);
    fireEvent.click(screen.getByTestId("rescue-schedule-pause"));
    await waitFor(() => expect(note()).toBe(s.resumed));
    expect(put.mock.calls[3][1].paused).toBe(false);
  });

  it("saving a paused schedule keeps it paused and says so", async () => {
    rows = [point(1, "כרמל", sched({ paused: true }))];
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-save"));
    await waitFor(() => expect(note()).toBe(s.saved_paused));
    expect(put.mock.calls[0][1].paused).toBe(true);
  });

  it("remove asks first with the names (closed, open, no, yes)", async () => {
    await openFirst();
    expect(screen.queryByTestId("rescue-schedule-remove-ask")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-schedule-remove"));
    expect(screen.getByTestId("rescue-schedule-remove-ask").textContent).toContain("להסיר את הלוח מ: כרמל, השוק?");
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-no"));
    expect(screen.queryByTestId("rescue-schedule-remove-ask")).toBeNull();
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rescue-schedule-remove"));
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-yes"));
    await waitFor(() => expect(editor()).toBeNull());
    expect(del.mock.calls.map((c) => c[0])).toEqual([url(1), url(2)]);
    expect(note()).toBe(s.removed);
    expect(groups().map(names)).toEqual([["הנמל"]]);
  });

  it("one point: after the removal the form is empty and stays", async () => {
    rows = [point(1, "כרמל", sched())];
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-remove"));
    expect(screen.getByTestId("rescue-schedule-remove-ask").textContent).toContain(s.remove_ask);
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-yes"));
    await waitFor(() => expect(note()).toBe(s.removed));
    expect(screen.getByTestId("rescue-schedule-none-picked")).toBeTruthy();
    expect(screen.queryByTestId("rescue-schedule-remove")).toBeNull();
    expect(screen.queryByTestId("rescue-holiday-toggle")).toBeNull();
  });

  it("a removal one point refused: names it, and neither «נסו שוב» nor a save brings back the ones removed", async () => {
    await openFirst();
    refuse.add(id(2));
    fireEvent.click(screen.getByTestId("rescue-schedule-remove"));
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-yes"));
    await waitFor(() => expect(note()).toContain("לא הצלחנו להסיר את הלוח מ: השוק."));
    expect(pick("כרמל").checked).toBe(false);
    expect(pick("השוק").checked).toBe(true);
    refuse.clear();
    del.mockClear();
    fireEvent.click(screen.getByTestId("rescue-schedule-retry"));
    await waitFor(() => expect(editor()).toBeNull());
    expect(del.mock.calls.map((c) => c[0])).toEqual([url(2)]);
    expect(put).not.toHaveBeenCalled();
    expect(note()).toBe(s.removed);
  });

  it("a pause one point refused: «נסו שוב» pauses only it, and a save keeps the others paused", async () => {
    await openFirst();
    refuse.add(id(2));
    fireEvent.click(screen.getByTestId("rescue-schedule-pause"));
    await waitFor(() => expect(note()).toContain("לא הצלחנו לעדכן את הלוח ב: השוק."));
    refuse.clear();
    put.mockClear();
    fireEvent.click(screen.getByTestId("rescue-schedule-retry"));
    await waitFor(() => expect(note()).toBe(s.paused_help));
    expect(put.mock.calls).toEqual([[url(2), expect.objectContaining({ paused: true })]]);
  });

  it("a pause one point refused, then a save: the ones already paused stay paused", async () => {
    await openFirst();
    refuse.add(id(2));
    fireEvent.click(screen.getByTestId("rescue-schedule-pause"));
    await waitFor(() => expect(note()).toContain("השוק"));
    refuse.clear();
    put.mockClear();
    save();
    await waitFor(() => expect(editor()).toBeNull());
    expect(put.mock.calls).toEqual([[url(2), expect.objectContaining({ paused: true })]]);
    expect(note()).toBe(s.saved_paused);
  });

  it("asking moves the focus to the question, and «לא» gives it back", async () => {
    await openFirst();
    fireEvent.click(screen.getByTestId("rescue-schedule-remove"));
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-remove-ask")).toHaveFocus());
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-no"));
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-remove")).toHaveFocus());
  });
});

describe("what a save changes besides the fields", () => {
  it("a point added to a paused schedule is named: no bags will go up there", async () => {
    rows = [point(1, "כרמל", sched({ paused: true })), point(2, "השוק", sched({ weekdays: FRIDAY })), point(3, "עכו", null)];
    await openFirst();
    expect(screen.queryByTestId("rescue-schedule-stops")).toBeNull();
    fireEvent.click(pick("השוק"));
    fireEvent.click(pick("עכו"));
    expect(screen.getByTestId("rescue-schedule-stops").textContent).toBe("הלוח מושהה, ולכן לא יעלו סלים חדשים גם ב: השוק, עכו.");
  });

  it("a paused point added to a running schedule is named: its bags start again", async () => {
    rows = [point(1, "כרמל", sched()), point(2, "השוק", sched({ weekdays: FRIDAY, paused: true }))];
    await openFirst();
    fireEvent.click(pick("השוק"));
    expect(screen.getByTestId("rescue-schedule-starts").textContent).toBe("השמירה תפעיל שוב את הלוח ב: השוק.");
    expect(screen.queryByTestId("rescue-schedule-stops")).toBeNull();
  });
});

describe("a save that is off says why", () => {
  const why = () => screen.getByTestId("rescue-schedule-problem").textContent;
  const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

  it.each([
    ["rescue-schedule-qty", "0", s.bad_qty.replace("{max}", "20")],
    ["rescue-schedule-qty", "2.5", s.bad_qty.replace("{max}", "20")],
    ["rescue-schedule-qty", "21", s.bad_qty.replace("{max}", "20")],
    ["rescue-schedule-price", "", he.producer.detail.order_sheet.free_line.error_price],
    ["rescue-schedule-price", "-3", he.producer.detail.order_sheet.free_line.error_price],
  ])("%s = «%s»", async (field, value, said) => {
    await openFirst();
    expect(screen.queryByTestId("rescue-schedule-problem")).toBeNull();
    type(field, value);
    expect(why()).toBe(said);
    refuses();
  });

  it("hours that end before they start; on one day only, the day is named and its row is open", async () => {
    rows = [point(1, "כרמל", sched({ pickup_end: "17:00" })), point(2, "השוק", sched({ weekdays: SUN_TUE, day_hours: [{ weekday: 4, pickup_start: "13:00", pickup_end: "12:00", qty: 2 }] }))];
    await openFirst();
    expect(why()).toBe(s.bad_window);
    fireEvent.click(screen.getAllByTestId("rescue-schedule-edit")[1]);
    expect(why()).toBe(`שלישי: ${s.bad_window}`);
    fireEvent.click(screen.getByTestId("rescue-schedule-more"));
    expect(screen.getByTestId("rescue-day-hours-row")).toBeTruthy();
  });
});

describe("while a save is on its way", () => {
  it("the form stays: back, the other cards and the phone's Back wait for the answer", async () => {
    await openFirst();
    let refuseNow;
    put.mockImplementation(() => new Promise((_, reject) => { refuseNow = () => reject({ response: { data: {} } }); }));
    fireEvent.click(pick("השוק"));
    fireEvent.click(pick("השוק"));
    save();
    expect(screen.getByTestId("rescue-schedule-back").disabled).toBe(true);
    expect(screen.getAllByTestId("rescue-schedule-edit").every((b) => b.disabled)).toBe(true);
    const popped = new Promise((done) => { window.addEventListener("popstate", done, { once: true }); });
    window.history.back();
    await act(() => popped);
    expect(editor()).toBeTruthy();
    refuseNow();
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  });
});

describe("an answer that was lost on the way", () => {
  /** The point takes the request, and the phone never hears back. */
  const loseAnswer = (mock, n) => {
    const real = mock.getMockImplementation();
    mock.mockImplementation((u, body) => {
      const answered = real(u, body);
      return u === url(n) ? answered.then(() => Promise.reject(new Error("timeout"))) : answered;
    });
    return () => mock.mockImplementation(real);
  };
  const setQty = (value) => fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value } });

  it("a point that did save is read again, so going back to the old fields reaches it too", async () => {
    await openFirst();
    const heard = loseAnswer(put, 2);
    setQty("6");
    save();
    await screen.findByTestId("rescue-schedule-retry");
    heard();
    setQty("4");
    save();
    await waitFor(() => expect(editor()).toBeNull());
    expect(rows.slice(0, 2).map((r) => r.schedule.qty)).toEqual([4, 4]);
  });

  it("a pause after it sends the schedule the point holds now", async () => {
    await openFirst();
    const heard = loseAnswer(put, 2);
    setQty("6");
    save();
    await screen.findByTestId("rescue-schedule-retry");
    heard();
    fireEvent.click(screen.getByTestId("rescue-schedule-pause"));
    await waitFor(() => expect(note()).toBe(s.paused_help));
    expect(rows.slice(0, 2).map((r) => [r.schedule.qty, r.schedule.paused])).toEqual([[6, true], [6, true]]);
  });

  it("a skipped day answered after a save does not bring the old schedule back on screen", async () => {
    await openFirst();
    fireEvent.click(screen.getByTestId("rescue-schedule-upcoming-toggle"));
    const real = put.getMockImplementation();
    const before = rows[0];
    let answerSkip;
    put.mockImplementation((u, body) => (u.includes("/skips/") ? new Promise((ok) => { answerSkip = ok; }) : real(u, body)));
    fireEvent.click(screen.getAllByTestId("rescue-schedule-upcoming-day")[0]);
    setQty("6");
    save();
    await waitFor(() => expect(editor()).toBeNull());
    await act(async () => answerSkip({ data: { ...before, schedule: { ...before.schedule, skip_dates: ["2026-12-13"] } } }));
    expect(names(groups()[0])).toEqual(["כרמל", "השוק"]);
    expect(screen.getByTestId("rescue-schedule-upcoming-toggle").textContent).toBe(`${s.upcoming_title}מדלגים על יומיים`);
  });
});
