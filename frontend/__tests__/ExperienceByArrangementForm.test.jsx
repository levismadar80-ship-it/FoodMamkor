/**
 * MEH-4020 — «מתי זה קורה?» on the experience form: «תאריך אחד» /
 * «כמה מועדים» / «בתיאום מראש». A by-arrangement workshop has no date: the
 * form hides it, explains what happens, asks for the usual days, and sends
 * `by_arrangement: true` with no date. Turning it off asks for a real date.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceForm from "@/components/ExperienceForm";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() },
}));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));

const N = he.experiences.new;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

const BASE = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "סדנת קומבוצ'ה",
  description: "סדנה להכנת קומבוצ'ה בבית, מהתה ועד הבקבוק המוגז והמוכן לשתייה",
  event_date: "2027-01-05",
  city: "תל אביב",
  location_type: "public",
};
const editForm = (initial) => wrap(<ExperienceForm mode="edit" initial={{ ...BASE, ...initial }} />);
const pill = (name) => screen.getByRole("radio", { name });
const saveClick = () => fireEvent.click(screen.getByRole("button", { name: N.save_cta }));
const save = async () => {
  api.put.mockResolvedValue({ data: {} });
  saveClick();
  await waitFor(() => expect(api.put).toHaveBeenCalled());
  return api.put.mock.calls[0][1];
};

beforeEach(() => vi.clearAllMocks());

describe("ExperienceForm — «מתי זה קורה?»", () => {
  it("three pills, «תאריך אחד» pressed on a one-off; the old recurring checkbox is gone", () => {
    editForm({});
    expect(screen.getByText(N.when_label)).toBeInTheDocument();
    expect(pill(N.when_single)).toHaveAttribute("aria-checked", "true");
    expect(pill(N.when_many)).toHaveAttribute("aria-checked", "false");
    expect(pill(N.when_by_arrangement)).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("checkbox", { name: N.is_recurring })).toBeNull();
    expect(document.getElementById("experience-date")).not.toBeNull();
    expect(screen.queryByTestId("experience-by-arrangement-hint")).toBeNull();
  });

  it("«בתיאום מראש» on a new workshop: no date, the hint, the usual days, no dates list", () => {
    wrap(<ExperienceForm />);
    fireEvent.click(pill(N.when_by_arrangement));
    expect(pill(N.when_by_arrangement)).toHaveAttribute("aria-checked", "true");
    expect(document.getElementById("experience-date")).toBeNull();
    expect(screen.getByTestId("experience-by-arrangement-hint").textContent).toBe(N.by_arrangement_hint);
    expect(screen.getByLabelText(N.usual_days_label)).toHaveAttribute("placeholder", N.usual_days_placeholder);
    expect(screen.queryByRole("checkbox", { name: N.is_course })).toBeNull();
    expect(screen.queryByTestId("experience-session-add")).toBeNull();
  });

  it("one-off → «בתיאום מראש»: sends by_arrangement with no date and the usual days", async () => {
    editForm({});
    fireEvent.click(pill(N.when_by_arrangement));
    fireEvent.change(screen.getByLabelText(N.usual_days_label), { target: { value: "שישי בבוקר" } });
    const body = await save();
    expect(body.by_arrangement).toBe(true);
    expect(body.event_date).toBeNull();
    expect(body.is_recurring).toBe(true);
    expect(body.recurring_schedule).toBe("שישי בבוקר");
  });

  it("a saved by-arrangement workshop opens pressed, without its placeholder date, with the dates list", async () => {
    editForm({ by_arrangement: true, is_recurring: true, event_date: "2026-11-29", recurring_schedule: "שישי" });
    expect(pill(N.when_by_arrangement)).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText(N.usual_days_label)).toHaveValue("שישי");
    // Opening a date is how the people who asked get their email.
    expect(screen.getByTestId("experience-session-add")).toBeInTheDocument();
    const body = await save();
    expect(body.by_arrangement).toBe(true);
    expect(body.sessions).toEqual([]);
  });

  it("by-arrangement → «תאריך אחד» asks for a real date (the placeholder is not offered)", async () => {
    editForm({ by_arrangement: true, is_recurring: true, event_date: "2026-11-29" });
    fireEvent.click(pill(N.when_single));
    const date = document.getElementById("experience-date");
    expect(date).toHaveValue("");
    saveClick();
    expect(api.put).not.toHaveBeenCalled();
    pickDate(date, "2027-02-01");
    const body = await save();
    expect(body.by_arrangement).toBe(false);
    expect(body.is_recurring).toBe(false);
    expect(body.event_date).toBe("2027-02-01");
  });

  it("«כמה מועדים»: the date, the schedule line and the dates list; not by arrangement", async () => {
    editForm({});
    fireEvent.click(pill(N.when_many));
    expect(document.getElementById("experience-date")).not.toBeNull();
    expect(screen.getByTestId("experience-session-add")).toBeInTheDocument();
    const body = await save();
    expect(body.by_arrangement).toBe(false);
    expect(body.is_recurring).toBe(true);
  });

  // A half-filled row stays in the form when the mode hides the list, and it
  // is not sent: it must not hold back a save with nothing on screen to fix.
  it("a half-filled date left behind does not block a new «בתיאום מראש» workshop", async () => {
    api.post.mockResolvedValue({ data: {} });
    wrap(<ExperienceForm />);
    for (const [label, value] of [[N.field_title, BASE.title], [N.field_description, BASE.description], [N.field_city, BASE.city]]) {
      fireEvent.change(screen.getByLabelText(new RegExp(`^${label}`)), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: N.location_public }));
    fireEvent.click(pill(N.when_many));
    fireEvent.click(screen.getByTestId("experience-session-add"));
    pickDate(within(screen.getByTestId("experience-session-row")).getByLabelText(new RegExp(`^${N.field_date}`)), "2027-02-01");
    fireEvent.click(pill(N.when_by_arrangement));
    fireEvent.click(screen.getByRole("button", { name: N.submit_cta }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/experiences", expect.objectContaining({ by_arrangement: true }), expect.anything()));
    expect(api.post.mock.calls.find(([url]) => url === "/experiences")[1]).not.toHaveProperty("sessions");
  });

  it("a saved «בתיאום מראש» workshop shows its dates, so a half-filled one still blocks", () => {
    editForm({ by_arrangement: true, is_recurring: true });
    fireEvent.click(screen.getByTestId("experience-session-add"));
    pickDate(within(screen.getByTestId("experience-session-row")).getByLabelText(new RegExp(`^${N.field_date}`)), "2027-02-01");
    saveClick();
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByTestId("experience-sessions-incomplete")).toBeInTheDocument();
  });
});
