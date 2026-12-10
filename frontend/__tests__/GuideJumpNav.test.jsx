/**
 * Design pass 3 (10/12): a long business guide gets a sticky row that jumps
 * to its numbered sections, and «סעיף N» in its text links to section N.
 * «מדריכים נוספים» is one short row per guide. Behaviour: each guide page is
 * called and its GuideArticle rendered; the row, the anchors and the links
 * that come out are read, in both languages.
 *
 * DISCRIMINATION:
 * - a heading that loses its `id` drops out of the row and its «סעיף N» link
 *   stops resolving (the id-equality and ref checks);
 * - a guide with fewer than five numbered sections that grows a row fails
 *   the «no row» case;
 * - the old related-guides cards carried the preview text, which the
 *   «no preview» check reads.
 */
import { describe, it, expect, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

const MESSAGES = { he, en };
const h = vi.hoisted(() => ({ locale: "he" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (arg) => {
    const namespace = typeof arg === "string" ? arg : arg?.namespace;
    const locale = (typeof arg === "object" && arg?.locale) || h.locale;
    return createTranslator({ locale, messages: MESSAGES[locale], namespace, onError: () => {} });
  },
  setRequestLocale: () => {},
}));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...p }) => <a href={href} {...p}>{children}</a> }));
vi.mock("next/image", () => ({ default: ({ src, alt, width, height, sizes: _s, ...p }) => <img src={src} alt={alt} width={width} height={height} {...p} /> }));

import GuideArticle from "@/components/GuideArticle";
import { BUSINESS_GUIDES } from "@/lib/owner-guides";
import { RELATED_GUIDES } from "@/lib/guide-dashboard-links";

async function renderGuide(slug, locale) {
  h.locale = locale;
  const { default: Page } = await import(`@/app/[locale]/about/for-businesses/guides/${slug}/page.js`);
  const el = await Page({ params: Promise.resolve({ locale }) });
  return render(
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>{await GuideArticle(el.props)}</NextIntlClientProvider>,
  );
}

const LONG = { "delivery-days": 7, "self-check": 7 };

describe("long guides: jump row to the numbered sections", () => {
  for (const [slug, count] of Object.entries(LONG)) {
    for (const locale of ["he", "en"]) {
      it(`${slug} (${locale}): ${count} tabs, each to a heading of the same text`, async () => {
        const { getByTestId, container } = await renderGuide(slug, locale);
        const nav = getByTestId("section-anchor-nav");
        expect(nav.getAttribute("aria-label")).toBe(MESSAGES[locale].guides.article.jump_label);
        const tabs = [...nav.querySelectorAll("a")];
        expect(tabs).toHaveLength(count);
        tabs.forEach((a, i) => {
          expect(a.getAttribute("href")).toBe(`#section-${i + 1}`);
          const heading = container.querySelector(`section#section-${i + 1} > h3:first-child`);
          expect(heading).not.toBeNull();
          expect(heading.textContent).toBe(a.textContent);
          expect(heading.textContent.startsWith(`${i + 1}.`)).toBe(true);
        });
        cleanup();
      });
    }
  }

  it("delivery-days: «סעיף 3» links whole; in «סעיפים 1, 2 ו-4» each number links", async () => {
    for (const locale of ["he", "en"]) {
      const { getByTestId, getAllByTestId } = await renderGuide("delivery-days", locale);
      const word = locale === "he" ? "סעיף" : "section";
      for (const n of [3, 6]) {
        const a = getByTestId(`guide-section-ref-section-${n}`);
        expect(a.getAttribute("href")).toBe(`#section-${n}`);
        expect(a.textContent).toBe(`${word} ${n}`);
      }
      // «סעיפים 1, 2 ו-4» and «סעיפים 1 ו-5»: section 1 twice, 2, 4 and 5 once.
      expect(getAllByTestId("guide-section-ref-section-1")).toHaveLength(2);
      for (const n of [2, 4, 5]) {
        const [a] = getAllByTestId(`guide-section-ref-section-${n}`);
        expect(a.textContent).toBe(String(n));
      }
      cleanup();
    }
  });

  it("a short guide gets no jump row", async () => {
    const short = BUSINESS_GUIDES.filter((g) => !(g.slug in LONG));
    expect(short.length).toBeGreaterThan(0);
    for (const g of short) {
      const { queryByTestId } = await renderGuide(g.slug, "he");
      expect(queryByTestId("section-anchor-nav")).toBeNull();
      cleanup();
    }
  });
});

describe("«מדריכים נוספים»: one short row per guide", () => {
  it("each row has the title and the read time, not the preview", async () => {
    const slug = "delivery-days";
    const { getByTestId } = await renderGuide(slug, "he");
    const nav = getByTestId("related-guides");
    const related = RELATED_GUIDES[slug].map((s) => BUSINESS_GUIDES.find((g) => g.slug === s));
    const rows = [...nav.querySelectorAll("li")];
    expect(rows).toHaveLength(related.length);
    rows.forEach((row, i) => {
      const g = related[i];
      expect(row.querySelector("h3").textContent).toBe(he.guides[g.nsKey].title);
      expect(row.textContent).toContain(
        he.dashboard.producer.guides.minutes.replace("{minutes}", String(g.readMinutes)),
      );
      const preview = g.cardKey.split(".").reduce((o, k) => o[k], he.guides);
      expect(row.textContent).not.toContain(preview);
    });
  });
});
