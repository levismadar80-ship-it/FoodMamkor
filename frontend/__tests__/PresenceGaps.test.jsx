// MEH-4407 (Sapir 23/12): what the presence check found missing on this device
// shows in the owner's dashboard. Cells: no check / 1 / many rows, done rows
// gone, not live yet, hidden, 90 days, and the note on the setup checklist.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderHe } from "./helpers/render-with-he";
import he from "../messages/he.json";
import PresenceGaps from "@/components/producer/PresenceGaps";
import ProfileCompletenessCard from "@/components/ProfileCompletenessCard";
import { SCORE_KEY, parseGaps, readScore, saveScore } from "@/lib/presence-saved";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), post: vi.fn() } }));

const DAY = 24 * 60 * 60 * 1000;
const T = he.dashboard.producer.presence_gaps;
const live = { status: "approved", takes_site_orders: false, reviews_count: 0 };
const rows = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

it("no check on this device: nothing", () => {
  renderHe(<PresenceGaps ordersOn producer={live} />);
  expect(screen.queryByTestId("presence-gaps")).toBeNull();
});

it("many: each gap a tool here fills, once; the checklist's own gaps are left to it", () => {
  saveScore(20, ["ordering", "maps", "details", "reviews", "products", "hours", "ai", "faq"]);
  renderHe(<PresenceGaps ordersOn producer={live} />);
  expect(rows()).toEqual([T.rows.orders, T.rows.faq, T.rows.google, T.rows.reviews]);
  expect(screen.getByTestId("presence-gaps-orders")).toHaveAttribute("href", expect.stringContaining("/producer/dashboard/orders"));
});

it("what is done since then is gone, and one row is left", () => {
  saveScore(20, ["ordering", "maps", "reviews", "faq"]);
  renderHe(<PresenceGaps ordersOn producer={{ ...live, takes_site_orders: true, reviews_count: 3, faqs: [{ id: "a", question: "?", answer: "כן" }] }} />);
  expect(rows()).toEqual([T.rows.google]);
});

it("all done: a connected Google profile closes the last row", () => {
  saveScore(20, ["maps"]);
  renderHe(<PresenceGaps ordersOn producer={{ ...live, google_place_id: "ChIJ1" }} />);
  expect(screen.queryByTestId("presence-gaps")).toBeNull();
});

it("a business that is not live yet sees only its checklist", () => {
  saveScore(20, ["ordering"]);
  renderHe(<PresenceGaps ordersOn producer={{ ...live, status: "pending" }} />);
  expect(screen.queryByTestId("presence-gaps")).toBeNull();
});

it("ordering is off on this server: no orders row", () => {
  saveScore(20, ["ordering", "maps"]);
  renderHe(<PresenceGaps producer={live} />);
  expect(rows()).toEqual([T.rows.google]);
});

it("a market organizer sees nothing", () => {
  saveScore(20, ["ordering", "maps"]);
  renderHe(<PresenceGaps ordersOn producer={{ ...live, kind: "organizer" }} />);
  expect(screen.queryByTestId("presence-gaps")).toBeNull();
});

it("«hide» drops the list and keeps the score for the next check", () => {
  saveScore(20, ["ordering"]);
  renderHe(<PresenceGaps ordersOn producer={live} />);
  fireEvent.click(screen.getByTestId("presence-gaps-hide"));
  expect(screen.queryByTestId("presence-gaps")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent(T.hidden);
  expect(screen.getByRole("status")).toHaveFocus();
  expect(readScore()).toBe(20);
});

it("counts for 90 days, and only questions the check still has", () => {
  const now = Date.UTC(2026, 11, 23, 9); // fixed: every read below passes its own «now»
  saveScore(20, ["ordering", "gone"], now);
  // eslint-disable-next-line no-restricted-syntax -- the test reads what saveScore wrote
  const raw = localStorage.getItem(SCORE_KEY);
  expect(parseGaps(raw, now + 89 * DAY)).toEqual(["ordering"]);
  expect(parseGaps(raw, now + 91 * DAY)).toEqual([]);
  expect(parseGaps(JSON.stringify({ at: now, score: 45 }), now)).toEqual([]); // kept before 23/12
});

it("the setup checklist says which missing rows the check found too", () => {
  saveScore(20, ["hours", "photos"]);
  renderHe(<ProfileCompletenessCard producer={{ status: "approved", images: [], products: [] }} />);
  expect(screen.getByTestId("completeness-check-hours")).toHaveTextContent(he.dashboard.producer.completeness.from_check);
  expect(screen.queryByTestId("completeness-check-products")).toBeNull(); // missing, but not a gap in the check
  expect(screen.queryByTestId("completeness-check-image")).toBeNull(); // the check asks about photos on Google Maps
});
