/**
 * MEH-4569 — «עדכונים מבית העסק» on a business page. Real he.json copy.
 *
 * Cells: none (nothing renders) · one (the update, no «עוד») · many (newest
 * shown, the rest behind «עוד N עדכונים», which opens and closes) · a photo
 * renders beside its text · ProducerDetailSchema keeps `posts`.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

  it("one update: the heading, the text, no «עוד»", () => {
    renderPosts([post(1)]);
    const section = screen.getByTestId("producer-posts");
    expect(section.id).toBe("section-posts");
    expect(section.textContent).toContain(T.heading);
    expect(screen.getByTestId("producer-post-latest").textContent).toContain("עדכון 1");
    expect(screen.queryByTestId("producer-posts-more")).toBeNull();
    // The API's naive UTC becomes a real instant on the <time> element.
    expect(section.querySelector("time").getAttribute("datetime")).toBe("2026-12-11T10:00:00.000Z");
  });

  it("three updates: the newest shows, two fold under «עוד», which opens and closes", () => {
    renderPosts([post(1), post(2), post(3)]);
    expect(screen.getByTestId("producer-post-latest").textContent).toContain("עדכון 1");
    const more = screen.getByTestId("producer-posts-more");
    // aria-controls names an element that is always there, hidden while folded.
    const older = document.getElementById(more.getAttribute("aria-controls"));
    expect(older).not.toBeNull();
    expect(older.hidden).toBe(true);
    expect(more.textContent).toContain("עוד שני עדכונים");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(older.hidden).toBe(false);
    expect(screen.getAllByTestId("producer-post-older")).toHaveLength(2);
    expect(more.textContent).toContain(he.producer.detail.sections.products.show_less);
    fireEvent.click(more);
    expect(older.hidden).toBe(true);
  });

  it("two updates: the fold says one more", () => {
    renderPosts([post(1), post(2)]);
    expect(screen.getByTestId("producer-posts-more").textContent).toContain("עוד עדכון אחד");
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
