/**
 * MEH-4210: /admin/emails, the «לקראת חגים» tab.
 *
 * Cells (5-state rule): 0 / 1 / many sent; every state of a coming email;
 * the edit form closed / open / refused; load error. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import Page from "@/app/[locale]/admin/emails/page";
import { forgetKeptDrafts } from "@/lib/use-kept-draft";
import { israelWallClockToIso } from "@/lib/dates";
import { isoToIsraelWallClock } from "@/lib/israel-wall-clock";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: { id: "a1", role: "admin" }, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});

const M = he.admin.holiday_emails;
const PATH = "/admin/holiday-campaigns";
// What GET /admin/holiday-campaigns answered on 29/12/2026 for Tu Bishvat.
const EMAIL = {
  holiday_key: "tu_bishvat",
  holiday_name: "ט״ו בשבט",
  holiday_day: "2027-01-23",
  subject: "ט״ו בשבט בעוד שבוע: בתי עסק מקומיים לקראת החג",
  body: "החג מתחיל ביום שישי, 22 בינואר, בערב.\n\nבעמוד החג ריכזנו בתי עסק מקומיים שמוכרים לקראתו.",
  cta_path: "/producers/holiday/tu-bishvat",
  send_at: "2027-01-16T08:00:00Z",
  expected_at: "2027-01-17T08:05:00Z",
  state: "scheduled",
  page_businesses: 5,
  page_min: 3,
};
const SENT = { holiday_key: "chanuka", subject: "חנוכה בעוד שבוע", sent_at: "2026-11-27T08:05:00Z", recipients_count: 2 };
const refusal = (status, code, message) => ({ response: { status, data: { detail: { code, message } } } });

function renderTab() {
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <Page />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
  fireEvent.click(screen.getByRole("tab", { name: he.admin.emails.tabs.holidays }));
}
async function open({ upcoming = [EMAIL], sent = [], recipients = 12 } = {}) {
  apiMock.get.mockImplementation(async (url) =>
    url === PATH ? { data: { recipients, upcoming, sent } } : { data: { items: [] } },
  );
  renderTab();
}
const card = () => screen.findByTestId("holiday-email-tu_bishvat");
const button = (box, name) => within(box).getByRole("button", { name });

beforeEach(() => {
  forgetKeptDrafts();
  for (const fn of [...Object.values(apiMock), ...Object.values(toastMock)]) fn.mockReset();
});

describe("the coming holiday emails", () => {
  it("shows the text, the real send time and how many get it", async () => {
    await open();
    const box = await card();
    expect(within(box).getByText(`פרסומת: ${EMAIL.subject}`)).toBeTruthy();
    expect(box.textContent).toContain("בעמוד החג ריכזנו");
    // After Shabbat, not the Saturday 10:00 it is planned for.
    const when = within(box).getByTestId("holiday-email-when-sent").textContent;
    expect(when).toContain("יום ראשון, 17 בינואר");
    expect(when).toContain("10:05");
    expect(screen.getByText(/12 אנשים אישרו/)).toBeTruthy();
    expect(screen.getByTestId("holiday-emails-none-sent").textContent).toBe(M.sent_empty);
  });

  it.each([
    ["few_businesses", {}, M.state.few_businesses, true],
    ["missed", {}, M.state.missed, false],
    ["draft", {}, M.state.draft, true],
    ["sending", {}, M.state.sending, false],
    ["sent", {}, M.state.sent, false],
  ])("%s %o says so, and offers a change only while there is one", async (state, over, words, editable) => {
    await open({ upcoming: [{ ...EMAIL, page_businesses: 1, ...over, state }] });
    const box = await card();
    expect(within(box).getByTestId("holiday-email-state").textContent).toBe(words);
    expect(within(box).queryByTestId("holiday-email-when-sent")).toBeNull();
    for (const name of [he.admin.common.edit, M.cancel_send]) {
      expect(Boolean(within(box).queryByRole("button", { name }))).toBe(editable);
    }
    expect(within(box).queryByRole("button", { name: M.restore })).toBeNull();
  });

  it("saves the new text with the same instant, and shows the answer", async () => {
    await open();
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    fireEvent.change(within(box).getByLabelText(new RegExp(M.fields.subject)), { target: { value: "נושא\nחדש" } });
    apiMock.put.mockResolvedValueOnce({ data: { ...EMAIL, subject: "נושא חדש" } });
    fireEvent.submit(within(box).getByTestId("holiday-email-form"));
    expect(await within(box).findByText("פרסומת: נושא חדש")).toBeTruthy();
    expect(apiMock.put.mock.calls).toEqual([
      [
        `${PATH}/tu_bishvat`,
        {
          subject: "נושא חדש",
          body: EMAIL.body,
          send_at: "2027-01-16T08:00:00.000Z",
          holiday_day: "2027-01-23",
          seen: { subject: EMAIL.subject, body: EMAIL.body, send_at: EMAIL.send_at },
        },
      ],
    ]);
  });

  it("the form says when it really leaves, and that a moved email still says «in a week»", async () => {
    await open();
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    expect(box.textContent).toContain("המייל ייצא ביום ראשון, 17 בינואר, בשעה 10:05");
    expect(box.textContent).not.toContain("המועד השתנה");
    // Another hour of the same day: the note is about the saved time only.
    fireEvent.change(within(box).getAllByRole("combobox")[0], { target: { value: "12" } });
    expect(box.textContent).not.toContain("המייל ייצא ביום");
    expect(box.textContent).not.toContain("המועד השתנה");
    apiMock.put.mockResolvedValueOnce({ data: EMAIL });
    fireEvent.submit(within(box).getByTestId("holiday-email-form"));
    await waitFor(() => expect(apiMock.put.mock.calls[0][1].send_at).toBe("2027-01-16T10:00:00.000Z"));
  });

  it("an email saved for another day still says «in a week», also when opened again", async () => {
    await open({ upcoming: [{ ...EMAIL, send_at: "2027-01-12T08:00:00Z", expected_at: "2027-01-12T08:05:00Z" }] });
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    expect(box.textContent).not.toContain("המייל ייצא ביום"); // it leaves on the day it is planned for
    expect(box.textContent).toContain("ובנושא עדיין כתוב \"בעוד שבוע\"");
    fireEvent.change(within(box).getByLabelText(new RegExp(M.fields.subject)), { target: { value: "ט״ו בשבט מתקרב" } });
    expect(box.textContent).not.toContain("המועד השתנה");
  });

  it("a refused save says why and keeps what was typed", async () => {
    await open();
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    fireEvent.change(within(box).getByLabelText(new RegExp(M.fields.subject)), { target: { value: "נושא חדש" } });
    apiMock.put.mockRejectedValueOnce(refusal(422, "campaign_send_at_rest", "מועד השליחה נופל בשבת או בחג"));
    fireEvent.submit(within(box).getByTestId("holiday-email-form"));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(he.error.api.campaign_send_at_rest));
    expect(within(box).getByLabelText(new RegExp(M.fields.subject)).value).toBe("נושא חדש");
  });

  it("a save another tab got ahead of: reads the list again and keeps what was typed", async () => {
    await open();
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    fireEvent.change(within(box).getByLabelText(new RegExp(M.fields.subject)), { target: { value: "נושא חדש" } });
    apiMock.get.mockResolvedValue({ data: { recipients: 1, upcoming: [{ ...EMAIL, state: "cancelled" }], sent: [] } });
    apiMock.put.mockRejectedValueOnce(refusal(409, "campaign_cancelled", "השליחה בוטלה"));
    fireEvent.submit(within(box).getByTestId("holiday-email-form"));
    await waitFor(() => expect(within(box).getByTestId("holiday-email-state").textContent).toBe(M.state.cancelled));
    expect(within(box).getByLabelText(new RegExp(M.fields.subject)).value).toBe("נושא חדש");
    fireEvent.click(button(box, he.admin.common.cancel));
    expect(button(box, M.restore)).toBeTruthy();
  });

  it("a form left open past the holiday: refused, and next year's email opens with its own text", async () => {
    const NEXT = { ...EMAIL, holiday_day: "2028-02-12", send_at: "2028-02-05T08:00:00Z", expected_at: "2028-02-06T08:05:00Z" };
    await open();
    const box = await card();
    fireEvent.click(button(box, he.admin.common.edit));
    fireEvent.change(within(box).getByLabelText(new RegExp(M.fields.subject)), { target: { value: "נושא חדש" } });
    apiMock.get.mockResolvedValue({ data: { recipients: 1, upcoming: [NEXT], sent: [] } });
    apiMock.put.mockRejectedValueOnce(refusal(409, "campaign_season_changed", "עבר"));
    fireEvent.submit(within(box).getByTestId("holiday-email-form"));
    await waitFor(() => expect(screen.queryByTestId("holiday-email-form")).toBeNull());
    expect(toastMock.error).toHaveBeenCalledWith(he.error.api.campaign_season_changed);
    fireEvent.click(button(await card(), he.admin.common.edit));
    expect(within(await card()).getByLabelText(new RegExp(M.fields.subject)).value).toBe(EMAIL.subject);
  });

  it("another tab and back keeps what was typed; «ביטול» drops it", async () => {
    await open();
    const subject = async () => within(await card()).getByLabelText(new RegExp(M.fields.subject));
    fireEvent.click(button(await card(), he.admin.common.edit));
    fireEvent.change(await subject(), { target: { value: "נושא חדש" } });
    fireEvent.click(screen.getByRole("tab", { name: he.admin.emails.tabs.sent }));
    fireEvent.click(screen.getByRole("tab", { name: he.admin.emails.tabs.holidays }));
    fireEvent.click(button(await card(), he.admin.common.edit));
    expect((await subject()).value).toBe("נושא חדש");
    fireEvent.click(button(await card(), he.admin.common.cancel));
    fireEvent.click(button(await card(), he.admin.common.edit));
    expect((await subject()).value).toBe(EMAIL.subject);
  });

  it("cancels, then brings the email back", async () => {
    await open();
    const box = await card();
    apiMock.post.mockResolvedValueOnce({ data: { ...EMAIL, state: "cancelled" } });
    fireEvent.click(button(box, M.cancel_send));
    const restore = await within(box).findByRole("button", { name: M.restore });
    expect(within(box).queryByRole("button", { name: he.admin.common.edit })).toBeNull();
    apiMock.post.mockResolvedValueOnce({ data: EMAIL });
    fireEvent.click(restore);
    expect(await within(box).findByRole("button", { name: M.cancel_send })).toBeTruthy();
    expect(apiMock.post.mock.calls).toEqual([
      [`${PATH}/tu_bishvat/cancel`, { holiday_day: "2027-01-23" }],
      [`${PATH}/tu_bishvat/restore`, { holiday_day: "2027-01-23" }],
    ]);
  });

  it("an email that went out meanwhile: says so and reads the list again", async () => {
    await open();
    const box = await card();
    apiMock.post.mockRejectedValueOnce(refusal(409, "campaign_already_sent", "המייל כבר נשלח"));
    const reads = () => apiMock.get.mock.calls.filter(([url]) => url === PATH).length;
    const before = reads();
    fireEvent.click(button(box, M.cancel_send));
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(toastMock.error).toHaveBeenCalledWith(he.error.api.campaign_already_sent);
  });

  it("the sent list: a count, and a send that was cut off", async () => {
    await open({ sent: [SENT, { ...SENT, holiday_key: "sukkot", recipients_count: null }] });
    expect(await screen.findByText("נשלח לשני נמענים")).toBeTruthy();
    expect(screen.getByText(M.sent_unknown)).toBeTruthy();
    expect(screen.queryByTestId("holiday-emails-none-sent")).toBeNull();
  });

  it("a failed read says so and can be tried again", async () => {
    let fail = true;
    apiMock.get.mockImplementation(async (url) => {
      if (url !== PATH) return { data: { items: [] } };
      if (fail) throw new Error("down");
      return { data: { recipients: 1, upcoming: [EMAIL], sent: [] } };
    });
    renderTab();
    const retry = await screen.findByTestId("holiday-emails-load-error-retry");
    fail = false;
    fireEvent.click(retry);
    expect(await card()).toBeTruthy();
  });
});

describe("the Israel wall clock of the form", () => {
  it.each([
    ["2027-01-16T08:00:00Z", "2027-01-16T10:00"],
    ["2027-06-04T07:00:00Z", "2027-06-04T10:00"], // summer time
    ["2027-01-15T22:30:00Z", "2027-01-16T00:30"], // the next day in Israel
  ])("%s is %s, and back", (iso, wall) => {
    expect(isoToIsraelWallClock(iso)).toBe(wall);
    expect(Date.parse(israelWallClockToIso(wall))).toBe(Date.parse(iso));
  });
  it("nothing to read is an empty field", () => {
    expect([isoToIsraelWallClock(null), isoToIsraelWallClock("x")]).toEqual(["", ""]);
  });
});
