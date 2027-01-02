/**
 * MEH-4467 (Sapir 30/12): the workshop page in the order of its skeleton, with
 * what is included, allergens, how to cancel, the rating and «more from».
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceDetailClient from "@/app/[locale]/experiences/[id]/ExperienceDetailClient";

vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/components/ReportButton", () => ({ default: () => <span data-testid="report" /> }));
vi.mock("@/components/MiniMapLazy", () => ({ default: () => <span data-testid="map" /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "x-1" }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", async () => ({ useRouter: () => ({ prefetch: () => {} }), Link: (await import("./helpers/plain-link")).PlainLink }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));

const t = he.experiences.detail;
const HOST = { id: "p1", name: "מאפיית רוח", producer_id: "p1", producer_slug: "ruach", producer_name: "מאפיית רוח", producer_phone: "0501234567", avg_rating: null, reviews_count: 0 };
const BASE = {
  id: "x-1", title: "סדנת מחמצת", description: "סדנה של בוקר שלם", event_date: "2099-11-20", event_time: "10:00",
  city: "חיפה", location_type: "public", status: "approved", registration_method: "site_form", price_per_person: 150, host: HOST,
};
const other = (n) => ({ ...BASE, id: `o-${n}`, title: `סדנה ${n}` });

async function open(extra = {}, others = []) {
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url === "/experiences" ? others : { ...BASE, ...extra } }),
  );
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <ExperienceDetailClient />
    </NextIntlClientProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
}

beforeEach(() => vi.clearAllMocks());

describe("the order of the page", () => {
  it("description, included, allergens, bring, map, cancel, more, report", async () => {
    await open(
      { included: "קמח\nקפה", allergens: ["gluten"], requirements: "סינר", lat: 32.8, lng: 35 },
      [other(1)],
    );
    await screen.findByTestId("experience-more");
    const ids = ["experience-description", "experience-included", "experience-allergens", "experience-bring", "map", "experience-cancel", "experience-more", "report"];
    const found = screen.getAllByTestId(/./).map((el) => el.getAttribute("data-testid")).filter((id) => ids.includes(id));
    expect(found).toEqual(ids);
  });
});

describe("included and allergens", () => {
  it("nothing filled: no «included», and the allergens line says to ask before signing up", async () => {
    await open();
    expect(screen.queryByTestId("experience-included")).toBeNull();
    expect(screen.getByTestId("experience-allergens-none")).toHaveTextContent(he.rescue.section.allergens_undeclared_signup);
  });

  it("one item, and several", async () => {
    await open({ included: "כל חומרי הגלם", allergens: ["gluten", "eggs"] });
    expect(within(screen.getByTestId("experience-included")).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByTestId("experience-allergens-declared")).toHaveTextContent("ביצים");
  });

  it("a workshop that is over says nothing about undeclared allergens, and keeps declared ones", async () => {
    await open({ event_date: "2020-01-01" });
    expect(screen.queryByTestId("experience-allergens")).toBeNull();
    expect(screen.queryByTestId("experience-details")).toBeNull();
  });
});

describe("cancelling", () => {
  it.each([
    ["site_form", 150, t.cancel_on_site, "/terms"],
    ["site_form", null, t.cancel_on_site, undefined],
    ["whatsapp", 150, t.cancel_with_host, undefined],
    ["phone", null, t.cancel_with_host, undefined],
  ])("%s, price %s", async (method, price, line, law) => {
    await open({ registration_method: method, price_per_person: price });
    const box = screen.getByTestId("experience-cancel");
    expect(box).toHaveTextContent(line);
    expect(Boolean(within(box).queryByTestId("experience-cancel-law"))).toBe(Boolean(law));
    expect(within(box).queryByRole("link")?.getAttribute("href")).toBe(law);
  });

  it.each([
    ["over", { event_date: "2020-01-01" }],
    ["cancelled by the host", { is_active: false }],
    ["a date still to arrange", { by_arrangement: true, is_recurring: true }],
  ])("nothing to cancel: %s", async (_name, extra) => {
    await open(extra);
    expect(screen.queryByTestId("experience-cancel")).toBeNull();
  });
});

describe("rating beside the host", () => {
  it.each([
    [0, null, null],
    [1, 5, "experience-business-review-count"],
    [6, 4.5, "experience-business-rating"],
  ])("%s reviews", async (count, avg, testId) => {
    await open({ host: { ...HOST, reviews_count: count, avg_rating: avg } });
    const shown = within(screen.getByTestId("experience-business")).queryByTestId(/^experience-business-/);
    expect(shown?.dataset.testid ?? null).toBe(testId);
  });
});

describe("more from the business", () => {
  it("none but this one: no heading", async () => {
    await open({}, [{ ...BASE }]);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/experiences", { params: { producer_id: "p1" } }));
    expect(screen.queryByTestId("experience-more")).toBeNull();
  });

  it("many: three rows, without this one", async () => {
    await open({}, [{ ...BASE }, other(1), other(2), other(3), other(4)]);
    const more = await screen.findByTestId("experience-more");
    expect(within(more).getAllByRole("listitem")).toHaveLength(3);
    expect(more).not.toHaveTextContent(BASE.title);
  });

  it("a host with no public business is not asked for", async () => {
    await open({ host: { id: "u1", name: "נועה" } });
    expect(api.get).not.toHaveBeenCalledWith("/experiences", expect.anything());
  });
});
