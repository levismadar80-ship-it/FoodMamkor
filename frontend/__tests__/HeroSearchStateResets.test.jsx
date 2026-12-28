import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import HeroSearch from "@/components/HeroSearch";
import api from "@/lib/api";
import he from "../messages/he.json";

// MEH-4467: two state resets moved from effects into render. Each test was
// shown red with its reset line removed.
vi.mock("next-intl", async () => {
  const he = (await import("../messages/he.json")).default;
  const lookup = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), he);
  return {
    useTranslations: (ns) => {
      const fn = (key) => lookup(`${ns}.${key}`) ?? `${ns}.${key}`;
      fn.rich = fn;
      return fn;
    },
    useLocale: () => "he",
  };
});

const push = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push, prefetch: vi.fn() }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const MANY = {
  producers: [1, 2, 3, 4, 5].map((n) => ({ id: n, name: `לחם ${n}`, slug: `p${n}`, city: "חיפה", image: null })),
  products: [],
  categories: [],
  cities: [],
};
const TWO = {
  producers: [
    { id: 8, name: "לבן הכפר", slug: "p8", city: "חיפה", image: null },
    { id: 9, name: "לבן העמק", slug: "p9", city: "חיפה", image: null },
  ],
  products: [],
  categories: [],
  cities: [],
};

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

function setViewport({ desktop }) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes("min-width: 768px") ? desktop : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

async function change(input, value) {
  await act(async () => {
    fireEvent.change(input, { target: { value } });
  });
}
async function settle() {
  await act(async () => {
    vi.advanceTimersByTime(500);
    await Promise.resolve();
  });
}

describe("HeroSearch state resets (MEH-4467)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setViewport({ desktop: true });
    api.get.mockImplementation((url, opts) =>
      Promise.resolve({ data: url === "/search" ? (opts.params.q === "לח" ? MANY : TWO) : [] }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("dropping under two characters forgets the old rows, so a new query never shows them", async () => {
    render(<HeroSearch placeholder="חיפוש" srLabel="חיפוש" />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.focus(input);
    });
    await change(input, "לח");
    await settle();
    expect(screen.getByText("ם 1", { exact: false })).toBeInTheDocument();

    await change(input, "ל");
    await change(input, "לב");
    // Before the new answer arrives, none of the old query's rows show.
    expect(screen.queryByText("ם 1", { exact: false })).not.toBeInTheDocument();
  });

  it("the loading rows wait under «לחפש», so that row stays put when the answer lands", async () => {
    render(<HeroSearch placeholder="חיפוש" srLabel="חיפוש" />);
    const input = screen.getByRole("combobox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "לח" } });
    // Above it, they pushed the row 188px down and it jumped back up (the E2E
    // load guard measured a layout shift of 0.125 on a phone, MEH-4821).
    const row = screen.getByTestId("hero-search-query");
    const loading = screen.getByText(he.search.hero.loading);
    expect(row.compareDocumentPosition(loading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await settle();
    expect(screen.queryByText(he.search.hero.loading)).not.toBeInTheDocument();
  });

  it("a shorter query result clears the old active option and ArrowDown starts at the first row", async () => {
    render(<HeroSearch placeholder="חיפוש" srLabel="חיפוש" />);
    const input = screen.getByRole("combobox");
    await act(async () => {
      fireEvent.focus(input);
    });
    await change(input, "לח");
    await settle();
    const down = async () => {
      await act(async () => {
        fireEvent.keyDown(input, { key: "ArrowDown" });
      });
    };
    const options = () => screen.getAllByRole("option");
    for (let i = 0; i < 4; i += 1) await down();
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[3].id);

    // Even a key press during debounce must not select the previous query's rows.
    // Only the row that searches the typed words is there to land on.
    await change(input, "לבן");
    expect(input.getAttribute("aria-activedescendant")).toBeNull();
    await down();
    expect(options()).toHaveLength(1);
    expect(options()[0]).toContainElement(screen.getByTestId("hero-search-query"));
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id);
    await settle();
    expect(options()).toHaveLength(3);
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id);
  });
});
