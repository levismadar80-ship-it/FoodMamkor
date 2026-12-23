/**
 * MEH-3465 — login, register, forgot/reset password, verify email, favorites
 * and contact share lib/noindex-page-metadata.js. Each page must still name its
 * own texts and its own path, and stay out of search results.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => {
  const messages = {
    he: (await import("../messages/he.json")).default,
    en: (await import("../messages/en.json")).default,
  };
  return {
    getTranslations: async ({ locale, namespace }) => {
      const scope = namespace.split(".").reduce((o, k) => o[k], messages[locale]);
      return (key) => {
        if (typeof scope?.[key] !== "string") throw new Error(`${namespace}.${key} missing`);
        return scope[key];
      };
    },
  };
});
for (const client of [
  "favorites/FavoritesClient",
  "forgot-password/ForgotPasswordClient",
  "login/LoginClient",
  "register/RegisterClient",
  "reset-password/ResetPasswordClient",
  "verify-email/VerifyEmailClient",
  "contact/ContactClient",
]) {
  vi.doMock(`../app/[locale]/${client}`, () => ({ default: () => null }));
}

import he from "../messages/he.json";
import en from "../messages/en.json";
import { brandNameFor } from "../lib/constants";
import { siteOgImageUrl } from "../lib/og-site-image";

const PAGES = [
  ["/favorites", "favorites", () => import("../app/[locale]/favorites/page")],
  ["/forgot-password", "forgot_password", () => import("../app/[locale]/forgot-password/page")],
  ["/login", "login", () => import("../app/[locale]/login/page")],
  ["/register", "register", () => import("../app/[locale]/register/page")],
  ["/reset-password", "reset_password", () => import("../app/[locale]/reset-password/page")],
  ["/verify-email", "verify_email", () => import("../app/[locale]/verify-email/page")],
  ["/contact", "contact", () => import("../app/[locale]/contact/page")],
];

describe.each(PAGES)("%s metadata", (path, key, load) => {
  it.each([
    ["he", he, "he_IL"],
    ["en", en, "en_US"],
  ])("%s: own texts, own path, noindex", async (locale, messages, ogLocale) => {
    const { generateMetadata } = await load();
    const meta = await generateMetadata({ params: Promise.resolve({ locale }) });
    const texts = messages.seo[key];
    expect(meta.title).toBe(texts.title);
    expect(meta.description).toBe(texts.description);
    expect(meta.openGraph).toMatchObject({
      title: texts.og_title,
      description: texts.og_description,
      type: "website",
      locale: ogLocale,
    });
    expect(meta.openGraph.images).toEqual([siteOgImageUrl(locale)]);
    expect(meta.openGraph.siteName).toBe(brandNameFor(locale));
    expect(new URL(meta.alternates.canonical).pathname).toBe(
      locale === "en" ? `/en${path}` : path,
    );
    expect(meta.robots).toEqual({ index: false, follow: false });
  });
});

describe("og:url", () => {
  it("only the contact page names its own address", async () => {
    const urls = {};
    for (const [path, , load] of PAGES) {
      const { generateMetadata } = await load();
      const meta = await generateMetadata({ params: Promise.resolve({ locale: "he" }) });
      urls[path] = meta.openGraph.url;
    }
    const { "/contact": contact, ...rest } = urls;
    expect(new URL(contact).pathname).toBe("/contact");
    expect(Object.values(rest).every((u) => u === undefined)).toBe(true);
  });
});
