// MEH-4092: the home «איך היה אצל X?» card — 0 / 1 / many contacts × open / closed.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderHe as render } from "./helpers/render-with-he";
import { contractRow, uuidFor } from "./helpers/contract-row";
import { ProducerDetailSchema } from "@/lib/schemas";
import { recordContact, pickReviewNudge } from "@/lib/contact-history";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, prefetch: _p, ...props }) => <a href={href} {...props}>{children}</a>,
  useRouter: () => ({ prefetch: () => {} }),
}));

import { clearSavedCart, saveCart } from "@/lib/order-cart-saved";
import HomeReviewNudge from "@/app/[locale]/home/HomeReviewNudge";

const DAY = 24 * 60 * 60 * 1000;
const producer = (name, slug) =>
  contractRow(ProducerDetailSchema, { id: uuidFor(name), name, slug, status: "approved" });

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
});

describe("HomeReviewNudge", () => {
  it("0 contacts: renders nothing and makes no request", () => {
    const { container } = render(<HomeReviewNudge />);
    expect(container.querySelector('[data-testid="home-review-nudge"]')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it("1 contact 3 days ago: asks about it and links to its reviews", async () => {
    const p = producer("מאפיית הגבעה", "maafiyat-hagiva");
    recordContact(p.id, Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: p });
    render(<HomeReviewNudge />);
    expect(await screen.findByRole("region", { name: "איך היה אצל מאפיית הגבעה?" })).toBeTruthy();
    expect(get).toHaveBeenCalledWith(`/producers/${p.id}`);
    const cta = screen.getByTestId("home-review-nudge-write");
    expect(cta.getAttribute("href")).toContain("maafiyat-hagiva");
    expect(cta.getAttribute("href")).toContain("#reviews");
  });

  it("many contacts: asks about the newest eligible one only", async () => {
    const a = producer("עסק א", "esek-a");
    const b = producer("עסק ב", "esek-b");
    recordContact(a.id, Date.now() - 9 * DAY);
    recordContact(b.id, Date.now() - 4 * DAY);
    get.mockImplementation((url) => Promise.resolve({ data: url.endsWith(b.id) ? b : a }));
    render(<HomeReviewNudge />);
    expect(await screen.findByText("איך היה אצל עסק ב?")).toBeTruthy();
    expect(screen.queryByText("איך היה אצל עסק א?")).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("an open cart at that business: not asked now, and asked once the cart is gone", async () => {
    const p = producer("עסק ו", "esek-v");
    recordContact(p.id, Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: p });
    saveCart(p.id, { [uuidFor("לחם")]: 1 });
    const { unmount } = render(<HomeReviewNudge />);
    expect(get).not.toHaveBeenCalled();
    unmount();
    clearSavedCart(p.id);
    render(<HomeReviewNudge />);
    expect(await screen.findByText("איך היה אצל עסק ו?")).toBeTruthy();
  });

  it("closed by «לא עכשיו»: the card goes and that business is not asked again", async () => {
    const p = producer("עסק ג", "esek-g");
    recordContact(p.id, Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: p });
    render(<HomeReviewNudge />);
    const later = await screen.findByTestId("home-review-nudge-later");
    expect(later).toHaveTextContent("לא עכשיו");
    fireEvent.click(later);
    await waitFor(() => expect(screen.queryByTestId("home-review-nudge")).toBeNull());
    expect(pickReviewNudge()).toBeNull();
  });

  it("closed by the CTA: that business is not asked again", async () => {
    const p = producer("עסק ד", "esek-d");
    recordContact(p.id, Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: p });
    render(<HomeReviewNudge />);
    fireEvent.click(await screen.findByTestId("home-review-nudge-write"));
    expect(pickReviewNudge()).toBeNull();
  });

  it("a payload that fails the schema: renders nothing", async () => {
    recordContact(uuidFor("bad"), Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: { id: 7 } });
    const { container } = render(<HomeReviewNudge />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.querySelector('[data-testid="home-review-nudge"]')).toBeNull();
  });

  it("a dismissed card stays closed on the next visit", async () => {
    const p = producer("עסק ה", "esek-h");
    recordContact(p.id, Date.now() - 3 * DAY);
    get.mockResolvedValue({ data: p });
    const first = render(<HomeReviewNudge />);
    fireEvent.click(await screen.findByTestId("home-review-nudge-later"));
    first.unmount();
    render(<HomeReviewNudge />);
    expect(get).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("home-review-nudge")).toBeNull();
  });

  it("the business can't be read: renders nothing", async () => {
    recordContact(uuidFor("gone"), Date.now() - 3 * DAY);
    get.mockRejectedValue(new Error("404"));
    const { container } = render(<HomeReviewNudge />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="home-review-nudge"]')).toBeNull();
  });
});
