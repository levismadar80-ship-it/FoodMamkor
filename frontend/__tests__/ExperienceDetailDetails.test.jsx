/**
 * MEH-2476 — what the host fills in ExperienceForm reaches the experience
 * page: duration, the recurring schedule, the kind of place, and the host's
 * business (a link + a WhatsApp CTA that actually reaches the host).
 * Each field: shown when set, absent when not.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";

// MEH-2559: the heart needs AuthProvider; its behaviour is SaveButton.test.jsx's.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  // The business row prefetches on intent (BusinessLink → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));

const t = he.experiences.detail;

const BASE = {
  id: "x-1",
  title: "סדנת מחמצת",
  description: "סדנה של בוקר שלם",
  event_date: "2026-11-20",
  event_time: "10:00:00",
  city: "חיפה",
  location_type: "public",
  price_per_person: 120,
  status: "approved",
  is_recurring: false,
  recurring_schedule: null,
  duration_minutes: null,
  host: { id: "u1", name: "נועה" },
};

async function renderWith(extra) {
  api.get.mockResolvedValue({ data: { ...BASE, ...extra } });
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ExperienceDetailClient />
    </NextIntlClientProvider>,
  );
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
}

// MEH-2909: the page decides past/upcoming from the Israel calendar
// (lib/event-when.js), so a hard-coded event_date expires against the real
// clock (EventDetailOrganizer went red at 00:00 on 11/11/2026). Freeze Date
// only, a few days before the fixture, so findBy* keeps its real timers.
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("MEH-2476 — experience details", () => {
  it.each([
    [45, "45 דקות"],
    [60, "שעה"],
    [90, "שעה וחצי"],
    [120, "שעתיים"],
    [150, "שעתיים וחצי"],
    [180, "3 שעות"],
    [210, "3 שעות וחצי"],
    [80, "שעה ו-20 דקות"],
  ])("duration %i min reads «%s»", async (minutes, text) => {
    await renderWith({ duration_minutes: minutes });
    expect(screen.getByTestId("experience-duration").textContent).toBe(text);
  });

  it("no duration → no duration line", async () => {
    await renderWith({});
    expect(screen.queryByTestId("experience-duration")).not.toBeInTheDocument();
  });

  it("recurring with a schedule shows the schedule, and the date as a start", async () => {
    await renderWith({ is_recurring: true, recurring_schedule: "כל יום שישי 9:00–12:00" });
    expect(screen.getByTestId("experience-recurring").textContent).toBe(
      t.recurring.replace("{schedule}", "כל יום שישי 9:00–12:00"),
    );
    expect(screen.getByTestId("experience-date").textContent).toContain("החל מ-");
  });

  it("one-off experience: no recurring line, a plain date", async () => {
    await renderWith({});
    expect(screen.queryByTestId("experience-recurring")).not.toBeInTheDocument();
    expect(screen.getByTestId("experience-date").textContent).not.toContain("החל מ-");
  });

  it("the kind of place is named next to the city", async () => {
    await renderWith({ location_type: "home" });
    expect(screen.getByTestId("experience-place").textContent).toContain(he.experiences.new.location_home);
  });

  it.each([
    ["הרצל 5, חיפה", 1],
    ["הרצל 5", 1],
  ])("MEH-4467: with the address «%s» the city is said once", async (address, times) => {
    await renderWith({ location_type: "public", address, city: "חיפה" });
    expect(screen.getByTestId("experience-place").textContent.split("חיפה").length - 1).toBe(times);
  });

  it("host with an approved business: her business is linked and WhatsApp reaches her", async () => {
    await renderWith({
      host: {
        id: "u1",
        name: "נועה",
        producer_id: "p-1",
        producer_slug: "chavat-noa",
        producer_name: "חוות נועה",
        producer_phone: "052-1234567",
      },
      // MEH-2768: the CTA follows «איך נרשמים?».
      registration_method: "whatsapp",
    });
    // MEH-2989: the host card at the end of the page is gone — the row
    // in the head is the one link to her business.
    expect(screen.queryByTestId("experience-host")).not.toBeInTheDocument();
    const link = screen.getByTestId("experience-business");
    expect(link.getAttribute("href")).toBe("/chavat-noa");
    expect(link.textContent).toContain("חוות נועה");
    expect(document.querySelectorAll('a[href="/chavat-noa"]').length).toBe(1);
    expect(screen.getByTestId("registration-whatsapp").getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/972521234567\?text=/,
    );
  });

  it("host without a business link keeps the plain name", async () => {
    await renderWith({});
    const by = screen.getByTestId("experience-business");
    expect(by.tagName).toBe("DIV");
    expect(by.textContent).toContain("נועה");
  });

  // MEH-2653: an older row stores the English key — the chip must read Hebrew.
  it.each([
    ["workshop", "סדנה"],
    ["סדנה", "סדנה"],
    ["food_tour", "סיור אוכל"],
  ])("category %s → chip «%s»", async (category, label) => {
    await renderWith({ category });
    expect(screen.getByTestId("experience-category").textContent).toBe(label);
  });

  // MEH-2675: the chip links to the list filtered by its Hebrew wire key —
  // also for an older row that stores the English key.
  it.each([
    ["סיור אוכל", "סיור אוכל"],
    ["food_tour", "סיור אוכל"],
  ])("category %s → chip links to /experiences?category=%s", async (category, key) => {
    await renderWith({ category });
    const chip = screen.getByTestId("experience-category");
    expect(chip.classList.contains("tap-area")).toBe(true);
    expect(chip.tagName).toBe("A");
    expect(chip.getAttribute("href")).toBe(`/experiences?category=${encodeURIComponent(key)}`);
  });

  it("an unknown category → no chip, never a raw key", async () => {
    await renderWith({ category: "zzz" });
    expect(screen.queryByTestId("experience-category")).not.toBeInTheDocument();
  });

  it("no category → no chip", async () => {
    await renderWith({});
    expect(screen.queryByTestId("experience-category")).not.toBeInTheDocument();
  });

  // MEH-2653: sign-up is on WhatsApp, so the count never moves — show the cap.
  it("a cap reads «עד N משתתפים», not «N מתוך N»", async () => {
    await renderWith({ max_participants: 8, spots_left: 8, participants_count: 0 });
    expect(screen.getByTestId("experience-capacity").textContent).toBe("עד 8 משתתפים");
  });

  // MEH-4467: nobody can sign up here, so no «נשארו 2 מקומות» either.
  it.each([
    ["ahead", {}, "נשארו 2 מקומות"],
    ["past", { event_date: "2026-11-10" }, "עד 8 משתתפים"],
    ["cancelled", { is_active: false }, "עד 8 משתתפים"],
  ])("two places left, workshop %s", async (_state, facts, text) => {
    await renderWith({ max_participants: 8, spots_left: 2, ...facts });
    expect(screen.getByTestId("experience-capacity").textContent).toBe(text);
  });

  it("no cap → no capacity line", async () => {
    await renderWith({ max_participants: null, spots_left: null });
    expect(screen.queryByTestId("experience-capacity")).not.toBeInTheDocument();
  });
});

describe("MEH-4423 — «מחיר בפנייה» on the workshop page", () => {
  it("on request: the price line says «מחיר בפנייה», never the free label", async () => {
    await renderWith({ price_per_person: null, price_on_request: true });
    expect(screen.getByText(he.product_price.varies)).toBeInTheDocument();
    expect(screen.queryByText(t.free)).not.toBeInTheDocument();
  });

  it("control: no price and no flag still reads free", async () => {
    await renderWith({ price_per_person: null });
    expect(screen.getByText(t.free)).toBeInTheDocument();
    expect(screen.queryByText(he.product_price.varies)).not.toBeInTheDocument();
  });
});
