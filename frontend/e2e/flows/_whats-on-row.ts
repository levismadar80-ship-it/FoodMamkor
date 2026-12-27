import { expect, type Page } from "@playwright/test";
// @ts-expect-error TS7016 — untyped JS module
import { israelToday } from "../../lib/israel-date";
// @ts-expect-error TS7016 — untyped JS module
import { EVENT_CATEGORIES, EXPERIENCE_CATEGORIES } from "../../lib/event-categories";

/**
 * Module:   _whats-on-row
 * Purpose:  One fixed row as the browser's read of /events or /experiences.
 * Why:      «סינון» and the date chips there exist only while the list has a
 *           row for today, tomorrow or the weekend (EventsClient hasWhenChips).
 *           The backend's own rows move in and out of those days: on 22/12 a
 *           staging experience did, and a check that /experiences has no
 *           «סינון» went red with no code change (MEH-3080).
 *
 * `dated`: tomorrow (still a shortcut day if Israel's midnight passes mid-test)
 * and with a category, so the sheet draws both its groups. Otherwise the row is
 * open to arrange, with no category: nothing to filter by.
 *
 * The row replaces the ones in the server HTML, a shift the test makes and no
 * visitor sees, so a spec on the shared `page` sets loadGuard: "errors".
 */
export const WHATS_ON = ["/events", "/experiences"] as const;
export type WhatsOnRoute = (typeof WHATS_ON)[number];
export const isWhatsOn = (route: string): route is WhatsOnRoute => (WHATS_ON as readonly string[]).includes(route);
export const WHATS_ON_ROW_TITLE = "שורה לבדיקת הסינון";

/** Sets the browser's day to the nearest listed event's own and returns it, for
 *  a check that needs «סינון» on the server's own rows. The nearest seeded event
 *  is always 6 days ahead, a weekend day only when today is Sunday: on Monday
 *  28/12 six checks went red with no change in the product. */
export async function onAnEventDay(page: Page): Promise<string> {
  const res = await page.request.get("/api/events");
  expect(res.ok(), "control: the list of events answers").toBe(true);
  const days = ((await res.json()) as { event_date: string }[]).map((e) => e.event_date.slice(0, 10)).sort();
  expect(days.length, "control: an event is listed").toBeGreaterThan(0);
  await page.clock.setFixedTime(new Date(`${days[0]}T09:00:00Z`)); // late morning in Israel
  return days[0];
}

export async function answerWithOneRow(page: Page, route: WhatsOnRoute, dated: boolean, today: string = israelToday()) {
  const [y, m, d] = today.split("-").map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const category = (route === "/events" ? EVENT_CATEGORIES : EXPERIENCE_CATEGORIES)[0].key;
  await page.route(new RegExp(`/api${route}/?(?:\\?|$)`), (r) => r.fulfill({ json: [{
    id: "00000000-0000-4000-8000-000000003080", producer_id: "00000000-0000-4000-8000-000000000001",
    producer_name: "עסק לבדיקה", title: WHATS_ON_ROW_TITLE, description: "", category: dated ? category : null,
    event_date: dated ? tomorrow : null, event_time: dated ? "20:00:00" : null, by_arrangement: !dated,
    city: "חיפה", location: null, price: 0, image_url: null, is_active: true, max_participants: null,
    registered_count: 0, spots_left: null, created_at: "2026-01-01T00:00:00Z",
  }] }));
}
