import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

/**
 * MEH-4619 — one /join page per food type (Sapir 21/12/2026). Each type maps
 * to real site categories, has every string in both languages, lists its
 * real businesses only when there are 3 or more, and an unknown type is a 404.
 */

const fetchMock = vi.fn();
const categoriesMock = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => fetchMock(...a) }));
vi.mock("@/lib/landing-listing", () => ({
  fetchLandingCategories: (...a) => categoriesMock(...a),
  landingMetadata: (m) => m,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (opts) => (key) => `${typeof opts === "string" ? opts : opts.namespace}.${key}`,
  setRequestLocale: () => {},
}));
vi.mock("next-intl", () => ({ useTranslations: (ns) => (key) => `${ns}.${key}` }));
vi.mock("@/i18n/navigation", () => ({
  // A stand-in that keeps the target in data-href, so the test reads where each link goes.
  Link: ({ children, href, ...props }) => <span role="link" data-href={href} {...props}>{children}</span>,
  useRouter: () => ({ prefetch: () => {} }),
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: ({ children, trackPlacement, hideForProducer, href, ...p }) => <span role="link" data-href={href} {...p}>{children}</span> }));
vi.mock("@/components/ClosingCtaBand", () => ({ default: () => <section data-testid="join-type-closing" /> }));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

import { CATEGORY_TAXONOMY } from "@/lib/category-taxonomy";
import { JOIN_TYPES, JOIN_TYPE_FAQ, JOIN_TYPE_POINTS, joinTypeQuery } from "@/lib/join-types";
import JoinTypePage, { generateMetadata, generateStaticParams } from "@/app/[locale]/join/for/[type]/page";

const SITE_CATEGORIES = [
  { id: 11, slug: "cakes-desserts" },
  { id: 12, slug: "bread" },
  { id: 13, slug: "veg" },
  { id: 14, slug: "fruit" },
];
const biz = (i) => ({ id: `b${i}`, name: `עסק ${i}`, slug: `biz-${i}`, logo_url: `https://res.cloudinary.com/x/image/upload/l${i}.jpg` });
const ok = (rows) => ({ ok: true, json: async () => rows });

async function renderType(type) {
  return render(await JoinTypePage({ params: Promise.resolve({ locale: "he", type }) }));
}

beforeEach(() => {
  fetchMock.mockReset();
  categoriesMock.mockReset();
  notFound.mockClear();
  categoriesMock.mockResolvedValue(SITE_CATEGORIES);
});

