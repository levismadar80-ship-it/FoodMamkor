/**
 * MEH-2768 — /registration/[token]. Cancelling takes one explicit tap (a mail
 * scanner pre-fetching the link must not cancel anyone); an unknown token,
 * an already-cancelled sign-up and a failed cancel each get their own line.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { clientMessagesFor } from "@/lib/client-messages";
import api from "@/lib/api";
import CancelRegistrationClient from "@/app/[locale]/registration/[token]/CancelRegistrationClient";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const X = he.registration.cancel;
const INFO = { kind: "experience", item_id: "x1", title: "סדנת מחמצת", event_date: "2099-12-20", status: "registered" };

function page() {
  return render(
    <NextIntlClientProvider locale="he" messages={clientMessagesFor("registration/[token]", he)} timeZone="Asia/Jerusalem" onError={() => {}}>
      <CancelRegistrationClient token="tok_abc" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("cancel page", () => {
  it("loads the sign-up, does NOT cancel on load, cancels on the tap", async () => {
    api.get.mockResolvedValue({ data: INFO });
    api.post.mockResolvedValue({ data: { ...INFO, status: "cancelled" } });
    page();
    await waitFor(() => expect(screen.getByRole("heading").textContent).toBe("ביטול ההרשמה לסדנה \"סדנת מחמצת\""));
    expect(api.get).toHaveBeenCalledWith("/registrations/tok_abc");
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("registration-cancel-confirm"));
    await waitFor(() => expect(screen.getByTestId("registration-cancel-done").textContent).toBe(X.done));
    // The heading is the answer now, with the workshop's name under it.
    expect(screen.getByRole("heading").textContent).toBe("ההרשמה בוטלה");
    expect(screen.getByText("סדנת מחמצת")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith("/registrations/tok_abc/cancel");
    expect(screen.queryByTestId("registration-cancel-confirm")).toBeNull();
    expect(screen.getByText(X.back_experience).getAttribute("href")).toBe("/experiences/x1");
    // the layout owns the one <main> landmark
    expect(document.querySelector("main")).toBeNull();
  });

  it("a place that costs money: the page says whom to ask, as her email does", async () => {
    api.get.mockResolvedValue({ data: INFO });
    api.post.mockResolvedValue({ data: { ...INFO, status: "cancelled", refund_from: "מאפיית הגליל" } });
    page();
    fireEvent.click(await screen.findByTestId("registration-cancel-confirm"));
    expect((await screen.findByTestId("registration-refund-note")).textContent).toBe(
      "אם כבר שילמתם, הכסף עבר ישירות אל מאפיית הגליל. פנו אליהם לגבי ההחזר.",
    );
  });

  it("a free one says nothing about money", async () => {
    api.get.mockResolvedValue({ data: INFO });
    api.post.mockResolvedValue({ data: { ...INFO, status: "cancelled", refund_from: null } });
    page();
    fireEvent.click(await screen.findByTestId("registration-cancel-confirm"));
    await screen.findByTestId("registration-cancel-done");
    expect(screen.queryByTestId("registration-refund-note")).toBeNull();
  });

  it("already cancelled → «ההרשמה בוטלה», no button", async () => {
    api.get.mockResolvedValue({ data: { ...INFO, kind: "event", status: "cancelled" } });
    page();
    expect(await screen.findByTestId("registration-cancel-done")).toBeInTheDocument();
    expect(screen.queryByTestId("registration-cancel-confirm")).toBeNull();
    expect(screen.getByText(X.back_event).getAttribute("href")).toBe("/events/x1");
  });

  it("MEH-3314 waitlisted → says so, and the button leaves the waitlist", async () => {
    api.get.mockResolvedValue({ data: { ...INFO, status: "waitlisted" } });
    api.post.mockResolvedValue({ data: { ...INFO, status: "cancelled" } });
    page();
    await waitFor(() => expect(screen.getByTestId("registration-cancel-waitlisted").textContent).toBe(X.waitlisted));
    expect(screen.getByRole("heading").textContent).toBe("יציאה מרשימת ההמתנה: סדנת מחמצת");
    expect(screen.getByTestId("registration-cancel-confirm").textContent).toBe(X.confirm_waitlist);
    fireEvent.click(screen.getByTestId("registration-cancel-confirm"));
    await waitFor(() => expect(screen.getByTestId("registration-cancel-done").textContent).toBe(X.done_waitlist));
    expect(screen.queryByTestId("registration-cancel-waitlisted")).toBeNull();
  });

  it("MEH-4467 a spot was already offered → no promise of an email that was sent", async () => {
    api.get.mockResolvedValue({ data: { ...INFO, status: "waitlisted", waitlist_offered: true } });
    page();
    expect((await screen.findByTestId("registration-cancel-waitlisted")).textContent).toBe(X.waitlist_offered);
    expect(screen.getByTestId("registration-cancel-confirm").textContent).toBe(X.confirm_waitlist);
  });

  it("registered → no waitlist line", async () => {
    api.get.mockResolvedValue({ data: INFO });
    page();
    await waitFor(() => expect(screen.getByTestId("registration-cancel-confirm").textContent).toBe(X.confirm));
    expect(screen.queryByTestId("registration-cancel-waitlisted")).toBeNull();
  });

  it("an event that already took place offers no cancel", async () => {
    api.get.mockResolvedValue({ data: { ...INFO, kind: "event", event_date: "2000-01-01" } });
    page();
    expect((await screen.findByTestId("registration-cancel-past")).textContent).toBe(X.past_event);
    expect(screen.queryByTestId("registration-cancel-confirm")).toBeNull();
  });

  it.each([
    [{ is_recurring: false }, "registration-cancel-past"],
    [{ is_recurring: true }, "registration-cancel-confirm"],
  ])("a workshop dated in the past, %o → %s", async (item, testId) => {
    api.get.mockImplementation((url) =>
      Promise.resolve({ data: url.startsWith("/experiences/") ? item : { ...INFO, event_date: "2000-01-01" } }),
    );
    page();
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
  });

  it("unknown token → the not-found line", async () => {
    api.get.mockRejectedValue({ response: { status: 404 } });
    page();
    await waitFor(() => expect(screen.getByTestId("registration-cancel-missing").textContent).toBe(X.not_found));
    // Same frame as the other link pages: the line is the heading, with a way home.
    expect(screen.getByRole("heading").textContent).toBe(X.not_found);
    expect(screen.getByRole("link", { name: X.home }).getAttribute("href")).toBe("/");
  });

  it("a load that failed (not a 404) offers a retry that loads again", async () => {
    api.get.mockRejectedValueOnce({ response: { status: 500 } }).mockResolvedValueOnce({ data: INFO });
    page();
    await waitFor(() => expect(screen.getByTestId("registration-cancel-missing").textContent).toBe(X.generic));
    fireEvent.click(screen.getByTestId("registration-cancel-retry"));
    expect(await screen.findByTestId("registration-cancel-confirm")).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it("a failed cancel keeps the button and says so", async () => {
    api.get.mockResolvedValue({ data: INFO });
    api.post.mockRejectedValue(new Error("500"));
    page();
    await screen.findByTestId("registration-cancel-confirm");
    fireEvent.click(screen.getByTestId("registration-cancel-confirm"));
    expect(await screen.findByText(X.generic)).toBeInTheDocument();
    expect(screen.getByTestId("registration-cancel-confirm")).toBeInTheDocument();
  });
});
