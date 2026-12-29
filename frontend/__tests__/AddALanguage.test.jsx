/**
 * A new language is one entry in i18n/languages.js and its texts (MEH-4467,
 * Sapir 27/12/2026). This adds a made-up one, written from the right, and asks
 * every helper that used to know two languages only.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Linter } from "eslint";

let locale = "xx";
const replace = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@/i18n/languages", async (original) => {
  const m = await original();
  if (!m.LOCALES.includes("xx")) {
    m.LANGUAGES.xx = {
      name: "Xxish",
      dir: "rtl",
      dateTag: "fr-FR",
      digitsTag: "de-DE",
      hreflang: "xx",
      ogLocale: "xx_XX",
      closest: "en",
      ogImage: "/og-image-xx.jpg",
      manifest: "/manifest-xx.json",
    };
    m.LOCALES.push("xx");
    m.PREFIXED_LOCALES.push("xx");
  }
  return m;
});
vi.mock("@/i18n/messages", async (original) => {
  const m = await original();
  m.MESSAGES.xx = { ...m.MESSAGES.en, category_names: { bakery: "Xakery" } };
  return m;
});
vi.mock("next-intl", async (original) => ({
  ...(await original()),
  useLocale: () => locale,
  useTranslations: () => (key) => key,
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ replace }), usePathname: () => "/map" }));

import { LANGUAGES, localePrefix, LOCALES, splitLocale } from "@/i18n/languages";
import { MESSAGES } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import LanguageToggle, { LanguageNames } from "@/components/LanguageToggle";
import { formatFieldDate } from "@/components/ui/DateField";
import { adminHostRoute } from "@/lib/admin-host";
import { HOME_PATHS } from "@/lib/agent-links.cjs";
import { businessHostTarget } from "@/lib/business-host";
import { placeNamesFor } from "@/lib/city-label-server";
import { brandNameFor } from "@/lib/constants";
import { formatDate, formatEventDate } from "@/lib/format-date";
import { buildAlternates, buildEntityTitle, OG_ALTERNATE_LOCALES, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { pageUrl, parseMdPath } from "@/lib/page-md";
import { NEAR_ME_KEY, NEAR_ME_MAX_AGE_MS, rememberedNearMe } from "@/lib/home-near-me";
import { topCategoryList } from "@/lib/top-categories";
import { runFlagsScript } from "./helpers/run-flags-script";
import languageTable from "../eslint-rules/language-table.mjs";

// Every language of the site but the made-up one, so a real third is checked too.
const REAL = LOCALES.filter((code) => code !== "xx");

afterEach(() => { locale = "xx"; });

describe("a made-up third language", () => {
  it("has addresses of its own", () => {
    expect(routing.locales).toContain("xx");
    expect(localePrefix("xx")).toBe("/xx");
    expect(splitLocale("/xx/map?a=1")).toEqual({ locale: "xx", prefix: "/xx", bare: "/map?a=1" });
    expect(splitLocale("/xx")).toEqual({ locale: "xx", prefix: "/xx", bare: "/" });
    expect(pageUrl("xx", "about")).toMatch(/\/xx\/about$/);
    expect(parseMdPath(["xx", "about"])).toEqual({ locale: "xx", path: "about" });
    expect(businessHostTarget("business.mehamakor.co.il", "/xx", "")).toMatch(/\/xx\/join$/);
    expect(adminHostRoute("admin.mehamakor.co.il", "/xx", "").redirect).toMatch(/\/xx\/admin$/);
  });

  it("tells search engines and link previews about itself", () => {
    expect(buildAlternates("/map", "xx").canonical).toMatch(/\/xx\/map$/);
    expect(buildAlternates("/map", "he").languages.xx).toMatch(/\/xx\/map$/);
    expect(OG_LOCALE.xx).toBe("xx_XX");
    expect(OG_ALTERNATE_LOCALES).toContain("xx_XX");
    expect(siteOgImageUrl("xx")).toBe("/og-image-xx.jpg");
  });

  it("shows no Hebrew name or date", () => {
    expect(brandNameFor("xx")).toBe("Mehamakor");
    expect(buildEntityTitle("Farm", "xx")).toBe("Farm | Mehamakor");
    expect(placeNamesFor("xx")).toBe(placeNamesFor("en"));
    expect(topCategoryList([{ categories: [{ slug: "bakery" }] }], "xx")).toBe("Xakery");
    const day = new Date(2026, 2, 9, 12);
    expect(formatEventDate(day, "xx", { day: "numeric", month: "long" })).toBe("9 mars");
    expect(formatDate(day, "xx")).toBe("09.03.2026");
    expect(formatFieldDate(day, "xx")).toMatch(/mars/);
  });

  it("gets a button to each other language, named in its own script", () => {
    render(<LanguageToggle variant="text" />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["עברית", "English"]);
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(replace).toHaveBeenCalledWith(expect.stringMatching(/^\/map/), { locale: "en" });
  });

  it("is a row of its own in the account menus, and in the list of names", () => {
    locale = "he";
    render(<LanguageToggle variant="bare"><LanguageNames /></LanguageToggle>);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["English", "Xxish"]);
    expect(screen.getAllByText("Xxish")[0]).toHaveAttribute("lang", "xx");
  });

  it("leaves a link to one language alone", () => {
    render(<LanguageToggle to="he" variant="bare">back to Hebrew</LanguageToggle>);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

// The script in <head> runs before React and cannot import: each case is asked of
// it and of rememberedNearMe(), which decides the same thing after React starts.
describe("the saved town before the first paint", () => {
  const HOUR = 3_600_000;
  const FIX = '{"lat":32.8,"lng":35}';
  const html = document.documentElement;
  const offered = (address) => {
    window.history.replaceState(null, "", address);
    html.removeAttribute("data-saved-city");
    runFlagsScript();
    return html.hasAttribute("data-saved-city");
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T08:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/");
    html.removeAttribute("data-saved-city");
    html.style.removeProperty("--saved-city");
  });

  it.each([
    ["a fresh mark", () => Date.now() - HOUR, FIX, true],
    ["a mark older than a week", () => Date.now() - NEAR_ME_MAX_AGE_MS - HOUR, FIX, false],
    ["a mark that is not a time", () => "yes", FIX, false],
    ["a mark with no end", () => "Infinity", FIX, false],
    ["a fresh mark and a broken place", () => Date.now(), "{", false],
    ["a fresh mark and a place without numbers", () => Date.now(), '{"lat":"32"}', false],
    ["a fresh mark and no place", () => Date.now(), null, false],
  ])("%s", (_name, mark, fix, near) => {
    window.localStorage.setItem("user_city", "חיפה");
    window.localStorage.setItem(NEAR_ME_KEY, String(mark()));
    if (fix) window.localStorage.setItem("user_location", fix);
    expect(offered("/")).toBe(!near);
    expect(offered("/map")).toBe(true);
    expect(offered("/?city=x")).toBe(false);
    // The stored name is Hebrew, so no other language shows it before React.
    for (const code of LOCALES.filter((c) => localePrefix(c))) {
      expect([code, offered(`/${code}`), offered(`/${code}/map`)]).toEqual([code, false, false]);
    }
    expect(rememberedNearMe() !== null).toBe(near);
  });
});

describe("the two languages of today", () => {
  it.each(REAL)("%s has its texts and its home address in every list", (code) => {
    expect(Object.keys(MESSAGES[code].nav).length).toBeGreaterThan(0);
    expect(HOME_PATHS).toContain(`/${code}`);
    expect(LANGUAGES[code].name).toBeTruthy();
  });

  it.each(REAL)("%s is in the files that cannot read the table", (code) => {
    const read = (file) => readFileSync(path.resolve(file), "utf8");
    const patterns = [read("next.config.js"), read("middleware.js")].join("\n").match(/:locale\([^)]*\)/g);
    expect(patterns.length).toBeGreaterThan(0);
    expect(patterns.filter((group) => !group.slice(8, -1).split("|").includes(code))).toEqual([]);
    expect(read("public/robots.txt")).toContain(`Disallow: ${localePrefix(code)}/admin/`);
    expect(existsSync(path.resolve(`public${LANGUAGES[code].ogImage}`))).toBe(true);
    expect(existsSync(path.resolve(`public${LANGUAGES[code].manifest}`))).toBe(true);
  });

  it("every language has its texts", () => expect(Object.keys(MESSAGES).sort()).toEqual([...LOCALES].sort()));

  it("an unknown prefix is part of the path", () => {
    expect(splitLocale("/english-farm")).toEqual({ locale: "he", prefix: "", bare: "/english-farm" });
    expect(splitLocale("/constructor/x").prefix).toBe("");
    expect(splitLocale("/he/map")).toEqual({ locale: "he", prefix: "", bare: "/map" });
    expect(splitLocale("/en?x=1").bare).toBe("/?x=1");
  });
});

describe("language-table/no-two-languages", () => {
  const lint = (code) => new Linter().verify(code, {
    plugins: { "language-table": languageTable },
    rules: { "language-table/no-two-languages": "error" },
  }).length;

  it.each([
    'const a = locale === "en" ? 1 : 2;',
    'if (lang !== "he") go();',
    'const p = onEnglish ? "/en" : "";',
    "const p = `/en${path}`;",
    "const r = /^\\/en(?=\\/|$)/;",
    "const r = /^\\/(?:he|en)(?=\\/|$)/;",
    "const r = /^\\/(?:en\\/)?claim/;",
    "const p = `${site}/en/x`;",
    "const s = `if(/^\\\\/en(\\\\/|$)/.test(p))go()`;",
    'switch (locale) { case "en": go(); }',
  ])("reports %s", (code) => expect(lint(code)).toBe(1));

  it.each([
    "const a = isDefaultLocale(locale) ? 1 : 2;",
    'const a = "/entry"; const b = "/health"; const c = "en";',
    "const r = /\\/(english|header)/;",
    'const a = kind === "entry";',
  ])("passes %s", (code) => expect(lint(code)).toBe(0));
});