describe("join types config", () => {
  it("has seven types, each with a static page", () => {
    expect(JOIN_TYPES).toHaveLength(7);
    expect(generateStaticParams().map((p) => p.type)).toEqual(JOIN_TYPES.map((t) => t.slug));
  });

  it("names only categories that exist on the site", () => {
    const known = new Set(CATEGORY_TAXONOMY.map((c) => c.slug));
    const unknown = JOIN_TYPES.flatMap((t) => t.categories).filter((slug) => !known.has(slug));
    expect(unknown).toEqual([]);
  });

  it("has every string of every type in Hebrew and English", () => {
    const keys = ["nav_label", "h1", "intro", "list_heading", "screen_alt",
      ...JOIN_TYPE_POINTS.flatMap((p) => [`${p}_title`, `${p}_body`]),
      ...JOIN_TYPE_FAQ.flatMap((q) => [`${q}_q`, `${q}_a`])];
    const missing = [];
    for (const [lang, msgs] of [["he", he], ["en", en]]) {
      for (const t of JOIN_TYPES) {
        for (const k of keys) if (!msgs.join_types?.[t.key]?.[k]) missing.push(`${lang}:${t.key}.${k}`);
        for (const k of ["title", "description"]) if (!msgs.seo?.join_types?.[t.key]?.[k]) missing.push(`${lang}:seo.${t.key}.${k}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("builds one category parameter per known category, and null when none is known", () => {
    const farm = JOIN_TYPES.find((t) => t.slug === "farm");
    expect(joinTypeQuery(farm, SITE_CATEGORIES)).toBe("category=13&category=14");
    // No site category means «workshop»: its businesses are those with a live one.
    expect(joinTypeQuery(JOIN_TYPES.find((t) => t.slug === "workshops"), SITE_CATEGORIES)).toBe("experience=true");
    expect(joinTypeQuery({ categories: ["nothing"] }, SITE_CATEGORIES)).toBeNull();
  });
});

describe("/join/for/<type> page", () => {
  it("shows the type's own heading, three points and two questions", async () => {
    fetchMock.mockResolvedValue(ok([]));
    await renderType("cakes");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("join_types.cakes.h1");
    expect(screen.getAllByTestId("join-type-point")).toHaveLength(3);
    expect(screen.getAllByTestId("join-type-faq-item")).toHaveLength(2);
    expect(screen.getByTestId("join-type-back").getAttribute("data-href")).toBe("/join");
    const links = screen.getAllByTestId("join-type-link");
    expect(links).toHaveLength(7);
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("data-href"))).toEqual(["/join/for/cakes"]);
  });

  it("shows a workshop host two marked samples, the cost question and «page» wording", async () => {
    fetchMock.mockResolvedValue(ok([]));
    await renderType("workshops");
    expect(screen.getByTestId("join-type-picture").textContent).toBe("join.features.sample_label");
    expect(screen.getAllByText("join.features.sample_label")).toHaveLength(2);
    expect(screen.getByText("join_types.workshops.screen_note")).toBeTruthy();
    expect(screen.getAllByTestId("join-type-faq-item")).toHaveLength(3);
    expect(screen.getByText(/pricing\.workshop_cost/)).toBeTruthy();
    expect(screen.getByTestId("join-type-hero").textContent).toContain("join_types.workshops.trust_hint");
    expect(screen.getByTestId("join-type-hero").textContent).toContain("join_types.workshops.cta");
    expect(screen.queryByText("join.cta")).toBeNull();
    for (const k of ["hero_alt", "screen_note", "cta"]) for (const m of [he, en]) expect(m.join_types.workshops[k]).toBeTruthy();
  });

  it("lists its real businesses when there are three, reading the type's categories", async () => {
    fetchMock.mockResolvedValue(ok([biz(1), biz(2), biz(3)]));
    await renderType("farm");
    expect(screen.getAllByTestId("join-type-businesses-item")).toHaveLength(3);
    expect(fetchMock.mock.calls[0][0]).toContain("category=13&category=14");
  });

  // The logo row is the only place a listed business stands on these pages:
  // its photo needs a written yes first (24/12/2026).
  it("shows a marked sample beside the title and no listed business's photo", async () => {
    fetchMock.mockResolvedValue(ok([1, 2, 3].map((i) => ({ ...biz(i), images: [`https://res.cloudinary.com/x/image/upload/p${i}.jpg`] }))));
    const { container } = await renderType("farm");
    expect(screen.getByTestId("join-type-picture").textContent).toContain("join.features.sample_label");
    expect(container.innerHTML).not.toMatch(/upload\/[^"]*p1\.jpg/);
    expect(screen.getAllByTestId("join-type-businesses-item")).toHaveLength(3);
  });

  it("says the prep list on the cooked-to-order page is the owner's screen", async () => {
    fetchMock.mockResolvedValue(ok([]));
    await renderType("cooked-to-order");
    expect(screen.getByText("join_types.cooked.screen_note")).toBeTruthy();
  });

  it("hides the list with two businesses, and when the API is down", async () => {
    fetchMock.mockResolvedValue(ok([biz(1), biz(2)]));
    await renderType("bakery");
    expect(screen.queryByTestId("join-type-businesses")).toBeNull();
    fetchMock.mockRejectedValue(new Error("down"));
    categoriesMock.mockRejectedValue(new Error("down"));
    await renderType("cakes");
    expect(screen.getAllByTestId("join-type-hero")).toHaveLength(2);
    expect(screen.queryByTestId("join-type-businesses")).toBeNull();
  });

  it("keeps a type with under three businesses out of search, but not when the read fails", async () => {
    const meta = async (type) => generateMetadata({ params: Promise.resolve({ locale: "he", type }) });
    fetchMock.mockResolvedValue(ok([biz(1), biz(2)]));
    expect((await meta("bakery")).robots).toEqual({ index: false, follow: true });
    fetchMock.mockResolvedValue(ok([biz(1), biz(2), biz(3)]));
    expect((await meta("bakery")).robots).toBeUndefined();
    fetchMock.mockRejectedValue(new Error("down"));
    expect((await meta("bakery")).robots).toBeUndefined();
  });

  it("is a 404 for a type that does not exist", async () => {
    await expect(renderType("pizza")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });
});
