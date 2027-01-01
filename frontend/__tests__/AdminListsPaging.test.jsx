// Sapir 23/12: every long admin list shows 20 rows a page. One case per
// screen, each with 25 rows from its own endpoint; then what paging must not
// break: a decision edits the whole list, and a filter goes back to page 1.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { FreshSwr } from "./helpers/fresh-swr";
import Experiences from "@/app/[locale]/admin/experiences/page";
import Recipes from "@/app/[locale]/admin/recipes/page";
import GroupBuys from "@/app/[locale]/admin/group-buys/page";
import Kashrut from "@/app/[locale]/admin/kashrut/page";
import Reports from "@/app/[locale]/admin/reports/page";
import Videos from "@/app/[locale]/admin/videos/page";
import Requests from "@/app/[locale]/admin/requests/page";
import Testimonials from "@/app/[locale]/admin/testimonials/page";
import NameChanges from "@/app/[locale]/admin/name-change-requests/page";
import Categories from "@/app/[locale]/admin/category-requests/page";
import SocialPosts from "@/app/[locale]/admin/social-posts/page";
import WhatsappFailures from "@/app/[locale]/admin/whatsapp-failures/page";
import Reviews from "@/app/[locale]/admin/reviews/page";

const apiMock = vi.hoisted(() => ({
  answers: {},
  get: vi.fn(),
  post: vi.fn(() => Promise.resolve({ data: {} })),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: { id: "admin-1", role: "admin" }, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});

const AT = "2026-12-01T10:00:00Z";
const uuid = (at) => `00000000-0000-4000-8000-${String(at).padStart(12, "0")}`;
const many = (count, make) => Array.from({ length: count }, (_, i) => make(i + 1));
const review = (at) => ({
  id: uuid(at), producer_name: `עסק ${at}`, user_name: `שם ${at}`, user_email: `u${at}@example.com`,
  stars: at > 45 ? 1 : 5, title: "", body: "טקסט", photos: [], created_at: AT,
});
const video = (at) => ({
  producer_id: uuid(at), producer_name: `עסק ${at}`, live: null, pending_at: AT,
  pending: { id: `v${at}`, plays_in_page: false, provider: "instagram", url: `https://example.com/${at}` },
});

const CASES = [
  ["reviews", Reviews, "/admin/reviews", review],
  ["experiences", Experiences, "/admin/experiences", (at) => ({ id: uuid(at), title: `עסק ${at}`, status: "pending", host: { name: "מארחת" }, event_date: AT })],
  ["recipes", Recipes, "/admin/recipes", (at) => ({ id: uuid(at), title: `עסק ${at}`, moderation_status: "FLAGGED", created_at: AT })],
  ["group buys", GroupBuys, "/admin/group-buys", (at) => ({ id: uuid(at), title: `עסק ${at}`, status: "open", price_per_unit_group: 1, price_per_unit_regular: 2, commits_count: 0, deadline: AT })],
  ["kashrut", Kashrut, "/admin/kashrut", (at) => ({ id: uuid(at), producer_name: `עסק ${at}`, badge_code: "x", created_at: AT })],
  ["reports", Reports, "/admin/reports", (at) => ({ producer_id: uuid(at), producer_name: `עסק ${at}`, report_count: 1, reports: [] })],
  ["videos", Videos, "/admin/videos/pending", video],
  ["messages", Requests, "/admin/requests", (at) => ({ ids: [uuid(at)], source: "contact", name: `עסק ${at}`, email: "", text: "", sent_at: AT })],
  ["testimonials", Testimonials, "/admin/testimonials", (at) => ({ producer_id: uuid(at), producer_name: `עסק ${at}`, items: [] })],
  ["name changes", NameChanges, "/admin/name-change-requests", (at) => ({ id: uuid(at), current_name: `עסק ${at}`, requested_name: "חדש", status: "pending", created_at: AT })],
  ["category requests", Categories, "/admin/category-requests", (at) => ({ requested_name: `עסק ${at}`, count: 1, examples: [], requests: [{ id: uuid(at), status: "pending", producer_name: "בית עסק", created_at: AT }] })],
  ["social posts", SocialPosts, "/admin/social-posts", (at) => ({ id: uuid(at), producer_id: uuid(at), producer_name: `עסק ${at}`, status: "published", image_url: "https://example.com/a.jpg", caption: "", scheduled_for: AT })],
  ["WhatsApp failures", WhatsappFailures, "/admin/whatsapp/failed", (at) => ({ id: uuid(at), to_phone: `עסק ${at}`, kind: "k", status: "failed", created_at: AT })],
];

const mount = (Page) =>
  render(
    <FreshSwr>
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <Page />
      </NextIntlClientProvider>
    </FreshSwr>,
  );
const names = () => screen.queryAllByText(/^עסק \d+$/).map((el) => el.textContent);
const goTo = (page) => fireEvent.click(screen.getByRole("button", { name: `עמוד ${page}` }));

beforeEach(() => {
  apiMock.answers = {};
  apiMock.get.mockImplementation((path) => Promise.resolve({ data: apiMock.answers[path] ?? [] }));
});

describe("admin lists: 20 rows a page", () => {
  it.each(CASES)("%s: 25 rows are 20 and then 5", async (_name, Page, path, make) => {
    apiMock.answers[path] = many(25, make);
    mount(Page);
    await waitFor(() => expect(names()).toHaveLength(20));
    goTo(2);
    expect(names()).toHaveLength(5);
  });

  it("videos: approving one drops only that one, also from the other page", async () => {
    apiMock.answers["/admin/videos/pending"] = many(25, video);
    mount(Videos);
    await waitFor(() => expect(names()).toHaveLength(20));
    expect(screen.getAllByTestId("video-checklist")).toHaveLength(1);
    fireEvent.click(screen.getAllByTestId("video-approve")[0]);
    await waitFor(() => expect(names()).not.toContain("עסק 1"));
    expect(names()).toHaveLength(20);
    goTo(2);
    expect(names()).toHaveLength(4);
  });

  it("reviews: a filter searches every page, starts at page 1, and drops the pager when few are left", async () => {
    apiMock.answers["/admin/reviews"] = many(50, review);
    mount(Reviews);
    await waitFor(() => expect(names()).toHaveLength(20));
    expect(screen.getByTestId("reviews-count")).toHaveTextContent("1–20 מתוך 50");
    goTo(3);
    expect(names()).toHaveLength(10);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "5" } });
    expect(screen.getByTestId("reviews-count")).toHaveTextContent("1–20 מתוך 45");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    expect(names()).toEqual(["עסק 46", "עסק 47", "עסק 48", "עסק 49", "עסק 50"]);
    expect(screen.getByTestId("reviews-count")).toHaveTextContent("5 מתוך 50");
    expect(screen.queryByTestId("pagination")).toBeNull();
  });
});
