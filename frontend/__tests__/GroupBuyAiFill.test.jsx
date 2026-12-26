/**
 * MEH-3751 follow-up (04/12) — «יש לכם מודעה על קבוצת הרכישה?» on the
 * group-buy create form. Closed / open × a draft with no field / one field /
 * many fields; the deadline is filled only from a day AND an hour.
 *
 * REUSES: __tests__/GroupBuyFulfillmentRequired.test.jsx (page harness) and
 * __tests__/EventFormAiFill.test.jsx (the box).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { pickDate, dateValue } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { applyGroupBuyDraft } from "@/lib/group-buy-draft";
import { timeValue } from "./helpers/time-of-day";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));
const stableUser = { id: "u1", role: "producer" };
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: stableUser, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} data-testid="gb-city" value={value || ""} onChange={(e) => onChange(e.target.value)} />,
}));

const apiMock = vi.hoisted(() => {
  const state = { fill: null };
  return {
    state,
    get: (url) =>
      Promise.resolve({
        data: url === "/producers/me/dashboard" ? { producer: { id: "p1", city: "חדרה", status: "approved" } } : [],
      }),
    post: vi.fn((url) =>
      url.startsWith("/producers/me/ai-fill/") ? Promise.resolve({ data: state.fill }) : Promise.resolve({ data: { id: "new" } }),
    ),
    patch: vi.fn(),
  };
});
vi.mock("@/lib/api", () => ({ default: apiMock }));

import ProducerGroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";

const F = he.group_buys.dashboard.form;
const POST = "שמן זית מהמסיק: 90 ש״ח לבקבוק, בקבוצה 70 ש״ח. מ-10 משתתפים, עד 40. ההרשמה עד 26.11 בשעה 20:00.";
const FULL = {
  title: "שמן זית מהמסיק",
  description: "שמן זית טרי במחיר קבוצתי.",
  product_name: "שמן זית",
  unit: "בקבוק",
  price_per_unit_regular: 90,
  price_per_unit_group: 70,
  min_participants: 10,
  max_participants: 40,
  deadline_date: "2099-11-26",
  deadline_time: "20:00",
  city: "זכרון יעקב",
  pickup_note: "איסוף מהמשק",
  delivery_note: null,
};
const EMPTY = Object.fromEntries(Object.keys(FULL).map((k) => [k, null]));

async function openForm() {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProducerGroupBuysPage />
    </NextIntlClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: he.group_buys.dashboard.empty_cta }));
}

async function fillFrom(draft) {
  apiMock.state.fill = { form: "group_buy", draft };
  fireEvent.click(screen.getByTestId("form-fill-group_buy-toggle"));
  expect(screen.getByTestId("form-fill-group_buy-text")).toBeVisible();
  fireEvent.change(screen.getByTestId("form-fill-group_buy-text"), { target: { value: POST } });
  fireEvent.click(screen.getByTestId("form-fill-group_buy-read"));
  await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith("/producers/me/ai-fill/group_buy", { text: POST }));
}

const label = (text) => /** @type {HTMLInputElement} */ (screen.getByLabelText(text, { exact: false, selector: "input,textarea" }));

beforeEach(() => {
  apiMock.state.fill = null;
  apiMock.post.mockClear();
});

describe("«יש לכם מודעה על קבוצת הרכישה?»", () => {
  it("has its title and intro in he and en", () => {
    expect(F.fill.title).toBe("יש לכם מודעה על קבוצת הרכישה?"); // BRAND §7: «קבוצת רכישה»
    expect(en.group_buys.dashboard.form.fill.title).toBe("Have a post about the group buy?");
  });

  it("is closed when the form opens", async () => {
    await openForm();
    expect(screen.getByText(F.fill.title)).toBeInTheDocument();
    expect(screen.getByText(he.events.form.fill.intro)).toBeInTheDocument(); // the event's approved line
    expect(screen.getByTestId("form-fill-group_buy-text")).not.toBeVisible();
  });

  it("fills many fields from one post, the deadline included", async () => {
    await openForm();
    await fillFrom(FULL);
    await waitFor(() => expect(label(F.title_label).value).toBe(FULL.title));
    expect(screen.getByTestId("form-fill-group_buy-text")).not.toBeVisible();
    expect(screen.getByDisplayValue(FULL.description)).toBeInTheDocument();
    for (const v of ["שמן זית", "בקבוק", "90", "70", "10", "40", "איסוף מהמשק"]) {
      expect(screen.getByDisplayValue(v), v).toBeInTheDocument();
    }
    expect(screen.getByTestId("gb-city").value).toBe("זכרון יעקב");
    const deadline = screen.getByTestId("gb-deadline");
    expect(dateValue(deadline.querySelector('button[data-value]'))).toBe("2099-11-26");
    expect(timeValue(deadline.querySelector("[data-time-value]"))).toBe("20:00");
  });

  it("fills one field and leaves what the owner typed", async () => {
    await openForm();
    fireEvent.change(label(F.title_label), { target: { value: "השם שלי" } });
    await fillFrom({ ...EMPTY, price_per_unit_group: 55 });
    expect(await screen.findByDisplayValue("55")).toBeInTheDocument();
    expect(label(F.title_label).value).toBe("השם שלי");
  });

  it("takes away «איך מקבלים» required-message once the post fills a note", async () => {
    await openForm();
    const deadline = screen.getByTestId("gb-deadline");
    pickDate(deadline.querySelector('button[data-value]'), "2099-01-01");
    fireEvent.submit(label(F.title_label).closest("form"));
    expect(await screen.findByText(F.fulfillment_required)).toBeInTheDocument();
    await fillFrom({ ...EMPTY, pickup_note: "איסוף מהמשק" });
    await waitFor(() => expect(screen.queryByText(F.fulfillment_required)).not.toBeInTheDocument());
    expect(document.getElementById("gb-pickup")).not.toHaveAttribute("aria-invalid");
  });

  it("says so when the post filled nothing", async () => {
    await openForm();
    await fillFrom(EMPTY);
    expect(await screen.findByText(he.page_fill.empty)).toBeInTheDocument();
  });
});

describe("applyGroupBuyDraft", () => {
  const form = { title: "", deadline: "2099-01-01T12:00", price_per_unit_group: "" };

  it("fills the deadline only from a day and an hour together", () => {
    expect(applyGroupBuyDraft(form, { deadline_date: "2099-11-26", deadline_time: null }).deadline).toBe("2099-01-01T12:00");
    expect(applyGroupBuyDraft(form, { deadline_date: null, deadline_time: "20:00" }).deadline).toBe("2099-01-01T12:00");
    expect(applyGroupBuyDraft(form, { deadline_date: "2099-11-26", deadline_time: "20:00" }).deadline).toBe("2099-11-26T20:00");
  });

  it("fills neither count when the minimum is above the maximum (a misread)", () => {
    const next = applyGroupBuyDraft({ min_participants: "", max_participants: "" }, { min_participants: 40, max_participants: 10 });
    expect([next.min_participants, next.max_participants]).toEqual(["", ""]);
    const ok = applyGroupBuyDraft({ min_participants: "", max_participants: "" }, { min_participants: 10, max_participants: 40 });
    expect([ok.min_participants, ok.max_participants]).toEqual(["10", "40"]);
  });

  it("turns a whole number into the string an input holds", () => {
    expect(applyGroupBuyDraft(form, { price_per_unit_group: 70 }).price_per_unit_group).toBe("70");
  });
});
