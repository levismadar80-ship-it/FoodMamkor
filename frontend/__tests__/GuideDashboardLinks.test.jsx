/**
 * The business guides point into the dashboard (a screenshot + a link to the
 * exact place) and end with «מדריכים נוספים» (Refs MEH-4121, follow-up of the
 * three new guides). Behaviour: each guide page is called, its GuideArticle is
 * rendered, and the links and cards that come out are read, in both languages.
 *
 * DISCRIMINATION:
 * - a place whose `after` key is not a block of that guide renders no link and
 *   fails the count;
 * - a link placed after the wrong block fails the DOM-order check;
 * - a place pointing at a dashboard route or #anchor that does not exist, or a
 *   screenshot file that is missing or has other pixels than declared, fails
 *   the «places» checks;
 * - a label key that is missing comes back as the key itself and fails the
 *   label check.
 */
import { describe, it, expect, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import fs from "node:fs";
import path from "node:path";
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
import { DASHBOARD_PLACES, GUIDE_DASHBOARD_LINKS, RELATED_GUIDES } from "@/lib/guide-dashboard-links";
import { ANCHOR_TO_KEY } from "@/lib/dashboard-edit-anchors";

const FRONTEND = path.resolve(__dirname, "..");

/** Width and height of a lossy WebP (the "VP8 " chunk's frame header). */
function webpSize(file) {
  const b = fs.readFileSync(file);
  expect(b.toString("ascii", 12, 16)).toBe("VP8 ");
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

const resolve = (locale, key) => key.split(".").reduce((o, k) => o?.[k], MESSAGES[locale]);

describe("dashboard places", () => {
  for (const [name, place] of Object.entries(DASHBOARD_PLACES)) {
    it(`${name}: route, anchor, screenshot and label are real`, () => {
      const [route, anchor] = place.href.split("#");
      expect(fs.existsSync(path.join(FRONTEND, "app/[locale]", route, "page.js"))).toBe(true);
      if (anchor) expect(ANCHOR_TO_KEY[anchor]).toBeTruthy();
      expect(webpSize(path.join(FRONTEND, "public", place.image))).toEqual({ width: place.width, height: place.height });
      for (const locale of ["he", "en"]) expect(typeof resolve(locale, place.labelKey)).toBe("string");
    });
  }
});

describe("each guide renders its dashboard links and related guides", () => {
  for (const guide of BUSINESS_GUIDES) {
    for (const locale of ["he", "en"]) {
      it(`${guide.slug} (${locale})`, async () => {
        h.locale = locale;
        const { default: Page } = await import(`@/app/[locale]/about/for-businesses/guides/${guide.slug}/page.js`);
        const el = await Page({ params: Promise.resolve({ locale }) });
        // The pricing guide carries a client component (its calculator), which reads the locale.
        const { container, getByTestId } = render(
          <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>{await GuideArticle(el.props)}</NextIntlClientProvider>,
        );

        const links = GUIDE_DASHBOARD_LINKS[guide.slug];
        expect(links.length).toBeGreaterThan(0);
        const shown = [...container.querySelectorAll("[data-testid^='guide-dashboard-']")];
        expect(shown.map((n) => n.dataset.testid)).toEqual(links.map((l) => `guide-dashboard-${l.place}`));

        const tArticle = MESSAGES[locale].guides.article;
        links.forEach((l, i) => {
          const place = DASHBOARD_PLACES[l.place];
          const a = shown[i].querySelector("a");
          expect(a.getAttribute("href")).toBe(place.href);
          expect(a.textContent).toBe(tArticle.dashboard_link.replace("{place}", resolve(locale, place.labelKey)));
          // The pictures show the Hebrew dashboard: Hebrew gets them, English gets the link alone.
          expect(shown[i].querySelector("img")?.getAttribute("src")).toBe(locale === "he" ? place.image : undefined);
          // Right after the block that tells her to go there.
          const body = MESSAGES[locale].guides[guide.nsKey].body[l.after];
          const anchorText = (typeof body === "string" ? body : Object.values(body).at(-1)).replace(/\*\*/g, "").split("\n")[0];
          const anchorNode = [...container.querySelectorAll("p, li, h3, blockquote, summary")].find((n) => n.textContent.startsWith(anchorText));
          expect(anchorNode).toBeTruthy();
          let prev = shown[i].previousElementSibling;
          while (prev?.dataset.testid?.startsWith("guide-dashboard-")) prev = prev.previousElementSibling;
          expect(prev.contains(anchorNode)).toBe(true);
        });

        const related = RELATED_GUIDES[guide.slug];
        expect(related.length).toBeGreaterThanOrEqual(2);
        expect(related.length).toBeLessThanOrEqual(3);
        expect(related).not.toContain(guide.slug);
        const nav = getByTestId("related-guides");
        expect(nav.textContent).toContain(tArticle.related_heading);
        expect([...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(
          related.map((s) => `/about/for-businesses/guides/${s}`),
        );
        cleanup();
      });
    }
  }
});
