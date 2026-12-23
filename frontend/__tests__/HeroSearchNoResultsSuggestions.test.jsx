import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { SWRConfig } from "swr";
import api from "@/lib/api";
import HeroSearch from "@/components/HeroSearch";
import he from "@/messages/he.json";

// Sapir 22/12: a home search that finds nothing offers categories and up to
// three businesses, not only «try something else».
vi.mock("next-intl", async () => {
  const messages = (await import("../messages/he.json")).default;
  const at = (path) => path.split(".").reduce((o, k) => o?.[k], messages);
  return {
    useTranslations: (ns) => {
      const full = (k) => (ns ? `${ns}.${k}` : k);
      const fn = (k) => at(full(k)) ?? full(k);
      fn.rich = fn;
      fn.has = (k) => at(full(k)) !== undefined;
      return fn;
    },
    useLocale: () => "he",
  };
});
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, prefetch: vi.fn() }) }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, prefetch: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- test stand-in for next-intl's Link
    <a href={href} {...rest}>{children}</a>
  ),
}));

const business = (n) => ({ id: `b${n}`, name: `משק ${n}`, slug: `farm${n}`, city: "חיפה", images: [] });
const CATEGORIES = [{ id: 1, name: "לחמים", slug: "bread" }, { id: 2, name: "דגים", slug: "fish" }];
/** @type {Record<string, any>} */
let answers;
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const HEAD = he.search.hero.no_results_businesses;
const asked = () => vi.mocked(api.get).mock.calls.map((c) => c[0]).filter((u) => u.startsWith("/producers"));

async function search(q) {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <HeroSearch placeholder="חיפוש" srLabel="חיפוש" />
    </SWRConfig>,
  );
  const input = screen.getByRole("combobox");
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: q } });
  return input;
}

describe("a home search that finds nothing", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockClear();
    answers = {
      "/search": { producers: [], categories: [], cities: [] },
      "/categories": CATEGORIES,
      "/producers?limit=3": [business(1), business(2), business(3), business(4)],
    };
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation((url) =>
      url in answers ? Promise.resolve({ data: answers[url] }) : Promise.reject(new Error(url)),
    );
  });

  it("many: the categories, then three businesses, each opening its own page", async () => {
    await search("קינואה");
    const group = await screen.findByRole("group", { name: HEAD });
    expect(within(group).getAllByRole("option")).toHaveLength(3);
    const categories = screen.getByRole("group", { name: he.search.hero.section_categories });
    expect(within(categories).getAllByRole("option")).toHaveLength(2);
    for (const row of within(categories).getAllByRole("option")) expect(row.innerHTML).toContain("<svg");
    fireEvent.mouseDown(within(group).getByText("משק 2"));
    expect(push).toHaveBeenCalledWith("/farm2");
  });

  it("the arrow keys reach the offers, and Enter alone still searches the typed words", async () => {
    const input = await search("קינואה");
    await screen.findByRole("group", { name: HEAD });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[0].getAttribute("aria-selected")).toBe("true");
    for (let i = 0; i < 2; i++) fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenLastCalledWith("/farm1");
  });

  it("Enter with nothing picked searches the typed words", async () => {
    const input = await search("קינואה");
    await screen.findByRole("group", { name: HEAD });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenLastCalledWith(`/producers?q=${encodeURIComponent("קינואה")}`);
  });

  it("one business: one row", async () => {
    answers["/producers?limit=3"] = [business(1)];
    await search("קינואה");
    expect(within(await screen.findByRole("group", { name: HEAD })).getAllByRole("option")).toHaveLength(1);
  });

  it("no businesses, or a failed read: no empty heading, and the way to the full list stays", async () => {
    delete answers["/producers?limit=3"];
    await search("קינואה");
    await vi.waitFor(() => expect(asked()).toHaveLength(1));
    expect(await screen.findByRole("link", { name: he.search.hero.no_results_cta })).toBeTruthy();
    expect(screen.queryByRole("group", { name: HEAD })).toBeNull();
  });

  it("a search that finds something offers nothing extra and asks for nothing extra", async () => {
    answers["/search"] = { producers: [business(9)], categories: [], cities: [] };
    await search("משק");
    expect(await screen.findByRole("option")).toBeTruthy();
    expect(screen.queryByRole("group", { name: HEAD })).toBeNull();
    expect(asked()).toEqual([]);
  });
});
