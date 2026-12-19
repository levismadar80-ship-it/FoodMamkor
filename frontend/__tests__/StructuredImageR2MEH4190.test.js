import { describe, it, expect } from "vitest";
import { buildJsonLd, buildEventJsonLd, structuredImageUrl } from "@/lib/seo";
import { R2_IMAGE_HOST } from "@/lib/cloudinary";

/**
 * MEH-4190 (14/12): structured data points crawlers at our R2 copies, not at
 * the Cloudinary originals. Google fetches the images named in JSON-LD, and
 * every fetch of a stored original spent Cloudinary free-plan credits (the
 * plan was at 85.6% on 13/12 although the visible page images were already on
 * R2).
 */

const UPLOAD = "https://res.cloudinary.com/dfzpscjks/image/upload/v1795812576/mehamakor/u/f4155db149025711b701/b53e108f4e904cca8307f26fbfe58e09.jpg";
const COPY = `${R2_IMAGE_HOST}/o/w1200/v1795812576/mehamakor/u/f4155db149025711b701/b53e108f4e904cca8307f26fbfe58e09.jpg`;
const OTHER = "https://images.unsplash.com/photo-1?w=1200";

const findNode = (graph, type) => graph["@graph"].find((n) => [].concat(n["@type"]).includes(type));

const PRODUCER = {
  id: 42,
  slug: "test-producer",
  name: "יצרן בדיקה",
  description: "תיאור",
  city: "תל אביב",
  category: { name: "מאפים" },
  images: [UPLOAD, OTHER],
  products: [{ id: 1, name: "לחם", image_url: UPLOAD, price: 20 }],
};

describe("MEH-4190 — JSON-LD images are our R2 copies", () => {
  it("maps a stored Cloudinary upload to its R2 copy and leaves other hosts alone", () => {
    expect(structuredImageUrl(UPLOAD)).toBe(COPY);
    expect(structuredImageUrl(OTHER)).toBe(OTHER);
    expect(structuredImageUrl("")).toBeNull();
    expect(structuredImageUrl(null)).toBeNull();
  });

  it("the business, its page and its products name no Cloudinary URL", () => {
    const graph = buildJsonLd(PRODUCER, "he");
    const business = findNode(graph, "FoodEstablishment");
    expect(business.image).toEqual([COPY, OTHER]);
    expect(findNode(graph, "WebPage").primaryImageOfPage).toBe(COPY);
    expect(JSON.stringify(graph)).not.toContain("res.cloudinary.com");
  });

  it("an event's image is the R2 copy", () => {
    const ev = buildEventJsonLd({ id: 7, title: "שוק", start_time: "2026-12-20T08:00:00", image_url: UPLOAD }, "he");
    expect(JSON.stringify(ev)).toContain(COPY);
    expect(JSON.stringify(ev)).not.toContain("res.cloudinary.com");
  });
});
