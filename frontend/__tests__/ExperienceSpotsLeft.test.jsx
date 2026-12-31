/**
 * MEH-2663 — the host reports sign-ups from her dashboard; the experience page
 * names the spots only when few are left, and a full one offers a waitlist.
 * Cells: no cap · plenty (4+) · few (2–3) · last (1) · full (0) · past + full.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";

vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ROUTER,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ROUTER,
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({ useAuth: () => ({ user: { id: "u1", role: "producer" }, loading: false }) }))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));

import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";
import ManageExperiencesPage from "@/app/[locale]/producer/dashboard/experiences/page";

const M = he.dashboard.producer.manage_experiences;
const BASE = {
  id: "x-1", title: "סדנת מחמצת", description: "סדנה של בוקר שלם", event_date: "2099-11-20",
  city: "חיפה", location_type: "public", status: "approved", is_active: true, max_participants: 8,
  // MEH-2768: the CTA follows registration_method; WhatsApp needs a mobile.
  registration_method: "whatsapp",
  host: { id: "u1", name: "נועה", producer_id: "p1", producer_name: "מאפיית נועה", producer_phone: "050-1234567" },
};
const C = he.registration.cta;
// Any sign-up / waitlist control the CTA block can render.
const anyCta = () => document.querySelector('[data-testid^="registration-"]');

function intl(ui) {
  return render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);
}
async function page(extra) {
  api.get.mockResolvedValue({ data: { ...BASE, ...extra } });
  intl(<ExperienceDetailClient />);
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
}

beforeEach(() => vi.clearAllMocks());

describe("experience page — spots", () => {
  it.each([
    [8, "עד 8 משתתפים"],
    [4, "עד 8 משתתפים"],
    [3, "נשארו 3 מקומות"],
    [2, "נשארו 2 מקומות"],
    [1, "נשאר מקום אחרון"],
    // Full is said once, above the sign-up button.
    [0, "עד 8 משתתפים"],
  ])("spots_left %i → «%s»", async (spots, text) => {
    await page({ spots_left: spots, participants_count: 8 - spots });
    expect(screen.getByTestId("experience-capacity").textContent).toBe(text);
  });

  it("no cap → no capacity line, sign-up CTA", async () => {
    await page({ max_participants: null, spots_left: null });
    expect(screen.queryByTestId("experience-capacity")).not.toBeInTheDocument();
    expect(screen.getByTestId("registration-whatsapp").textContent).toBe(C.whatsapp);
  });

  it("spots left → the sign-up CTA and message", async () => {
    await page({ spots_left: 2 });
    const cta = screen.getByTestId("registration-whatsapp");
    expect(cta.textContent).toBe(C.whatsapp);
    expect(cta.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972501234567\?/);
    expect(decodeURIComponent(cta.getAttribute("href"))).toContain("אני רוצה להירשם");
  });

  it("full → the waitlist CTA with the waitlist message", async () => {
    await page({ spots_left: 0, participants_count: 8 });
    const cta = screen.getByTestId("registration-waitlist");
    expect(cta.textContent).toBe("לרשימת ההמתנה בוואטסאפ"); // MEH-2837 PR 2
    expect(decodeURIComponent(cta.getAttribute("href"))).toContain('היי, אשמח להיכנס לרשימת ההמתנה של "סדנת מחמצת"');
  });

  it("host-cancelled → no sign-up or waitlist CTA", async () => {
    await page({ is_active: false, spots_left: 0 });
    expect(anyCta()).toBeNull();
  });

  it("past and full → no CTA at all", async () => {
    await page({ event_date: "2020-01-01", spots_left: 0 });
    expect(anyCta()).toBeNull();
  });
});

describe("dashboard — «כמה כבר נרשמו»", () => {
  async function dash(rows) {
    api.get.mockResolvedValue({ data: rows });
    intl(<ManageExperiencesPage />);
    expect(await screen.findByText(rows[0].title)).toBeInTheDocument();
  }

  it("approved + cap → field with hint; saves a bare participants_count", async () => {
    await dash([{ ...BASE, participants_count: 2 }]);
    const field = screen.getByLabelText(M.signed_up_label);
    expect(field.value).toBe("2");
    expect(screen.getByText(M.signed_up_hint)).toBeInTheDocument();
    api.put.mockResolvedValue({ data: { ...BASE, participants_count: 6, spots_left: 2 } });
    fireEvent.change(field, { target: { value: "6" } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/experiences/x-1", { participants_count: 6 }));
  });

  // MEH-4467 persona walkthrough: a cancelled workshop read «מאושרת» and
  // «מבוטל» side by side. Cancelled is the one status that matters to her.
  it("a cancelled workshop shows one badge, «מבוטל»", async () => {
    await dash([{ ...BASE, is_active: false }]);
    expect(screen.getByText(M.badge_inactive)).toBeInTheDocument();
    expect(screen.queryByText(M.status_approved)).toBeNull();
  });

  it("a number above the cap is clamped to the cap", async () => {
    await dash([{ ...BASE, participants_count: 0 }]);
    api.put.mockResolvedValue({ data: { ...BASE, participants_count: 8, spots_left: 0 } });
    const field = screen.getByLabelText(M.signed_up_label);
    fireEvent.change(field, { target: { value: "12" } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/experiences/x-1", { participants_count: 8 }));
  });

  it("unchanged value → no request", async () => {
    await dash([{ ...BASE, participants_count: 3 }]);
    fireEvent.blur(screen.getByLabelText(M.signed_up_label));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("a stored tally above today's ceiling is not lowered by focus + leave", async () => {
    // 6 counted by hand, then 4 signed up on the site: ceiling 8 - 4 = 4.
    await dash([{ ...BASE, registration_method: "whatsapp", participants_count: 6, registered_count: 4 }]);
    fireEvent.blur(screen.getByLabelText(he.registration.list.offline_label));
    expect(api.put).not.toHaveBeenCalled();
  });

  it("after a switch away from the site form, earlier sign-ups stay listed", async () => {
    await dash([{ ...BASE, registration_method: "whatsapp", participants_count: 0, registered_count: 3 }]);
    expect(screen.getByText(he.registration.list.summary.replace("{count}", "3"))).toBeInTheDocument();
  });

  it("MEH-4821 after a switch, whoever waits for a date stays listed", async () => {
    await dash([{ ...BASE, registration_method: "whatsapp", participants_count: 0, registered_count: 0, waiting_count: 1, signup_rows: 1 }]);
    expect(screen.getByText(he.registration.list.summary_waiting.replace("{count}", "1"))).toBeInTheDocument();
  });

  it("no site sign-ups and another method → no list", async () => {
    await dash([{ ...BASE, registration_method: "whatsapp", participants_count: 0, registered_count: 0 }]);
    expect(screen.queryByText(/נרשמו באתר/)).not.toBeInTheDocument();
  });

  // MEH-4451: the rule is the same on every row, so it is said once.
  it("many rows with a field → the hint is rendered once, and every field points at it", async () => {
    await dash([
      { ...BASE, id: "x-1", title: "סדנה א" },
      { ...BASE, id: "x-2", title: "סדנה ב" },
      { ...BASE, id: "x-3", title: "סדנה ג" },
    ]);
    expect(screen.getAllByText(M.signed_up_hint)).toHaveLength(1);
    const fields = screen.getAllByLabelText(M.signed_up_label);
    expect(fields).toHaveLength(3);
    const hintId = screen.getByTestId("experience-signup-hint").id;
    for (const f of fields) expect(f.getAttribute("aria-describedby")).toBe(hintId);
  });

  it("rows without a field → no hint at all", async () => {
    await dash([{ ...BASE, status: "pending" }, { ...BASE, id: "x-2", title: "סדנה ב", max_participants: null }]);
    expect(screen.queryByText(M.signed_up_hint)).not.toBeInTheDocument();
  });

  it.each([
    ["no cap", { max_participants: null }],
    ["pending", { status: "pending" }],
    ["past", { event_date: "2020-01-01" }],
  ])("%s → no field", async (_label, extra) => {
    await dash([{ ...BASE, ...extra }]);
    expect(screen.queryByTestId("experience-signup-count")).not.toBeInTheDocument();
  });
});
