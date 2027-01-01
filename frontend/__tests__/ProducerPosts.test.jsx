/**
 * MEH-4569 — «עדכונים מבית העסק» on a business page. Real he.json copy.
 *
 * Cells: none (nothing renders) · one / many, each closed (one row with the
 * newest line) and open (every update) · opened by the follower alert's link · a photo
 * renders beside its text · ProducerDetailSchema keeps `posts`.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { ProducerDetailSchema } from "@/lib/schemas";

vi.mock("@/components/ImageWithFallback", () => ({
  default: ({ src }) => <img src={src} alt="" data-testid="post-image" />,
}));

import ProducerPosts from "@/app/[locale]/producer/[id]/components/ProducerPosts";

const T = he.producer.detail.posts;
const post = (id, extra = {}) => ({
  id: String(id),
  body: `עדכון ${id}`,
  image_url: null,
  created_at: "2026-12-11T10:00:00",
  expires_at: "2027-01-10T10:00:00",
  ...extra,
});
const renderPosts = (posts) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
      <ProducerPosts posts={posts} />
    </NextIntlClientProvider>,
  );

describe("ProducerPosts (MEH-4569)", () => {
  it("no updates: nothing at all", () => {
    const { container } = renderPosts([]);
    expect(container.innerHTML).toBe("");
    renderPosts(undefined);
    expect(screen.queryByTestId("producer-posts")).toBeNull();
  });

  const row = () => screen.getByTestId("producer-posts-row");
  // aria-controls names an element that is always there, hidden while closed.
  const body = () => document.getElementById(row().getAttribute("aria-controls"));
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("one update, closed: a row with the heading, the date and the update's first line", () => {
    renderPosts([post(1, { body: "שורה ראשונה\nשורה שנייה" })]);
    const section = screen.getByTestId("producer-posts");
    expect(section.id).toBe("section-posts");
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(row().textContent).toContain(T.heading);
    expect(row().textContent).toContain("11 בדצמבר");
    expect(row().textContent).toContain("שורה ראשונה");
    expect(row().textContent).not.toContain("שורה שנייה");
    expect(body().hidden).toBe(true);
  });

  it.each([1, 3])("%i updates: a tap opens all of them, another closes", (count) => {
    renderPosts(Array.from({ length: count }, (_, i) => post(i + 1)));
    fireEvent.click(row());
    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(body().hidden).toBe(false);
    expect(within(body()).getAllByTestId("producer-post")).toHaveLength(count);
    fireEvent.click(row());
    expect(body().hidden).toBe(true);
  });

  it("the older ones carry their own date, as a real instant (the API sends naive UTC)", () => {
    renderPosts([post(1), post(2)]);
    expect([...body().querySelectorAll("time")].map((el) => el.getAttribute("datetime"))).toEqual(["2026-12-11T10:00:00.000Z"]);
  });

  it("the follower alert's link opens it, on arrival and when the page is already open", () => {
    window.history.replaceState(null, "", "/#section-posts");
    const { unmount } = renderPosts([post(1)]);
    expect(body().hidden).toBe(false);
    unmount();
    window.history.replaceState(null, "", "/");
    renderPosts([post(1)]);
    expect(body().hidden).toBe(true);
    window.history.replaceState(null, "", "/#section-posts");
    fireEvent(window, new Event("hashchange"));
    expect(body().hidden).toBe(false);
  });

  it("an update with a photo shows it", () => {
    renderPosts([post(1, { image_url: "https://res.cloudinary.com/x/image/upload/a.jpg" })]);
    expect(screen.getByTestId("post-image").getAttribute("src")).toContain("a.jpg");
  });

  it("the detail schema keeps posts (z.object strips undeclared keys)", () => {
    const shape = ProducerDetailSchema.shape.posts;
    expect(shape).toBeDefined();
    const parsed = shape.safeParse([post(1, { image_url: "https://x/a.jpg" })]);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.[0].image_url).toBe("https://x/a.jpg");
  });
});
