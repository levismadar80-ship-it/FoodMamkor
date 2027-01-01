/**
 * MEH-1809 — EventForm submit validation.
 *
 * Before this change the form had NO client-side validation: `required` / `min`
 * attributes handed the job to the browser, which jsdom does not enforce on a
 * programmatic submit at all. So against the old component the submit went
 * straight through and `api.post` was called with an empty title — which is what
 * these assertions catch. Each one reds on the old file:
 *   - no message existed to find (the banner held server errors only)
 *   - focus() was never called
 *   - the request was NOT blocked
 *
 * REUSES: __tests__/ProductsSectionSubmitValidation.test.jsx (harness shape).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EventForm from "@/components/EventForm";
import { setTime } from "./helpers/time-of-day";

// MEH-1981: the surface now renders CollectionNotice, whose privacy link is
// the next-intl Link — stubbed like the register/EventForm suites do, so the
// key-echo next-intl mock above/below does not drag next/navigation in.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  // MEH-2932: EventForm now reads /producers/me/locations on mount, so `get`
  // has to return a promise. Resolving to an empty list keeps this file's
  // subject untouched — no saved locations means the saved-location picker
  // does not render and the form is exactly the one these cases were written
  // against.
  default: { get: vi.fn(() => Promise.resolve({ data: [] })), post: vi.fn(), put: vi.fn() },
}));

// Both are autocomplete widgets with their own network paths — irrelevant here,
// and neither field is under validation. Reduced to plain inputs.
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const T = he.sweep_tail.event_new;

function renderForm() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EventForm />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("EventForm — submit validation (MEH-1809)", () => {
  it("empty submit shows the title AND date errors together and blocks the request", () => {
    renderForm();

    fireEvent.click(screen.getByText(T.submit));

    expect(screen.getByText(T.error_title_required)).toBeInTheDocument();
    expect(screen.getByText(T.error_date_required)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("empty submit moves focus to the first invalid field (title)", () => {
    renderForm();

    fireEvent.click(screen.getByText(T.submit));

    expect(document.activeElement).toBe(document.getElementById("title"));
  });

  it("the title error is wired to the title input, not to a detached banner", () => {
    renderForm();

    fireEvent.click(screen.getByText(T.submit));

    const title = document.getElementById("title");
    expect(title).toHaveAttribute("aria-invalid", "true");
    const describedBy = title.getAttribute("aria-describedby");
    expect(document.getElementById(describedBy)).toHaveTextContent(T.error_title_required);
  });

  it("out-of-range price and participants are caught alongside the required fields", () => {
    renderForm();

    fireEvent.change(document.getElementById("price"), { target: { value: "-5" } });
    fireEvent.change(document.getElementById("max_participants"), { target: { value: "0" } });
    fireEvent.click(screen.getByText(T.submit));

    // all four at once — the browser would have stopped at the first
    expect(screen.getByText(T.error_title_required)).toBeInTheDocument();
    expect(screen.getByText(T.error_date_required)).toBeInTheDocument();
    expect(screen.getByText(T.error_price_negative)).toBeInTheDocument();
    expect(screen.getByText(T.error_max_participants_min)).toBeInTheDocument();
  });

  // The form is noValidate, so every boundary the browser used to enforce has
  // to be re-enforced in JS or it is silently gone. Measured in Chromium:
  // type="url" rejects "abc"; an implicit step=1 rejects "5.5".
  it("restores the url-format boundary that noValidate turned off", () => {
    renderForm();

    fireEvent.change(document.getElementById("title"), { target: { value: "יום פתוח" } });
    pickDate(document.getElementById("event_date"), "2026-09-01");
    // MEH-2766: the URL box appears only once «קישור הרשמה חיצוני» is picked.
    fireEvent.click(document.getElementById("registration_method_external_url"));
    fireEvent.change(document.getElementById("registration_url"), { target: { value: "abc" } });
    fireEvent.click(screen.getByText(T.submit));

    expect(screen.getByText(T.error_invalid_url)).toBeInTheDocument();
    // EventCreate has NO validator for registration_url (schemas.py:2937) and it
    // lands in an href — without this check "abc" would reach the database.
    expect(api.post).not.toHaveBeenCalled();
  });

  it("restores the whole-number boundary for the two int fields", () => {
    renderForm();

    fireEvent.change(document.getElementById("title"), { target: { value: "יום פתוח" } });
    pickDate(document.getElementById("event_date"), "2026-09-01");
    fireEvent.change(document.getElementById("price"), { target: { value: "5.5" } });
    fireEvent.click(screen.getByText(T.submit));

    expect(screen.getByText(T.error_whole_number)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a well-formed url passes — the check restores parity, it does not tighten it", async () => {
    renderForm();
    api.post.mockResolvedValue({ data: { id: 3 } });

    fireEvent.change(document.getElementById("title"), { target: { value: "יום פתוח" } });
    pickDate(document.getElementById("event_date"), "2026-09-01");
    // MEH-2766: the URL box appears only once «קישור הרשמה חיצוני» is picked.
    fireEvent.click(document.getElementById("registration_method_external_url"));
    fireEvent.change(document.getElementById("registration_url"), {
      target: { value: "https://example.com/signup" },
    });
    // MEH-2013: city + category are required now. Fixture only — the subject
    // of this test is unchanged. Their own coverage lives in
    // EventFormRequiredFields.test.jsx.
    fireEvent.change(document.getElementById("category"), { target: { value: "שוק" } });
    fireEvent.change(document.getElementById("city"), { target: { value: "תל אביב" } });
    fireEvent.click(screen.getByText(T.submit));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
  });

  it("fixing the title clears only its own error", () => {
    renderForm();

    fireEvent.click(screen.getByText(T.submit));
    fireEvent.change(document.getElementById("title"), { target: { value: "יום פתוח" } });

    expect(screen.queryByText(T.error_title_required)).not.toBeInTheDocument();
    expect(screen.getByText(T.error_date_required)).toBeInTheDocument();
  });

  it("a fully valid submit passes validation and posts", async () => {
    renderForm();
    api.post.mockResolvedValue({ data: { id: 3 } });

    fireEvent.change(document.getElementById("title"), { target: { value: "יום פתוח" } });
    pickDate(document.getElementById("event_date"), "2026-09-01");
    // MEH-2013: city + category are required now. Fixture only — the subject
    // of this test is unchanged. Their own coverage lives in
    // EventFormRequiredFields.test.jsx.
    fireEvent.change(document.getElementById("category"), { target: { value: "שוק" } });
    fireEvent.change(document.getElementById("city"), { target: { value: "תל אביב" } });
    fireEvent.click(screen.getByText(T.submit));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      "/events",
      expect.objectContaining({ title: "יום פתוח", event_date: "2026-09-01" }),
      expect.anything(),
    ));
  });

  // MEH-2469 — optional end time («09:30–15:00»). Same rule as the server.
  function fillValid() {
    fireEvent.change(document.getElementById("title"), { target: { value: "שוק גלם" } });
    pickDate(document.getElementById("event_date"), "2026-11-07");
    fireEvent.change(document.getElementById("category"), { target: { value: "שוק" } });
    fireEvent.change(document.getElementById("city"), { target: { value: "חיפה" } });
  }

  it("MEH-2469: end after start posts both times", async () => {
    renderForm();
    api.post.mockResolvedValue({ data: { id: 3 } });
    fillValid();
    setTime(document.getElementById("event_time").closest("[data-time-value]"), "09:30");
    setTime(document.getElementById("end_time").closest("[data-time-value]"), "15:00");
    fireEvent.click(screen.getByText(T.submit));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      "/events",
      expect.objectContaining({ event_time: "09:30", end_time: "15:00" }),
      expect.anything(),
    ));
  });

  it("MEH-2469: end before start shows the approved error on the end field and blocks", () => {
    renderForm();
    fillValid();
    setTime(document.getElementById("event_time").closest("[data-time-value]"), "15:00");
    setTime(document.getElementById("end_time").closest("[data-time-value]"), "09:30");
    fireEvent.click(screen.getByText(T.submit));
    expect(T.error_end_time_after_start).toBe("שעת הסיום צריכה להיות אחרי שעת ההתחלה");
    const end = document.getElementById("end_time");
    expect(end).toHaveAttribute("aria-invalid", "true");
    expect(document.getElementById(end.getAttribute("aria-describedby"))).toHaveTextContent(
      T.error_end_time_after_start,
    );
    expect(api.post).not.toHaveBeenCalled();
  });

  it("MEH-2469: an end time without a start time is blocked", () => {
    renderForm();
    fillValid();
    setTime(document.getElementById("end_time").closest("[data-time-value]"), "15:00");
    fireEvent.click(screen.getByText(T.submit));
    expect(screen.getByText(T.error_end_time_after_start)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("MEH-2469: no end time → end_time null in the payload (unchanged behaviour)", async () => {
    renderForm();
    api.post.mockResolvedValue({ data: { id: 3 } });
    fillValid();
    fireEvent.click(screen.getByText(T.submit));
    await waitFor(() => expect(api.post.mock.calls[0]?.[1].end_time).toBeNull());
  });
});
