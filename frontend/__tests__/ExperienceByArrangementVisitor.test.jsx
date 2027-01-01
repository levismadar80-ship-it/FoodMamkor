/**
 * MEH-4020 — a workshop «בתיאום מראש» as the visitor and the owner see it:
 *   1. the page: «מועד בתיאום מראש» (+ «בדרך כלל: …») instead of the date
 *      tile, and the sign-up becomes «אני רוצה להשתתף» while no date is open;
 *   2. the button by sign-up method (form / WhatsApp / phone / link);
 *   3. the list row's rail; the cancel page; the owner's «מתעניינים, עוד בלי מועד (N)»;
 *   4. no Event JSON-LD for its placeholder date.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";
import RegistrationCta from "@/components/RegistrationCta";
import RegistrationsList from "@/components/RegistrationsList";
import EventEntryRow from "@/components/EventEntryRow";
import CancelRegistrationClient from "@/app/[locale]/registration/[token]/CancelRegistrationClient";
import { toEventEntry } from "@/lib/event-entry";
import { buildExperienceJsonLd } from "@/lib/seo";

vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="minimap" /> }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => <nav /> }));
vi.mock("@/lib/israel-date", () => ({ israelToday: () => "2026-11-29" }));

const C = he.registration.cta;
const S = he.registration.signup;
const D = he.experiences.detail;
const N = he.experiences.new;
const X = he.registration.cancel;
const L = he.registration.list;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

const BASE = {
  id: "x-1",
  title: "סדנת קומבוצ'ה",
  description: "סדנה להכנת קומבוצ'ה",
  event_date: "2026-11-01", // the API's placeholder — must never show
  event_time: null,
  city: "תל אביב",
  location_type: "public",
  price_per_person: 150,
  status: "approved",
  is_active: true,
  is_recurring: true,
  by_arrangement: true,
  recurring_schedule: "שישי בבוקר",
  registration_method: "site_form",
  sessions: [],
  host: { id: "u1", name: "נועה", producer_id: "p-1", producer_slug: "kombucha", producer_name: "קומבוצ'ה של נועה", producer_phone: "050-1234567" },
};

async function page(extra = {}) {
  api.get.mockResolvedValue({ data: { ...BASE, ...extra } });
  wrap(<ExperienceDetailClient />);
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
}

beforeEach(() => vi.clearAllMocks());

describe("the experience page", () => {
  it("«מועד בתיאום מראש» + the usual days, no date tile, no «החל מ-»", async () => {
    await page();
    expect(screen.getByTestId("experience-by-arrangement").textContent).toBe(D.by_arrangement);
    expect(screen.getByTestId("experience-usual-days").textContent).toBe(D.usual_days.replace("{schedule}", "שישי בבוקר"));
    expect(screen.queryByTestId("experience-date-tile")).toBeNull();
    expect(screen.queryByTestId("experience-recurring")).toBeNull();
    expect(document.body.textContent).not.toContain("החל מ-");
  });

  it("no usual days → the arrangement line alone", async () => {
    await page({ recurring_schedule: null });
    expect(screen.getByTestId("experience-by-arrangement")).toBeInTheDocument();
    expect(screen.queryByTestId("experience-usual-days")).toBeNull();
  });

  it("no date open → «אני רוצה להשתתף» and what happens next", async () => {
    await page();
    expect(screen.getByTestId("registration-open").textContent).toBe(C.interest);
    expect(screen.getByTestId("registration-interest-note").textContent).toBe(C.interest_note);
  });

  it("a date open → the normal «הרשמה לסדנה», no interest note", async () => {
    await page({ sessions: [{ date: "2026-12-11", time: "10:00", spots_left: 8 }] });
    expect(screen.getByTestId("registration-open").textContent).toBe(C.signup_experience);
    expect(screen.queryByTestId("registration-interest-note")).toBeNull();
    // The date shown is the open date, never the placeholder (1/11).
    expect(screen.getByTestId("experience-date").textContent).toContain("11 בדצמבר");
    expect(screen.getByTestId("experience-date").textContent).toContain("10:00");
    expect(screen.queryByTestId("experience-by-arrangement")).toBeNull();
  });

  it("a one-off workshop keeps its date", async () => {
    await page({ by_arrangement: false, is_recurring: false, event_date: "2026-12-20" });
    expect(screen.getByTestId("experience-date")).toBeInTheDocument();
    expect(screen.queryByTestId("experience-by-arrangement")).toBeNull();
  });
});

describe("«אני רוצה להשתתף» by sign-up method", () => {
  const cta = (props) =>
    wrap(<RegistrationCta kind="experiences" itemId="x1" title="סדנת קומבוצ'ה" isFull={false} interest producerName="קומבוצ'ה של נועה" {...props} />);
  const fill = () => {
    fireEvent.change(document.getElementById("signup-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(document.getElementById("signup-phone"), { target: { value: "050-1112233" } });
    fireEvent.change(document.getElementById("signup-email"), { target: { value: "dana@example.com" } });
  };

  it("form: the optional party, the 180-day line, and «קיבלנו. הפרטים עברו אל {business}»", async () => {
    api.post.mockResolvedValue({ data: { status: "interested" } });
    cta({ method: "site_form", phone: "050-1234567" });
    fireEvent.click(screen.getByTestId("registration-open"));
    expect(screen.getByLabelText(S.party_size_optional)).toBeInTheDocument();
    expect(screen.getByTestId("registration-collection-notice").textContent).toContain(S.interest_privacy);
    fill();
    fireEvent.change(screen.getByLabelText(S.party_size_optional), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("registration-submit"));
    expect(await screen.findByTestId("registration-success")).toBeInTheDocument();
    expect(api.post.mock.calls[0][0]).toBe("/experiences/x1/registrations");
    expect(api.post.mock.calls[0][1].party_size).toBe(3);
    expect(screen.getByTestId("registration-success").textContent).toBe(
      S.interest_success_title + S.interest_success.replace("{name}", "קומבוצ'ה של נועה"),
    );
  });

  it("form, no business name → the bare thank-you", async () => {
    api.post.mockResolvedValue({ data: { status: "interested" } });
    cta({ method: "site_form", producerName: null });
    fireEvent.click(screen.getByTestId("registration-open"));
    fill();
    fireEvent.click(screen.getByTestId("registration-submit"));
    await waitFor(() => expect(screen.getByTestId("registration-success").textContent).toBe(S.interest_success_title + S.interest_success_bare));
  });

  it("WhatsApp: the same button, a message asking to arrange a date", () => {
    cta({ method: "whatsapp", phone: "050-1234567" });
    const a = screen.getByTestId("registration-whatsapp");
    expect(a.textContent).toBe(C.interest);
    const text = decodeURIComponent(new URL(a.getAttribute("href")).searchParams.get("text"));
    expect(text).toBe(C.interest_message.replace("{title}", "סדנת קומבוצ'ה"));
  });

  it("phone: the same button, a call", () => {
    cta({ method: "phone", phone: "04-6543210" });
    const a = screen.getByTestId("registration-phone");
    expect(a.textContent).toBe(C.interest);
    expect(a.getAttribute("href")).toBe("tel:046543210");
  });

  it("external link: the owner's link as usual", () => {
    cta({ method: "external_url", url: "https://example.com/k" });
    expect(screen.getByTestId("registration-external").getAttribute("href")).toBe("https://example.com/k");
  });
});

describe("the list row", () => {
  const t = (k) => k;
  it("a by-arrangement workshop: «בתיאום מראש» in the rail, no day number", () => {
    wrap(<EventEntryRow entry={toEventEntry(BASE, "experiences", t)} freeLabel="" />);
    expect(screen.getByTestId("event-row-by-arrangement").textContent).toBe(N.when_by_arrangement);
  });

  it("a dated workshop keeps its rail", () => {
    wrap(<EventEntryRow entry={toEventEntry({ ...BASE, by_arrangement: false }, "experiences", t)} freeLabel="" />);
    expect(screen.queryByTestId("event-row-by-arrangement")).toBeNull();
  });
});

describe("the owner's list — «מתעניינים, עוד בלי מועד»", () => {
  const row = (n, status, phone = "050-111223" + n) => ({
    id: `r${n}`, name: `אורח ${n}`, phone, email: `g${n}@example.com`, status, party_size: 1,
  });
  async function list(rows) {
    api.get.mockResolvedValue({ data: rows });
    const { container } = wrap(<RegistrationsList kind="experiences" itemId="x1" count={0} />);
    const details = container.querySelector("details");
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
  }

  it("0 interested → no block", async () => {
    await list([row(1, "registered")]);
    await waitFor(() => expect(screen.getAllByTestId("registration-row")).toHaveLength(1));
    expect(screen.queryByTestId("registrations-interested")).toBeNull();
  });

  it("1 interested → «מתעניינים, עוד בלי מועד (1)» with WhatsApp, call and email", async () => {
    await list([row(1, "interested")]);
    const block = await screen.findByTestId("registrations-interested");
    expect(block.querySelector("h4").textContent).toBe(L.interested.replace("{count}", "1"));
    expect(block.querySelector('[data-testid="registration-whatsapp"]').getAttribute("href")).toBe("https://wa.me/972501112231");
    expect(block.querySelector('a[href^="tel:"]')).not.toBeNull();
    expect(block.querySelector('a[href^="mailto:"]')).not.toBeNull();
  });

  it("many interested → one row each, apart from the sign-ups", async () => {
    await list([row(1, "interested"), row(2, "interested"), row(3, "registered")]);
    const block = await screen.findByTestId("registrations-interested");
    expect(block.querySelectorAll('[data-testid="registration-row"]')).toHaveLength(2);
    expect(block.querySelector("h4").textContent).toBe(L.interested.replace("{count}", "2"));
  });
});

describe("the cancel page of an interested sign-up", () => {
  it("no placeholder date; «הסרת הפרטים שלי» removes them", async () => {
    const info = { kind: "experience", item_id: "x1", title: "סדנת קומבוצ'ה", event_date: "2026-11-01", status: "interested" };
    api.get.mockResolvedValue({ data: info });
    api.post.mockResolvedValue({ data: { ...info, status: "cancelled" } });
    wrap(<CancelRegistrationClient token="tok" />);
    await waitFor(() => expect(screen.getByTestId("registration-cancel-when").textContent).toBe(D.by_arrangement));
    fireEvent.click(screen.getByTestId("registration-cancel-confirm"));
    expect(screen.getByTestId("registration-cancel-confirm").textContent).not.toBe(X.confirm);
    await waitFor(() => expect(screen.getByTestId("registration-cancel-done").textContent).toBe(X.done_interest));
    expect(screen.getByTestId("registration-cancel-when").textContent).toBe(D.by_arrangement);
  });
});

describe("JSON-LD", () => {
  const types = (ld) => (ld?.["@graph"] ?? []).map((n) => n["@type"]);
  it("no Event for a by-arrangement workshop (its date is a placeholder)", () => {
    expect(types(buildExperienceJsonLd(BASE, "he"))).not.toContain("Event");
  });
  it("a dated workshop still gets its Event", () => {
    expect(JSON.stringify(buildExperienceJsonLd({ ...BASE, by_arrangement: false }, "he"))).toContain('"Event');
  });
});

describe("lists that sort or bucket by date", () => {
  it("saved items: a by-arrangement workshop comes after the dated ones", async () => {
    const { splitByTime } = await import("@/app/[locale]/favorites/savedItems");
    const dated = { ...BASE, id: "d", by_arrangement: false, event_date: "2026-12-20" };
    const { upcomingExperiences } = splitByTime([], [BASE, dated], "2026-11-29");
    expect(upcomingExperiences.map((r) => r.id)).toEqual(["d", "x-1"]);
  });

  it("the calendar view puts no by-arrangement workshop on a day", async () => {
    const { default: CalendarView } = await import("@/components/CalendarView");
    const today = new Date().toISOString().slice(0, 10);
    wrap(
      <CalendarView
        kind="experiences"
        items={[{ ...BASE, event_date: today }]}
        renderItem={(it) => <span data-testid="cal-item">{it.title}</span>}
      />,
    );
    expect(screen.queryAllByTestId("cal-item")).toHaveLength(0);
  });
});
