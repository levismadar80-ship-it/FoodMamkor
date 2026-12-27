/**
 * MEH-2544 — group buys lead with the business's photo (Groupon), a discount
 * badge, and "how many more" progress (Pinduoduo / Kickstarter).
 * Cells — card: photo / no photo / photo fails · discount >0 / 0 · open with
 * N missing / funded. Page: the join card renders ONCE (one quantity field)
 * at every width; photo / no photo.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import api from "@/lib/api";
import GroupBuysClient from "@/app/[locale]/group-buys/GroupBuysClient";
import GroupBuyDetailClient from "@/app/[locale]/group-buys/[id]/GroupBuyDetailClient";
import { groupBuyDiscountPct } from "@/lib/group-buy-progress";
import { FreshSwr } from "./helpers/fresh-swr";

vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => {
  // MEH-4182: ReportButton reads useOptionalAuth.
  const mod = (() => ({ useAuth: () => ({ user: null, loading: false }) }))();
  return { ...mod, useOptionalAuth: mod.useOptionalAuth ?? mod.useAuth };
});
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (ns) => (key, v) => `${ns}.${key}${v ? ` ${Object.values(v).join(" ")}` : ""}`,
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, onError }) => <img src={src} alt={alt} data-testid="gb-img" onError={onError} />,
}));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u, IMAGE_RATIOS: {} }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "1 בינואר 2099", formatDate: () => "1 בינואר 2099" }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
// MEH-2859: /group-buys now renders the shared hub tab row. It is not this
// file's subject (and it owns a router + its own supply gates), so it is
// stubbed here; its behaviour is __tests__/ListingHubTabs.test.jsx.
vi.mock("@/components/ListingHubTabs", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const GB = {
  id: "gb-1",
  producer_id: "p-1",
  producer_name: "מאפיית רוח השדה",
  producer_image_url: "https://res.cloudinary.com/x/bread.jpg",
  title: "שק קמח כוסמין",
  product_name: "קמח כוסמין",
  status: "open",
  deadline: "2099-01-01T00:00:00Z",
  city: "זכרון יעקב",
  fulfillment_note: "איסוף מהמאפייה",
  min_participants: 5,
  max_participants: 20,
  commits_count: 2,
  price_per_unit_regular: "18.00",
  price_per_unit_group: "13.00",
  user_committed: false,
  user_commit: null,
};

beforeEach(() => vi.clearAllMocks());

it("removes only a redundant offer-type prefix from a listing card", () => {
  api.get.mockResolvedValue({ data: [] });
  render(<GroupBuysClient initialItems={[{ ...GB, title: "קבוצת רכישה: שק קמח כוסמין" }]} />);
  expect(screen.getByRole("heading", { name: "שק קמח כוסמין" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "קבוצת רכישה: שק קמח כוסמין" })).not.toBeInTheDocument();
});

describe("groupBuyDiscountPct", () => {
  it("rounds the saving", () => expect(groupBuyDiscountPct("18.00", "13.00")).toBe(28));
  it("is 0 when there is no real saving or no regular price", () => {
    expect(groupBuyDiscountPct("10", "10")).toBe(0);
    expect(groupBuyDiscountPct("0", "5")).toBe(0);
    expect(groupBuyDiscountPct(null, "5")).toBe(0);
  });
});

describe("group-buy card", () => {
  const renderList = async (items) => {
    api.get.mockResolvedValue({ data: items });
    render(<GroupBuysClient />, { wrapper: FreshSwr });
    return screen.findAllByTestId("group-buy-card");
  };

  it("is one link to the group, with the business photo and the discount badge", async () => {
    const [card] = await renderList([GB]);
    expect(card.getAttribute("href")).toBe("/group-buys/gb-1");
    expect(screen.getByTestId("group-buy-card-image").style.backgroundImage).toContain(GB.producer_image_url);
    expect(screen.getByTestId("group-buy-discount").textContent).toBe("-28%");
  });

  it("no photo → the cart tile; a photo that fails → the cart tile", async () => {
    // The photo is a CSS background; useImageLoads asks the browser for it first.
    const made = [];
    vi.stubGlobal("Image", class { constructor() { made.push(this); } });
    await renderList([{ ...GB, producer_image_url: null }, { ...GB, id: "gb-2" }]);
    expect(screen.getAllByTestId("group-buy-image-missing")).toHaveLength(1);
    act(() => made.forEach((image) => image.onerror?.()));
    expect(screen.getAllByTestId("group-buy-image-missing")).toHaveLength(2);
    vi.unstubAllGlobals();
  });

  it("each row carries the heart of its business, outside the link", async () => {
    const [row] = await renderList([GB]);
    const heart = screen.getByTestId("card-heart");
    expect(heart.getAttribute("aria-label")).toContain(GB.producer_name);
    expect(row.contains(heart)).toBe(false);
  });

  it("no saving → no badge", async () => {
    await renderList([{ ...GB, price_per_unit_group: "18.00" }]);
    expect(screen.queryByTestId("group-buy-discount")).toBeNull();
  });

  it("open says how many are missing; funded states the count", async () => {
    await renderList([
      GB,
      { ...GB, id: "gb-2", status: "funded", commits_count: 5 },
      { ...GB, id: "gb-3", status: "funded", commits_count: 6 },
    ]);
    const lines = screen.getAllByTestId("group-buy-progress-line").map((n) => n.textContent);
    expect(lines[0]).toBe("group_buys.detail.remaining_to_open 3");
    expect(lines[1]).toBe("group_buys.card.progress_joined 5"); // MEH-3588: at the minimum too
    // MEH-3289: past the minimum the group keeps filling — the count alone.
    expect(lines[2]).toBe("group_buys.card.progress_joined 6");
  });
});

describe("group-buy page", () => {
  it("renders the join card once — one quantity field, one «שתפו», no WhatsApp link, no -% pill", async () => {
    api.get.mockResolvedValue({ data: GB });
    const { container } = render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1, name: "שק קמח כוסמין" }); // MEH-2857: the title is also the last breadcrumb crumb
    expect(screen.getAllByRole("spinbutton")).toHaveLength(1);
    // MEH-2827 PR 7: the generic share replaces the WhatsApp-only link, and
    // the saving lives in the price tiles, not in a pill on the photo.
    expect(screen.getAllByTestId("group-buy-share")).toHaveLength(1);
    expect(container.querySelector('a[href*="wa.me"]')).toBeNull();
    expect(screen.queryByTestId("group-buy-discount")).toBeNull();
  });

  // MEH-3588: the box stays while the group can be joined (funded too), and
  // gained a «keeps filling past the goal» line.
  it("open → «איך זה עובד» with the group's minimum; funded → the box stays, without the unlock line", async () => {
    api.get.mockResolvedValue({ data: GB });
    const { unmount } = render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1, name: "שק קמח כוסמין" }); // MEH-2857: the title is also the last breadcrumb crumb
    const how = screen.getByTestId("group-buy-how");
    expect(how.querySelectorAll("li")).toHaveLength(4);
    expect(how.textContent).toContain(`group_buys.detail.how_unlock ${GB.min_participants}`);
    unmount();
    api.get.mockResolvedValue({ data: { ...GB, status: "funded" } });
    render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1, name: "שק קמח כוסמין" }); // MEH-2857: the title is also the last breadcrumb crumb
    const funded = screen.getByTestId("group-buy-how");
    expect(funded.textContent).toContain("group_buys.detail.how_funded_price");
    expect(funded.textContent).not.toContain("group_buys.detail.how_unlock");
  });

  it("funded → the on-dark seed burst opens inside the funded banner (MEH-2833); no canvas", async () => {
    api.get.mockResolvedValue({ data: { ...GB, status: "funded" } });
    const { container } = render(<GroupBuyDetailClient id="gb-1" />);
    const banner = await screen.findByTestId("group-buy-funded");
    const burst = banner.querySelector('[data-testid="seed-burst"]');
    expect(burst).not.toBeNull();
    expect(burst.getAttribute("data-variant")).toBe("dark");
    // the headline follows the burst, never under it
    expect(burst.nextElementSibling.textContent).toBe("group_buys.detail.funded_title");
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("no business photo → no block over the title", async () => {
    api.get.mockResolvedValue({ data: { ...GB, producer_image_url: null } });
    render(<GroupBuyDetailClient id="gb-1" />);
    await screen.findByRole("heading", { level: 1, name: "שק קמח כוסמין" }); // MEH-2857: the title is also the last breadcrumb crumb
    expect(screen.queryByTestId("group-buy-hero")).toBeNull();
    expect(screen.queryByTestId("group-buy-image-missing")).toBeNull();
  });
});
