/**
 * «More from this business» on the group buy's page (MEH-4467), and the read
 * behind it on every offer's page: none, one, many, a failed read, and an
 * answer that belongs to another business.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import useMoreFromBusiness from "@/lib/use-more-from-business";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/group-buys/gb-1",
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: null, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, vals) => {
    const full = ns ? `${ns}.${key}` : key;
    return vals ? `${full}:${JSON.stringify(vals)}` : full;
  },
}));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/CardHeart", () => ({ default: () => null }));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית שקד",
  title: "מארז לחמים",
  product_name: "לחם",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  min_participants: 5,
  max_participants: null,
  commits_count: 1,
  price_per_unit_regular: "100.00",
  price_per_unit_group: "80.00",
  fulfillment_note: "איסוף מחדרה",
  user_committed: false,
  user_commit: null,
};
const group = (n) => ({ ...GB, id: `gb-${n}`, title: `קבוצה ${n}` });
const business = (over) =>
  contractRow(GetProducerProducersProducerIdGetResponse, { id: uuidFor("p-1"), name: GB.producer_name, ...over });

const answers = vi.hoisted(() => ({ groups: [] }));
const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a), post: vi.fn(), delete: vi.fn() } }));

beforeEach(() => {
  answers.groups = [];
  get.mockReset();
  get.mockImplementation((url) => {
    if (url === "/group-buys/gb-1") return Promise.resolve({ data: GB });
    if (url === "/group-buys") return answers.groups instanceof Error ? Promise.reject(answers.groups) : Promise.resolve({ data: answers.groups });
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
});

async function open(over = {}) {
  render(<GroupBuyDetailClient id="gb-1" initialGroupBuy={GB} initialProducer={business(over)} />);
  await act(async () => { await Promise.resolve(); });
}

describe("the group buy's page", () => {
  it.each([
    ["none", []],
    ["only this group", [group(1)]],
    ["a failed read", new Error("500")],
  ])("%s: no heading and no list", async (_name, groups) => {
    answers.groups = groups;
    await open();
    expect(get).toHaveBeenCalledWith("/group-buys", { params: { producer_id: "p-1" } });
    expect(screen.queryByTestId("group-buy-more")).toBeNull();
  });

  it("one other group: a heading with the business's name and its row", async () => {
    answers.groups = [group(1), group(2)];
    await open();
    const more = await screen.findByTestId("group-buy-more");
    expect(within(more).getByText(`group_buys.detail.more_from:${JSON.stringify({ name: GB.producer_name })}`)).toBeTruthy();
    expect(within(more).getAllByRole("listitem")).toHaveLength(1);
    expect(within(more).getByRole("link").getAttribute("href")).toBe("/group-buys/gb-2");
  });

  it("many: the first three", async () => {
    answers.groups = [1, 2, 3, 4, 5].map(group);
    await open();
    const more = await screen.findByTestId("group-buy-more");
    expect(within(more).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/group-buys/gb-2", "/group-buys/gb-3", "/group-buys/gb-4"]);
  });

  it.each([
    [0, null, null],
    [2, 5, "group-buy-business-review-count"],
    [12, 4.6, "group-buy-business-rating"],
  ])("%i reviews beside the business's name", async (reviews_count, avg_rating, testId) => {
    await open({ reviews_count, avg_rating });
    const row = screen.getByTestId("group-buy-business");
    for (const id of ["group-buy-business-review-count", "group-buy-business-rating"]) {
      expect(Boolean(within(row).queryByTestId(id)), id).toBe(id === testId);
    }
  });
});

describe("the read", () => {
  it("asks nothing until the business is known", () => {
    const read = vi.fn();
    const { result } = renderHook(() => useMoreFromBusiness(undefined, "a", read));
    expect(result.current).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it("never shows one business's list on another's page", async () => {
    let answerLate = (_list) => {};
    const read = vi.fn((id) => (id === "b1" ? Promise.resolve([{ id: "x" }]) : new Promise((resolve) => { answerLate = resolve; })));
    const { result, rerender } = renderHook(({ id }) => useMoreFromBusiness(id, "own", read), { initialProps: { id: "b1" } });
    await waitFor(() => expect(result.current).toEqual([{ id: "x" }]));
    rerender({ id: "b2" });
    expect(result.current).toEqual([]);
    await act(async () => answerLate([{ id: "y" }, { id: "own" }]));
    expect(result.current).toEqual([{ id: "y" }]);
  });
});
