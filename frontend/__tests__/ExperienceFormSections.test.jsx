/**
 * MEH-4467 — the workshop form in three parts, with what to bring and the
 * minimum of sign-ups behind one closed row. The row's states: empty × closed /
 * opened by a tap; a value or an error opens it by itself.
 *
 * REUSES: __tests__/ExperienceFormAiFill.test.jsx (harness).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import ExperienceForm from "@/components/ExperienceForm";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(), put: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/UnverifiedEmailNotice", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
}));
// The real address field, with no provider behind it.
vi.mock("@/lib/places", () => ({
  autocompleteAddresses: vi.fn(() => Promise.resolve([])),
  resolveSuggestion: vi.fn(),
  newSessionToken: vi.fn(() => "sess-test"),
}));

const T = he.experiences.new;
const EDITED = { id: "x1", title: "קיימת", city: "חיפה", event_date: "2026-12-01" };

function renderForm(props = {}) {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ExperienceForm onSuccess={() => {}} {...props} />
    </NextIntlClientProvider>,
  );
}
const toggle = () => screen.getByTestId("experience-more-toggle");
const bring = () => screen.getByLabelText(T.field_requirements);
const minimum = () => screen.getByLabelText(T.field_min_participants);

describe("workshop form, three parts (MEH-4467)", () => {
  it("names its three parts, in order", () => {
    renderForm();
    const names = screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent);
    const S = he.events.form.sections;
    // The paste-a-post box above the form is its own heading, then the parts.
    expect(names).toEqual([T.fill.title, T.sections.what, S.when_where, S.price_signup]);
  });

  it("keeps the two optional fields closed on a new workshop, and a tap opens them", () => {
    renderForm();
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(bring()).not.toBeVisible();
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(bring()).toBeVisible();
    expect(minimum()).toBeVisible();
  });

  it.each([
    ["what to bring", { requirements: "סינר" }],
    ["a minimum", { min_participants: 4 }],
  ])("opens by itself when an edited workshop has %s", (_name, extra) => {
    renderForm({ mode: "edit", initial: { ...EDITED, ...extra } });
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(bring()).toBeVisible();
  });

  it("a row that opened by itself still closes when she taps it", () => {
    renderForm({ mode: "edit", initial: { ...EDITED, requirements: "סינר" } });
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(bring()).not.toBeVisible();
  });

  it("the address field reads out the line under it", () => {
    renderForm();
    expect(screen.getByLabelText(T.field_address)).toHaveAccessibleDescription(T.field_address_hint);
  });

  it("does not fold away when she clears the value that opened it", () => {
    renderForm({ mode: "edit", initial: { ...EDITED, requirements: "סינר" } });
    fireEvent.change(bring(), { target: { value: "" } });
    expect(bring()).toBeVisible();
  });

  it("a wrong minimum is shown and focused, not hidden", async () => {
    renderForm({ mode: "edit", initial: { ...EDITED, category: "cooking", description: "שלוש שעות של לישה, קיפול ואפייה בקבוצה קטנה.", event_time: "10:00:00", duration_minutes: 180, location_type: "home", address: "הגפן 3", max_participants: 8, price_per_person: 120 } });
    fireEvent.click(toggle());
    fireEvent.change(minimum(), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: T.save_cta }));
    await waitFor(() => expect(minimum()).toHaveAttribute("aria-invalid", "true"));
    expect(minimum()).toBeVisible();
    expect(minimum()).toHaveFocus();
  });
});
