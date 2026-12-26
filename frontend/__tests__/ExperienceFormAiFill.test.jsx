/**
 * MEH-3751 follow-up (04/12) — «יש לכם מודעה על הסדנה או החוויה?» on the experience
 * form. The box is a matrix: closed / open × a draft with no field / one
 * field / many fields; plus not offered on edit or to an admin.
 *
 * REUSES: __tests__/EventFormAiFill.test.jsx (same box, same draft rule) and
 * __tests__/ExperienceFormRequiredFields.test.jsx (ExperienceForm harness).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { dateValue } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import ExperienceForm from "@/components/ExperienceForm";
import { applyExperienceDraft } from "@/lib/experience-draft";
import { timeValue } from "./helpers/time-of-day";

// Config shape, not behaviour: the field map is the backend's and nothing in
// the frontend runs it, so its keys are read as data (testing.md MEH-3531).
const MAP = JSON.parse(
  readFileSync(resolve(__dirname, "../../backend/app/data/form_maps/experience.json"), "utf8"),
);
const KEYS = MAP.fields.filter((f) => f.ai).map((f) => f.key);
const T = he.experiences.new;
const PF = he.page_fill;
const POST = "סדנת לחם מחמצת ביום שישי 27.11 בשעה 9:00, 3 שעות, זכרון יעקב. 180 ש״ח, עד 8 משתתפים.";

const apiMock = vi.hoisted(() => {
  const state = { fill: null, fillError: null };
  return {
    state,
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn((url) => {
      if (url.includes("/ai-fill/")) {
        return state.fillError ? Promise.reject(state.fillError) : Promise.resolve({ data: state.fill });
      }
      return new Promise(() => {});
    }),
    put: vi.fn(),
  };
});
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/components/UnverifiedEmailNotice", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/CitySearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("@/components/AddressSearch", () => ({
  default: ({ id, value, onChange }) => <input id={id} value={value || ""} onChange={(e) => onChange(e.target.value)} />,
}));

const EMPTY = Object.fromEntries(KEYS.map((k) => [k, null]));
const FULL = {
  title: "סדנת לחם מחמצת",
  description: "אופים יחד לחם מחמצת מההתחלה.",
  category: "בישול",
  event_date: "2026-11-27",
  event_time: "09:00",
  duration_minutes: 180,
  city: "זכרון יעקב",
  address: "רחוב הזית 4",
  price_per_person: 180,
  max_participants: 8,
  requirements: "להביא סינר",
};

function renderForm(props = {}) {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ExperienceForm onSuccess={() => {}} {...props} />
    </NextIntlClientProvider>,
  );
}

const field = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id));

async function fillFrom(draft) {
  apiMock.state.fill = { form: "experience", draft };
  fireEvent.click(screen.getByTestId("form-fill-experience-toggle"));
  expect(screen.getByTestId("form-fill-experience-text")).toBeVisible(); // open
  fireEvent.change(screen.getByTestId("form-fill-experience-text"), { target: { value: POST } });
  fireEvent.click(screen.getByTestId("form-fill-experience-read"));
  await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith("/producers/me/ai-fill/experience", { text: POST }));
}

beforeEach(() => {
  apiMock.state.fill = null;
  apiMock.state.fillError = null;
  apiMock.post.mockClear();
});

describe("«יש לכם מודעה על הסדנה או החוויה?»", () => {
  it("has its title and intro in he and en", () => {
    expect(T.fill.title).toBe("יש לכם מודעה על הסדנה או החוויה?");
    expect(en.experiences.new.fill.title).toBe("Have a post about the experience?");
  });

  it("is closed when a new experience opens", () => {
    renderForm();
    expect(screen.getByText(T.fill.title)).toBeInTheDocument();
    // MEH-4467: closed, the box says one short line; the full one comes with the box.
    expect(screen.getByText(he.events.form.fill.short)).toBeInTheDocument();
    expect(screen.queryByText(he.events.form.fill.intro)).not.toBeInTheDocument();
    expect(screen.getByTestId("form-fill-experience-text")).not.toBeVisible();
  });

  it("says the full line once it is open (MEH-4467)", () => {
    renderForm();
    fireEvent.click(screen.getByTestId("form-fill-experience-toggle"));
    expect(screen.getByText(he.events.form.fill.intro)).toBeInTheDocument();
  });

  it("is not offered when editing", () => {
    renderForm({ mode: "edit", initial: { id: "x1", title: "קיימת", city: "חיפה", event_date: "2026-12-01" } });
    expect(screen.queryByTestId("form-fill-experience")).not.toBeInTheDocument();
  });

  it("reads through the admin route when an admin creates for a business", async () => {
    renderForm({ adminProducerId: "p1" });
    apiMock.state.fill = { form: "experience", draft: { ...EMPTY, title: "סדנה מהפוסט" } };
    fireEvent.click(screen.getByTestId("form-fill-experience-toggle"));
    fireEvent.change(screen.getByTestId("form-fill-experience-text"), { target: { value: POST } });
    fireEvent.click(screen.getByTestId("form-fill-experience-read"));
    await waitFor(() => expect(field("experience-title").value).toBe("סדנה מהפוסט"));
    expect(apiMock.post).toHaveBeenCalledWith("/admin/producers/p1/ai-fill/experience", { text: POST });
    expect(apiMock.post).not.toHaveBeenCalledWith("/producers/me/ai-fill/experience", expect.anything());
  });

  it("fills many fields from one post and closes again", async () => {
    renderForm();
    await fillFrom(FULL);
    await waitFor(() => expect(field("experience-title").value).toBe(FULL.title));
    expect(screen.getByTestId("form-fill-experience-text")).not.toBeVisible();
    expect(field("experience-description").value).toBe(FULL.description);
    expect(field("experience-category").value).toBe("בישול");
    expect(dateValue(field("experience-date"))).toBe("2026-11-27");
    expect(timeValue(screen.getAllByLabelText(T.field_time)[0].closest("[data-time-value]"))).toBe("09:00");
    expect(field("experience-duration").value).toBe("180");
    expect(field("experience-city").value).toBe("זכרון יעקב");
    expect(field("experience-address").value).toBe("רחוב הזית 4");
    expect(field("experience-price").value).toBe("180");
    expect(field("experience-max-participants").value).toBe("8");
    expect(field("experience-requirements").value).toBe("להביא סינר");
  });

  it("fills one field and leaves what the owner typed", async () => {
    renderForm();
    fireEvent.change(field("experience-title"), { target: { value: "השם שלי" } });
    await fillFrom({ ...EMPTY, price_per_person: 120 });
    await waitFor(() => expect(field("experience-price").value).toBe("120"));
    expect(field("experience-title").value).toBe("השם שלי");
  });

  it("clears the errors of the fields it filled, and only those", async () => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: T.submit_cta }));
    await waitFor(() => expect(field("experience-title")).toHaveAttribute("aria-invalid", "true"));
    expect(field("experience-description")).toHaveAttribute("aria-invalid", "true");
    await fillFrom({ ...EMPTY, title: "סדנת לחם מחמצת" });
    await waitFor(() => expect(field("experience-title").value).toBe("סדנת לחם מחמצת"));
    expect(field("experience-title")).not.toHaveAttribute("aria-invalid", "true");
    expect(field("experience-description")).toHaveAttribute("aria-invalid", "true");
  });

  it("says so when the post filled nothing, and keeps the text", async () => {
    renderForm();
    await fillFrom(EMPTY);
    expect(await screen.findByText(PF.empty)).toBeInTheDocument();
    expect(screen.getByTestId("form-fill-experience-text")).toHaveValue(POST);
  });

  it("shows the failure and leaves the form as it was", async () => {
    const detail = "לא הצלחנו לקרוא את הטקסט כרגע. אפשר למלא את הפרטים ידנית.";
    apiMock.state.fillError = { response: { status: 503, data: { detail } } };
    renderForm();
    await fillFrom(FULL);
    expect(await screen.findByText(detail)).toBeInTheDocument();
    expect(field("experience-title").value).toBe("");
  });
});

describe("applyExperienceDraft", () => {
  const form = { title: "", category: "", location_type: "", address: "רחוב הגפן 1", city: "חיפה", lat: 32.8, lng: 35 };

  it("drops a category off the list, never picks the location type, and clears a replaced pin", () => {
    const next = applyExperienceDraft(form, { category: "שוק", address: "רחוב הזית 4", location_type: "home" });
    expect(next.category).toBe("");
    expect(next.location_type).toBe("");
    expect(next.address).toBe("רחוב הזית 4");
    expect([next.lat, next.lng]).toEqual([null, null]);
  });

  it("keeps the pin when the draft does not touch the place", () => {
    const next = applyExperienceDraft(form, { title: "סדנה", max_participants: 6 });
    expect([next.title, next.max_participants]).toEqual(["סדנה", "6"]);
    expect([next.lat, next.lng]).toEqual([32.8, 35]);
  });

  it("unticks «מחיר בפנייה» when the draft states a price, and only then (MEH-4423)", () => {
    const ticked = { ...form, price_on_request: true, price_per_person: "" };
    expect(applyExperienceDraft(ticked, { price_per_person: 120 })).toMatchObject({
      price_per_person: "120",
      price_on_request: false,
    });
    expect(applyExperienceDraft(ticked, { title: "סדנה" }).price_on_request).toBe(true);
  });
});
