/**
 * MEH-4605 (finding 7) — «אירועים חוזרים» got one title and description.
 *
 * «האירוע חוזר כל שבוע» (MEH-4082, backend/app/routers/events.py
 * `_repeat_dates`) saves a separate event per week with the same title and
 * text. Each week is its own page (/events/<id>), and generateMetadata built
 * the title from `event.title` and the description from `event.description`
 * alone — so every week had the same <title> and meta description.
 *
 * Cells: two weeks of one repeat (title, description and share title differ,
 * each carries its own date) · a week with no text of its own (the fallback
 * still differs by date) · a long text (the dated description stays ≤ 160) ·
 * a time on the event (the description carries it; two events on one day).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const serverFetch = vi.fn();

vi.mock("@sentry/nextjs", () => ({ captureMessage: () => {}, captureException: () => {} }));
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => serverFetch(...a) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key) => (key === "description_fallback" ? "אירועים קולינריים אצל בתי עסק מקומיים." : key),
}));
vi.mock("@/app/[locale]/events/[id]/EventDetailClient", () => ({ default: () => null }));

const ok = (body) => ({ ok: true, status: 200, json: async () => body });

const WEEK = {
  producer_id: "11111111-1111-1111-1111-111111111111",
  title: "שוק איכרים בחווה",
  description: "ירקות מהשדה, גבינות ולחם מהתנור.",
  price: 0,
};
const FIRST = { ...WEEK, id: "aaaaaaaa-0000-0000-0000-000000000001", event_date: "2026-12-18" };
const SECOND = { ...WEEK, id: "aaaaaaaa-0000-0000-0000-000000000002", event_date: "2026-12-25" };

async function metaFor(event, locale = "he") {
  serverFetch.mockResolvedValueOnce(ok(event));
  const { generateMetadata } = await import("@/app/[locale]/events/[id]/page");
  return generateMetadata({ params: Promise.resolve({ id: event.id, locale }) });
}

beforeEach(() => serverFetch.mockReset());

describe("MEH-4605 — each week of a weekly event has its own title and description", () => {
  it("two weeks of one repeat: title, description and share title differ by date", async () => {
    const a = await metaFor(FIRST);
    const b = await metaFor(SECOND);
    expect(a.title).not.toBe(b.title);
    expect(a.description).not.toBe(b.description);
    expect(a.twitter.title).not.toBe(b.twitter.title);
    // The date reads as the event row does (format-date «long»).
    expect(a.title).toBe("שוק איכרים בחווה · יום שישי, 18 בדצמבר");
    expect(b.title).toBe("שוק איכרים בחווה · יום שישי, 25 בדצמבר");
    expect(a.description).toBe("יום שישי, 18 בדצמבר · ירקות מהשדה, גבינות ולחם מהתנור.");
    expect(a.twitter.title).toBe("שוק איכרים בחווה · יום שישי, 18 בדצמבר | מהמקור");
  });

  it("English page: the date is in English", async () => {
    const a = await metaFor(FIRST, "en");
    expect(a.title).toBe("שוק איכרים בחווה · Friday, December 18");
  });

  it("no text of its own: the fallback sentence still differs by date", async () => {
    const a = await metaFor({ ...FIRST, description: null });
    const b = await metaFor({ ...SECOND, description: null });
    expect(a.description).toBe("יום שישי, 18 בדצמבר · אירועים קולינריים אצל בתי עסק מקומיים.");
    expect(a.description).not.toBe(b.description);
  });

  it("a long text: the dated description is still cut to 160 on a word", async () => {
    const long = "ירקות עונתיים מהשדה שלנו ".repeat(20);
    const a = await metaFor({ ...FIRST, description: long });
    expect(a.description.startsWith("יום שישי, 18 בדצמבר · ירקות")).toBe(true);
    expect(a.description.length).toBeLessThanOrEqual(160);
    expect(a.description.endsWith("...")).toBe(true);
  });

  it("a time on the event: the description carries it", async () => {
    const a = await metaFor({ ...FIRST, event_time: "09:30:00", end_time: "13:00:00" });
    expect(a.description).toBe("יום שישי, 18 בדצמבר, 09:30–13:00 · ירקות מהשדה, גבינות ולחם מהתנור.");
    // The title keeps the date only.
    expect(a.title).toBe("שוק איכרים בחווה · יום שישי, 18 בדצמבר");
  });
});
