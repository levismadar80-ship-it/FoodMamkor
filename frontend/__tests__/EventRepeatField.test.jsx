/**
 * MEH-4082 — «האירוע חוזר כל שבוע» in the event form.
 *
 * The server makes the weeks (tests/test_meh4082_event_repeat_weekly.py);
 * these pin what the owner sees and sends: the field exists on a new event
 * only, its errors are the approved ones and match the server's rules, the
 * body carries repeat_weekly_until, and the toast says how many were added.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import EventForm from "@/components/EventForm";
import { repeatProblem } from "@/components/EventRepeatField";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));

const R = he.events.form.repeat;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
const byId = (id) => document.getElementById(id);
const set = (id, value) => fireEvent.change(byId(id), { target: { value } });

function fillRequired() {
  set("title", "שוק איכרים");
  pickDate(byId("event_date"), "2026-12-03");
  set("category", "שוק");
  set("city", "חדרה");
}
const submit = () => fireEvent.click(screen.getByText(he.sweep_tail.event_new.submit));

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { phone: "050-1234567" } });
});

describe("repeatProblem — the server's rules", () => {
  it("counts whole days across the March clock change", () => {
    // 26 weeks to the day spans the 26/3/2027 switch: still allowed.
    expect(repeatProblem("2026-12-03", "2027-06-03")).toBeNull();
    expect(repeatProblem("2027-03-18", "2027-09-16")).toBeNull();
  });

  it("a last date on or before the event, or past 26 weeks, is refused", () => {
    expect(repeatProblem("2026-12-03", "2026-12-03")).toBe("until_after_start");
    expect(repeatProblem("2026-12-03", "2026-12-01")).toBe("until_after_start");
    expect(repeatProblem("2026-12-03", "2027-06-03")).toBeNull(); // 26 weeks
    expect(repeatProblem("2026-12-03", "2027-06-04")).toBe("too_long");
    expect(repeatProblem("2026-12-03", "")).toBe("until_required");
  });
});

describe("EventForm × «האירוע חוזר כל שבוע»", () => {
  it("a new event offers it; ticking shows the last date with the approved hint", () => {
    wrap(<EventForm />);
    expect(screen.getByText(R.label)).toBeInTheDocument();
    expect(byId("repeat_until")).toBeNull();
    fireEvent.click(byId("repeat_weekly"));
    expect(screen.getByText(R.until_label)).toBeInTheDocument();
    expect(screen.getByText(R.until_hint)).toBeInTheDocument();
  });

  it("an edit never offers it", () => {
    wrap(<EventForm mode="edit" initial={{ id: "e1", title: "שוק", event_date: "2026-12-03", category: "שוק", city: "חדרה" }} />);
    expect(screen.queryByText(R.label)).toBeNull();
    expect(byId("repeat_weekly")).toBeNull();
  });

  it("sends repeat_weekly_until and says how many events were added", async () => {
    api.post.mockResolvedValue({ data: { id: 1, repeat_count: 4 } });
    const onSuccess = vi.fn();
    wrap(<EventForm onSuccess={onSuccess} />);
    fillRequired();
    fireEvent.click(byId("repeat_weekly"));
    pickDate(byId("repeat_until"), "2026-12-24");
    submit();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1].repeat_weekly_until).toBe("2026-12-24");
    expect(showToast.success).toHaveBeenCalledWith("נוספו 4 אירועים, אחד לכל שבוע");
  });

  it("unticked: no repeat field in the body and no toast", async () => {
    api.post.mockResolvedValue({ data: { id: 1, repeat_count: 1 } });
    const onSuccess = vi.fn();
    wrap(<EventForm onSuccess={onSuccess} />);
    fillRequired();
    submit();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).not.toHaveProperty("repeat_weekly_until");
    expect(showToast.success).not.toHaveBeenCalled();
  });

  it("a last date before the event blocks the save with the approved message", () => {
    wrap(<EventForm />);
    fillRequired();
    fireEvent.click(byId("repeat_weekly"));
    pickDate(byId("repeat_until"), "2026-12-01");
    submit();
    expect(screen.getByText(R.error_until_after_start)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("more than 26 weeks blocks the save with the approved message", () => {
    wrap(<EventForm />);
    fillRequired();
    fireEvent.click(byId("repeat_weekly"));
    pickDate(byId("repeat_until"), "2027-06-04");
    submit();
    expect(screen.getByText(R.error_too_long)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });
});
