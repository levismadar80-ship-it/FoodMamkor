/**
 * MEH-2827 PR 7 (boards FinalGroupBuyFlow + FinalGroupBuyLarge, Sapir 08/11).
 *
 * Business page: a SMALL card that is one link with nothing clickable inside;
 * progress in seeds (≤ 10 participants) or a 5-segment bar (> 10); funded fills
 * it; 4 group buys → 2 shown + «הצגת כל קבוצות הרכישה» → 4; 3 → all three.
 * Group-buy page: two price tiles with their labels, the same mark, «שתפו»,
 * no wa.me link, no -% pill on the photo.
 *
 * next-intl reads the REAL he.json, so a label assertion fails if the label
 * stops rendering instead of matching a key that would be there either way.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next-intl", async () => {
  // The real ICU formatter over the real he.json, so plural strings
  // («עוד הצטרפות אחת» / «עוד # הצטרפויות») render as users see them.
  const actual = await vi.importActual("next-intl");
  const he = (await import("../messages/he.json")).default;
  const make = (ns) => {
    const t = actual.createTranslator({
      locale: "he",
      messages: he,
      namespace: ns,
      onError: () => {},
      getMessageFallback: ({ namespace, key }) => `${namespace}.${key}`,
    });
    const fn = (key, vals) => t(key, vals);
    fn.rich = (key, vals) => t.rich(key, vals);
    fn.raw = (key) => t.raw(key);
    return fn;
  };
  return { useTranslations: make, useLocale: () => "he", useFormatter: () => ({ dateTime: () => "" }) };
});

vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, prefetch, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({ useAuth: () => ({ user: null, loading: false }) }))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, onError }) => <img src={src} alt={alt} data-testid="gb-img" onError={onError} />,
}));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u, IMAGE_RATIOS: {} }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "20 בנובמבר 2099", formatDate: () => "20 בנובמבר 2099" }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a), post: vi.fn(), delete: vi.fn() } }));

import { showToast } from "@/lib/toast";
import ProducerActivities from "@/app/[locale]/producer/[id]/components/ProducerActivities";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית השדה",
  producer_image_url: "https://res.cloudinary.com/x/bread.jpg",
  title: "מארז לחמי מחמצת",
  product_name: "מארז 3 לחמים",
  unit: "מארז",
  status: "open",
  deadline: "2099-11-20T00:00:00Z",
  city: "זכרון יעקב",
  min_participants: 3,
  max_participants: 20,
  commits_count: 1,
  price_per_unit_regular: "90.00",
  price_per_unit_group: "70.00",
  user_committed: false,
  user_commit: null,
};

function answerList(list) {
  get.mockImplementation((url) => Promise.resolve({ data: url.startsWith("/group-buys") ? list : [] }));
}

beforeEach(() => {
  get.mockReset();
});

describe("business page — the small card", () => {
  it("is ONE link to the group page with nothing clickable inside", async () => {
    answerList([GB]);
    render(<ProducerActivities producerId="p-1" />);
    const card = await screen.findByTestId("producer-group-buy-row");
    expect(card.tagName).toBe("A");
    expect(card.getAttribute("href")).toBe("/group-buys/gb-1");
    expect(card.querySelectorAll("a, button")).toHaveLength(0);
    expect(card.textContent).toContain("חיסכון של 22% במחיר קבוצתי");
    expect(card.textContent).toContain("עוד שתי הצטרפויות עד המחיר הקבוצתי");
    expect(card.textContent).not.toContain("-22%");
  });

  it("≤ 10 participants: one seed per seat, the joined ones filled in the logo order", async () => {
    answerList([GB]);
    render(<ProducerActivities producerId="p-1" />);
    const seeds = await screen.findByTestId("gb-progress-seeds");
    expect(seeds.getAttribute("role")).toBe("img");
    expect(seeds.getAttribute("aria-label")).toBe("1 מתוך 3 הצטרפו");
    const svgs = seeds.querySelectorAll("svg");
    expect(svgs).toHaveLength(3);
    expect([...svgs].map((s) => s.dataset.filled)).toEqual(["true", "false", "false"]);
    expect(svgs[0].querySelector("path").getAttribute("fill")).toBe("#2E6853");
    expect(screen.queryByTestId("gb-progress-bar")).toBeNull();
  });

  it("> 10 participants: five segments, each a fifth of the target, the current one partly filled", async () => {
    answerList([{ ...GB, min_participants: 25, commits_count: 14 }]);
    render(<ProducerActivities producerId="p-1" />);
    const bar = await screen.findByTestId("gb-progress-bar");
    const fills = [...bar.querySelectorAll("[data-fill]")].map((n) => Number(n.dataset.fill));
    expect(fills).toEqual([100, 100, 80, 0, 0]);
    expect(screen.queryByTestId("gb-progress-seeds")).toBeNull();
  });

  it("boundary: 10 seats are seeds, 11 are the bar", async () => {
    answerList([{ ...GB, min_participants: 10, commits_count: 4 }, { ...GB, id: "gb-2", min_participants: 11, commits_count: 4 }]);
    render(<ProducerActivities producerId="p-1" />);
    await waitFor(() => expect(screen.getAllByTestId("producer-group-buy-row")).toHaveLength(2));
    const [ten, eleven] = screen.getAllByTestId("producer-group-buy-row");
    expect(ten.querySelectorAll('[data-testid="gb-progress-seeds"] svg')).toHaveLength(10);
    expect(eleven.querySelector('[data-testid="gb-progress-bar"]')).not.toBeNull();
  });

  it("funded: every seed filled and the strip says the price opened", async () => {
    answerList([{ ...GB, status: "funded", commits_count: 3 }]);
    render(<ProducerActivities producerId="p-1" />);
    const seeds = await screen.findByTestId("gb-progress-seeds");
    expect([...seeds.querySelectorAll("svg")].every((s) => s.dataset.filled === "true")).toBe(true);
    expect(screen.getByTestId("group-buy-progress-line").textContent).toBe("המחיר הקבוצתי בתוקף");
  });

  // MEH-4467: the card kept counting days for a group nobody can join.
  it.each([
    ["full of people", { max_participants: 3, commits_count: 3, status: "funded" }, "הקבוצה מלאה"],
    ["no units left, below the minimum", { units_left: 0 }, "הקבוצה מלאה"],
    ["stopped by the business", { joins_closed: true }, "ההצטרפות סגורה"],
    ["stopped and full: stopped wins, as on its page", { joins_closed: true, units_left: 0 }, "ההצטרפות סגורה"],
  ])("%s: says so instead of the days, and asks for nobody", async (_name, over, said) => {
    answerList([{ ...GB, ...over }]);
    render(<ProducerActivities producerId="p-1" />);
    const text = (await screen.findByTestId("producer-group-buy-row")).textContent;
    expect(text).toContain(said);
    expect(text).not.toMatch(/נותר/);
    expect(text).not.toContain("עד המחיר הקבוצתי");
  });

  it("open: the days, and neither line", async () => {
    answerList([GB]);
    render(<ProducerActivities producerId="p-1" />);
    const text = (await screen.findByTestId("producer-group-buy-row")).textContent;
    expect(text).toMatch(/נותרו [\d,]+ ימים/);
    expect(text).not.toMatch(/מלאה|סגורה/);
  });

  it("4 group buys → 2 cards and «הצגת כל 4 קבוצות הרכישה» → all 4; 3 → all, no button", async () => {
    answerList([GB, { ...GB, id: "gb-2" }, { ...GB, id: "gb-3" }, { ...GB, id: "gb-4" }]);
    const { unmount } = render(<ProducerActivities producerId="p-1" />);
    await waitFor(() => expect(screen.getAllByTestId("producer-group-buy-row")).toHaveLength(2));
    const more = screen.getByTestId("group-buys-show-all");
    expect(more.textContent).toBe("הצגת כל 4 קבוצות הרכישה");
    fireEvent.click(more);
    expect(screen.getAllByTestId("producer-group-buy-row")).toHaveLength(4);
    expect(screen.queryByTestId("group-buys-show-all")).toBeNull();
    unmount();
    answerList([GB, { ...GB, id: "gb-2" }, { ...GB, id: "gb-3" }]);
    render(<ProducerActivities producerId="p-1" />);
    await waitFor(() => expect(screen.getAllByTestId("producer-group-buy-row")).toHaveLength(3));
    expect(screen.queryByTestId("group-buys-show-all")).toBeNull();
  });
});

describe("group-buy page — the join card", () => {
  async function renderPage(gb = GB) {
    get.mockResolvedValue({ data: gb });
    const utils = render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByTestId("group-buy-join-card");
    return utils;
  }

  it("two price tiles, each with its label; the saving under them", async () => {
    await renderPage();
    const group = screen.getByTestId("group-buy-price-group");
    const regular = screen.getByTestId("group-buy-price-regular");
    expect(group.textContent).toContain("מחיר קבוצתי");
    expect(group.textContent).toContain("70");
    expect(regular.textContent).toContain("מחיר רגיל");
    expect(regular.textContent).toContain("90");
    expect(screen.getByTestId("group-buy-join-card").textContent).toContain("חיסכון של 22% במחיר קבוצתי");
  });

  it("the same progress mark as the card: seeds ≤ 10, the 5-segment bar > 10", async () => {
    const { unmount } = await renderPage();
    expect(screen.getByTestId("group-buy-progress").querySelector('[data-testid="gb-progress-seeds"]')).not.toBeNull();
    unmount();
    await renderPage({ ...GB, min_participants: 25, commits_count: 14 });
    const bar = screen.getByTestId("group-buy-progress").querySelector('[data-testid="gb-progress-bar"]');
    expect([...bar.querySelectorAll("[data-fill]")].map((n) => Number(n.dataset.fill))).toEqual([100, 100, 80, 0, 0]);
  });

  it("«שתפו» opens the share sheet with the text minus its URL line, and the URL only as url", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    const { container } = await renderPage();
    const btn = screen.getByTestId("group-buy-share");
    expect(btn.textContent).toBe("שתפו");
    expect(container.querySelector('a[href*="wa.me"]')).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const payload = share.mock.calls[0][0];
    expect(payload.url).toBe(`${window.location.origin}${window.location.pathname}`);
    expect(payload.text).not.toMatch(/https?:\/\//);
    expect(payload.text).toContain("מארז לחמי מחמצת");
  });

  it("up to 5 seats sit beside the count; 6–10 stack under it, shrinking to fit", async () => {
    const { unmount } = await renderPage();
    const box = screen.getByTestId("group-buy-progress");
    expect(box.firstElementChild.className).toContain("justify-between");
    unmount();
    await renderPage({ ...GB, min_participants: 10, commits_count: 4 });
    const seeds = screen.getByTestId("group-buy-progress").querySelector('[data-testid="gb-progress-seeds"]');
    expect(seeds.className).toContain("w-full");
    expect(seeds.querySelectorAll("svg")).toHaveLength(10);
    expect(seeds.querySelector("svg").getAttribute("class")).toContain("max-w-[30px]");
  });

  it("target reached but not yet funded: no «עוד 0», the count stays", async () => {
    await renderPage({ ...GB, commits_count: 3 });
    const box = screen.getByTestId("group-buy-progress");
    expect(box.textContent).not.toContain("עוד 0");
    expect(box.textContent).toContain("3 הצטרפו"); // MEH-3588: the count alone at the goal
    expect(box.textContent).not.toContain("3 מתוך 3");
  });

  describe("«שתפו» fallbacks", () => {
    const clip = (impl) => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(impl) } });
    beforeEach(() => {
      showToast.success.mockClear();
      showToast.error.mockClear();
    });

    it("no share sheet → copies the page URL and says so", async () => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      clip(() => Promise.resolve());
      await renderPage();
      fireEvent.click(screen.getByTestId("group-buy-share"));
      await waitFor(() => expect(showToast.success).toHaveBeenCalledTimes(1));
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}${window.location.pathname}`);
      expect(showToast.error).not.toHaveBeenCalled();
    });

    it("no share sheet and the clipboard refuses → the copy-failed toast", async () => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      clip(() => Promise.reject(new Error("denied")));
      await renderPage();
      fireEvent.click(screen.getByTestId("group-buy-share"));
      await waitFor(() => expect(showToast.error).toHaveBeenCalledTimes(1));
      expect(showToast.success).not.toHaveBeenCalled();
    });

    it("the sheet fails (not a cancel) → falls back to copying", async () => {
      const err = Object.assign(new Error("no"), { name: "NotAllowedError" });
      Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn(() => Promise.reject(err)) });
      clip(() => Promise.resolve());
      await renderPage();
      fireEvent.click(screen.getByTestId("group-buy-share"));
      await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1));
    });

    it("the reader cancels the sheet → nothing else happens", async () => {
      const err = Object.assign(new Error("cancel"), { name: "AbortError" });
      const share = vi.fn(() => Promise.reject(err));
      Object.defineProperty(navigator, "share", { configurable: true, value: share });
      clip(() => Promise.resolve());
      await renderPage();
      fireEvent.click(screen.getByTestId("group-buy-share"));
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r, 0));
      expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
      expect(showToast.success).not.toHaveBeenCalled();
      expect(showToast.error).not.toHaveBeenCalled();
    });
  });

  it("0 joined: every seed empty and «עוד 3 הצטרפויות עד המחיר הקבוצתי»", async () => {
    await renderPage({ ...GB, commits_count: 0 });
    const box = screen.getByTestId("group-buy-progress");
    expect(box.textContent).toContain("עוד 3 הצטרפויות עד המחיר הקבוצתי");
    expect(box.textContent).toContain("0 מתוך 3 הצטרפו");
  });

  it("expired: no «עוד N» line, the count stays", async () => {
    await renderPage({ ...GB, deadline: "2000-01-01T00:00:00Z" });
    const box = screen.getByTestId("group-buy-progress");
    expect(box.textContent).not.toContain("עד המחיר הקבוצתי");
    expect(box.textContent).toContain("1 מתוך 3 הצטרפו");
  });

  it("no -% pill on the photo", async () => {
    await renderPage();
    expect(screen.getByTestId("group-buy-cover")).toBeTruthy();
    expect(screen.queryByTestId("group-buy-discount")).toBeNull();
  });
});
