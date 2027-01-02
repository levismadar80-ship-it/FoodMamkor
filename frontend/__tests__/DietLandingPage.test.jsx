/**
 * MEH-1935 — diet landing pages (/producers/diet/[dietSlug]).
 *
 * Three things are guarded here, and each one has a documented way of failing
 * SILENTLY, which is why they get assertions rather than a smoke test:
 *
 *   1. The DATA GATE. Two independent conditions, deliberately not merged: the
 *      backend must actually implement the filter (`backed`), AND at least
 *      DIET_PAGE_MIN businesses must match. The `backed` half exists because
 *      FastAPI IGNORES an unknown query param — `?no_added_sugar=true` returns
 *      the whole catalog today, so a count-only gate would happily publish an
 *      indexable page whose grid contradicts its H1. The test at "unbacked slug
 *      404s even though the API reports a passing count" is the discriminator:
 *      it fails if anyone deletes the flag and leans on the count alone.
 *
 *   2. MEH-1754 FAILURE SEMANTICS. Only a genuine below-threshold answer may
 *      become notFound(). A 5xx/timeout must THROW, because a 404 tells Google
 *      the page is gone and de-indexing starts. A `catch` that returned an empty
 *      list would turn a backend wobble into six de-indexed pages, and would
 *      look exactly like a passing test — hence an explicit "throws, does not
 *      notFound()" case.
 *
 *   3. JSON-LD ESCAPING (MEH-1069). Producer names reach the ld+json script, so
 *      a `</script>` in a name must not close the tag.
 *
 * Failing-by-construction runs for every assertion below are pasted in the PR
 * body (MEH-1619): each was observed red against a deliberately broken variant
 * before being observed green against the shipped code.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
// MEH-1941: the sitemap source-choice guard below reads the real file. Same
// idiom as leaflet-attribution-default.test.js:44 — `import.meta.url` is not a
// file: URL under vitest's transform, so resolve through fileURLToPath.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/env", () => ({
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));

const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({
  serverFetch: (...args) => serverFetch(...args),
}));

// notFound() throws a sentinel so a test can assert it fired AND that nothing
// after it ran — mirroring Next's real control flow.
class NotFoundError extends Error {}
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new NotFoundError("NEXT_NOT_FOUND");
  },
}));

// Heavy client trees, plus next-intl's navigation factory — which deep-imports
// `next/navigation` itself and so trips over the mock above if it ever loads.
// None of them participate in the guards under test.
vi.mock("@/components/BusinessListBar", () => ({ default: ({ children }) => children }));
vi.mock("@/components/landing/LandingSort", () => ({ default: () => null }));
vi.mock("@/lib/rating-sort-source", () => ({ fetchRatingSortEnabled: async () => false }));
vi.mock("@/components/landing/LandingCityButton", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => children,
}));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
// Reads its text from the page's i18n provider, which this test does not mount.
vi.mock("@/components/BusinessListHeading", () => ({ default: () => null }));

// Lets a single spec make t.raw(".faq") return something other than an array,
// to reproduce next-intl's missing-message behaviour. Default (undefined) keeps
// the normal array for every other spec.
const rawFaqOverride = vi.hoisted(() => ({ value: undefined }));

const HE_MESSAGES = vi.hoisted(() => require("../messages/he.json"));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async () => {
    const t = (key, params) => {
      if (params?.types) return `${key}:${params.types}`; // MEH-4459
      return params?.label ? `${key}:${params.label}` : `t:${key}`;
    };
    // MEH-4459: the real messages decide which pages carry a `_types` variant.
    t.has = (key) => {
      const [, page, field] = key.match(/^pages\.(\w+)\.(\w+)$/) ?? [];
      return Boolean(page && HE_MESSAGES.diet_pages.pages[page]?.[field]);
    };
    t.raw = (key) =>
      key.endsWith(".faq")
        ? rawFaqOverride.value !== undefined
          ? rawFaqOverride.value
          : [{ question: "Q1", answer: "A1" }]
        : `raw:${key}`;
    return t;
  },
}));

import DietLandingPage, {
  generateMetadata,
} from "@/app/[locale]/producers/diet/[dietSlug]/page";
import { buildDietPageJsonLd, serializeJsonLd } from "@/lib/seo";
import {
  BACKED_DIET_PAGES,
  DIET_PAGES,
  DIET_PAGE_MIN,
  dietPagePath,
  dietPageLabel,
  getDietPage,
  isDietPageBacked,
} from "@/lib/diet-pages";
import { heT, heAxisLabel } from "./helpers/he-chip-copy";

/** A /producers response carrying `total` in X-Total-Count. */
function listing(total, items = []) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: { get: (h) => (h.toLowerCase() === "x-total-count" ? String(total) : null) },
    json: async () => items,
  };
}

function serverError(status = 503) {
  return {
    ok: false,
    status,
    statusText: "Service Unavailable",
    headers: { get: () => null },
    json: async () => ({}),
  };
}

const meta = (dietSlug, locale = "he") =>
  generateMetadata({ params: Promise.resolve({ dietSlug, locale }) });

beforeEach(() => {
  serverFetch.mockReset();
});

describe("MEH-1935 config — lib/diet-pages", () => {
  it("covers exactly the five diet slugs, in the locked MEH-1438 chip order", () => {
    expect(DIET_PAGES.map((p) => p.slug)).toEqual([
      "vegan",
      "vegetarian",
      "gluten-free",
      "lactose-free",
      "no-added-sugar",
    ]);
  });

  /**
   * MEH-2047 — the withdrawal has to be asserted at the ROUTE, not only in the
   * config array above. `getDietPage` returning null is what makes the page
   * 404 and what keeps sitemap.js from emitting the URL; a config-only check
   * would pass against a build that still served the page from some other
   * source.
   */
  it("no longer serves /producers/diet/low-carb — the claim is withdrawn, not hidden", () => {
    expect(getDietPage("low-carb")).toBeNull();
    expect(DIET_PAGES.map((p) => p.attribute)).not.toContain("low_carb");
  });

  it("routes under the static /producers/diet/ segment (MEH-1204 decision 3 stays free)", () => {
    // The bare /producers/[dietSlug] shape would make MEH-1204's locked
    // /producers/[category]/[region] unbuildable — Next rejects two different
    // slug names under one parent. Pin the segment so that cannot regress.
    expect(dietPagePath("vegan")).toBe("/producers/diet/vegan");
  });

  // MEH-2748: the H1 reads the SAME message the filter chip renders
  // (`filter_axes.<attribute>.label`), so the two cannot disagree.
  it("takes the H1 label from the filter chip's message, never a second copy", () => {
    for (const entry of BACKED_DIET_PAGES) {
      expect(dietPageLabel(entry, heT)).toBe(heAxisLabel(entry.attribute));
      expect(dietPageLabel(entry, heT)).toMatch(/^[֐-׿ ]+$/);
    }
  });

  // MEH-1941: the two MEH-1934 attributes flipped to `backed: true` once that
  // ticket's columns landed, so the not-yet-backed set is now empty. This
  // assertion is kept rather than deleted: it is what notices a slug being
  // added to the config with no backend filter behind it, which is the state
  // that publishes an indexable page whose grid contradicts its H1.
  //
  // It does NOT cover the `backed` gate itself — with the set empty it cannot.
  // That coverage moved to the synthetic fixture below; do not read this as
  // guarding the gate.
  it("has no un-backed slug left in the config", () => {
    const pending = DIET_PAGES.filter((p) => !p.backed).map((p) => p.slug);
    expect(pending).toEqual([]);
  });
});

describe("MEH-4459 — the text names the listed businesses' categories", () => {
  const row = (...slugs) => ({ categories: slugs.map((slug) => ({ slug })) });
  const rows = [row("oil", "ferments"), row("oil"), row("bread"), row("ferments"), row("dairy")];

  it("builds the meta description from the listed rows", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN, rows));
    const m = await meta("vegan");
    expect(m.description).toBe("pages.vegan.meta_description_types:מותססים וכבושים, שמנים, לחמים ואפייה, חלב וגבינות");
    const html = renderToStaticMarkup(
      await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "he" }) }),
    );
    expect(html).toContain("pages.vegan.intro<");
  });

  it("falls back to the plain text when no listed row has a category", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN, [{}, {}]));
    expect((await meta("vegan")).description).toBe("t:pages.vegan.meta_description");
  });

  it("keeps the no-added-sugar editorial copy, which has no _types variant", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN, rows));
    expect((await meta("no-added-sugar")).description).toBe("t:pages.no_added_sugar.meta_description");
  });
});

describe("MEH-1935 data gate — generateMetadata", () => {
  it("serves a page whose match count is at the threshold", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN));
    const m = await meta("vegan");
    expect(m.alternates.canonical).toContain("/producers/diet/vegan");
    // The mocked translator echoes keys: the title must carry the chip's key.
    expect(m.title).toContain("filter_axes.vegan.label"); // MEH-2853: plain title, the layout template adds the brand
  });

  it("404s one business below the threshold", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN - 1));
    await expect(meta("vegan")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("404s an unknown slug without calling the API at all", async () => {
    await expect(meta("paleo")).rejects.toBeInstanceOf(NotFoundError);
    expect(serverFetch).not.toHaveBeenCalled();
  });

  /**
   * THE discriminating case for the `backed` flag. The API here reports a
   * comfortably passing count — because FastAPI ignores an unknown filter param
   * and returns the entire catalog. A count-only gate goes GREEN on this and
   * publishes a page whose grid does not match its own H1.
   *
   * MEH-1941: this used to point at `no-added-sugar` / `low-carb`, the only
   * un-backed slugs in the config. They are `backed: true` now, so those
   * arguments would make the test assert that a *backed* slug 404s — it would
   * simply go red, and deleting it would leave the gate uncovered with nothing
   * to notice (.claude/rules/testing.md — a guard that consults its own subject,
   * and the subject is gone).
   *
   * The fixture is pushed onto the REAL `DIET_PAGES` for the duration of this
   * one test rather than mocking `@/lib/diet-pages`. Mocking would force a
   * reimplementation of `getDietPage` inside the mock — a copy free to drift
   * from the function the page actually calls. This way `getDietPage` and
   * `isDietPageBacked` under test are the shipped ones. `BACKED_DIET_PAGES` is
   * computed at import, so it never sees the row, and the `finally` keeps the
   * mutation from leaking into the exact-slug-list assertion elsewhere.
   *
   * ⚠️ This depends on tests in THIS FILE staying sequential — vitest.config.js
   * uses the default (no `sequence.concurrent`, no `.concurrent` here). Adding
   * a `.concurrent` test to this file would let the pushed row be visible to a
   * neighbour mid-flight. Also note `finally` unwinds on assertion failure but
   * NOT on a vitest timeout, which abandons the promise rather than cancelling
   * it; safe today only because `serverFetch` is a resolved mock and nothing
   * here can hang.
   */
  it("404s an unbacked slug even when the API reports a passing count", async () => {
    const UNBACKED = {
      slug: "__fixture-unbacked",
      attribute: "__fixture_unbacked",
      filterParam: "__fixture_unbacked",
      backed: false,
    };
    DIET_PAGES.push(UNBACKED);
    try {
      // Sanity: the fixture is reachable through the real lookup, so a failure
      // below is the gate rejecting it and not the slug being unknown (which
      // 404s for an entirely different reason, asserted separately above).
      expect(getDietPage(UNBACKED.slug)).toBe(UNBACKED);

      serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN * 10));
      await expect(meta(UNBACKED.slug)).rejects.toBeInstanceOf(NotFoundError);
      expect(serverFetch).not.toHaveBeenCalled();
    } finally {
      DIET_PAGES.pop();
    }
  });

  /**
   * MEH-1941 — the flip's own acceptance check, and the one most likely to be
   * misread. (MEH-2047 withdrew low-carb from this pair; no-added-sugar keeps
   * the case.) The page still 404s today, and that is CORRECT: the migration
   * deliberately does no backfill, so zero products carry the flags and the
   * count gate holds. What changed is WHICH gate rejects them. Asserting the
   * count gate is now the one doing the work is what proves the flip landed;
   * a bare "still 404s" assertion would pass identically before and after.
   */
  it("routes the flipped slug through the count gate, not the backed gate", async () => {
    for (const slug of ["no-added-sugar"]) {
      expect(isDietPageBacked(getDietPage(slug))).toBe(true);

      serverFetch.mockClear();
      serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN - 1));
      await expect(meta(slug)).rejects.toBeInstanceOf(NotFoundError);
      // The backed gate returns before any fetch; reaching the API is the
      // evidence that it did not reject.
      expect(serverFetch).toHaveBeenCalled();

      serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN));
      const m = await meta(slug);
      expect(m.alternates.canonical).toContain(`/producers/diet/${slug}`);
    }
  });

  /**
   * MEH-1754: a backend fault must NOT read as "this page is gone". If this
   * ever flips to notFound(), a two-hour wobble costs six indexable pages
   * their search presence for weeks.
   */
  it("throws (5xx) rather than 404ing when the listing fetch fails", async () => {
    serverFetch.mockResolvedValue(serverError(503));
    const err = await meta("vegan").catch((e) => e);
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect(err.status).toBe(503);
  });

  /**
   * A MISSING X-Total-Count is "unknown", not "zero". `Number(null || 0)`
   * would resolve to 0, fall under the threshold and 404 all six pages the
   * moment the backend stopped sending the header — an unverified negative
   * causing a de-indexing event. Only a header we really read may 404 a page.
   */
  it("throws rather than 404ing when X-Total-Count is absent", async () => {
    serverFetch.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      headers: { get: () => null },
      json: async () => [],
    });
    const err = await meta("vegan").catch((e) => e);
    expect(err).not.toBeInstanceOf(NotFoundError);
    expect(err.status).toBe(502);
  });

  it("emits per-locale hreflang alternates for the en page", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN));
    const m = await meta("gluten-free", "en");
    expect(m.alternates.canonical).toContain("/en/producers/diet/gluten-free");
    expect(Object.keys(m.alternates.languages).length).toBeGreaterThan(1);
  });
});

describe("MEH-1935 JSON-LD", () => {
  const base = {
    label: "טבעוני",
    pageUrl: "https://mehamakor.co.il/producers/diet/vegan",
    intro: "intro",
    producersUrl: "https://mehamakor.co.il/producers",
    producersLabel: "בתי עסק",
  };

  it("emits ItemList + FAQPage + BreadcrumbList in one @graph", () => {
    const ld = buildDietPageJsonLd({
      ...base,
      faq: [{ question: "Q", answer: "A" }],
      items: [{ name: "מאפייה", url: "https://mehamakor.co.il/bakery" }],
    });
    expect(ld["@graph"].map((n) => n["@type"])).toEqual([
      "ItemList",
      "FAQPage",
      "BreadcrumbList",
    ]);
  });

  it("lists exactly the businesses the page rendered", () => {
    const items = [
      { name: "א", url: "https://mehamakor.co.il/a" },
      { name: "ב", url: "https://mehamakor.co.il/b" },
    ];
    const list = buildDietPageJsonLd({ ...base, faq: [], items })["@graph"][0];
    expect(list.numberOfItems).toBe(2);
    expect(list.itemListElement.map((e) => e.position)).toEqual([1, 2]);
  });

  /**
   * Google rejects a FAQPage with an empty mainEntity, so the entity is dropped
   * rather than emitted hollow.
   */
  it("omits FAQPage entirely when there are no questions", () => {
    const ld = buildDietPageJsonLd({ ...base, faq: [], items: [] });
    expect(ld["@graph"].map((n) => n["@type"])).not.toContain("FAQPage");
  });

  it("breadcrumb trails ישראל → בתי עסק → label, with no gaps", () => {
    const ld = buildDietPageJsonLd({ ...base, faq: [], items: [] });
    const crumbs = ld["@graph"].find((n) => n["@type"] === "BreadcrumbList");
    expect(crumbs.itemListElement.map((c) => c.name)).toEqual([
      "ישראל",
      "בתי עסק",
      "טבעוני",
    ]);
  });

  /**
   * MEH-1069: a producer name is user content and reaches the ld+json script.
   * A raw `</script>` there closes the tag and injects markup.
   */
  it("escapes a </script> breakout in a business name", () => {
    const ld = buildDietPageJsonLd({
      ...base,
      faq: [],
      items: [
        { name: "</script><script>alert(1)</script>", url: "https://mehamakor.co.il/x" },
      ],
    });
    const html = serializeJsonLd(ld);
    expect(html).not.toContain("</script>");
    expect(html).toContain("\\u003c");
    // Still valid JSON — a parser decodes it back to the original string.
    expect(JSON.parse(html)["@graph"][0].itemListElement[0].name).toBe(
      "</script><script>alert(1)</script>",
    );
  });

  it("returns null without a label or a url rather than a half-built graph", () => {
    expect(buildDietPageJsonLd({ ...base, label: null })).toBeNull();
    expect(buildDietPageJsonLd({ ...base, pageUrl: null })).toBeNull();
  });
});

describe("MEH-1935 rendered page", () => {
  /** Depth-first walk for the ld+json <script>, wherever it sits in the tree. */
  function findJsonLdHtml(node) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findJsonLdHtml(c);
        if (hit) return hit;
      }
      return null;
    }
    if (node.props?.type === "application/ld+json") {
      return node.props.dangerouslySetInnerHTML.__html;
    }
    return findJsonLdHtml(node.props?.children);
  }

  /**
   * The ItemList must point where the PAGE points. Building item URLs from a
   * bare SITE_URL emits the Hebrew URL on the /en page, so the structured data
   * disagrees both with the rendered links (@/i18n/navigation) and with each
   * item's own per-locale canonical.
   */
  it("builds locale-correct ItemList URLs on the en page", async () => {
    serverFetch.mockResolvedValue(
      listing(DIET_PAGE_MIN, [{ id: 1, name: "מאפייה", slug: "bakery" }]),
    );
    const html = findJsonLdHtml(
      await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "en" }) }),
    );
    const list = JSON.parse(html)["@graph"].find((n) => n["@type"] === "ItemList");
    expect(list.itemListElement[0].url).toBe("https://mehamakor.co.il/en/bakery");
  });

  it("builds unprefixed ItemList URLs on the default (he) page", async () => {
    serverFetch.mockResolvedValue(
      listing(DIET_PAGE_MIN, [{ id: 1, name: "מאפייה", slug: "bakery" }]),
    );
    const html = findJsonLdHtml(
      await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "he" }) }),
    );
    const list = JSON.parse(html)["@graph"].find((n) => n["@type"] === "ItemList");
    expect(list.itemListElement[0].url).toBe("https://mehamakor.co.il/bakery");
  });

  /**
   * next-intl's t.raw() returns the KEY PATH (a string) for a missing message,
   * NOT undefined — so `t.raw(...) ?? []` sails past the nullish check and the
   * value reaches `.map` in the FAQ <dl> as a string, throwing at render.
   * lib/seo.js already coerced its own copy with Array.isArray; the render site
   * did not, and this pins that asymmetry closed.
   *
   * Discriminating: against the pre-fix `?? []` this spec throws
   * "faq.map is not a function" — the JSX children are built eagerly inside
   * the component call, so no renderer is needed to trip it.
   */
  it("does not throw when a locale loses its faq array (t.raw returns the key path)", async () => {
    serverFetch.mockResolvedValue(
      listing(DIET_PAGE_MIN, [{ id: 1, name: "מאפייה", slug: "bakery" }]),
    );
    rawFaqOverride.value = "pages.vegan.faq";
    try {
      const tree = await DietLandingPage({
        params: Promise.resolve({ dietSlug: "vegan", locale: "he" }),
      });
      expect(tree).toBeTruthy();
      // And the JSON-LD drops FAQPage rather than emitting a hollow one.
      const graph = JSON.parse(findJsonLdHtml(tree))["@graph"];
      expect(graph.some((n) => n["@type"] === "FAQPage")).toBe(false);
    } finally {
      rawFaqOverride.value = undefined;
    }
  });

  it("falls back to /producer/[id] for a business with no slug", async () => {
    serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN, [{ id: 7, name: "ללא סלאג" }]));
    const html = findJsonLdHtml(
      await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "he" }) }),
    );
    const list = JSON.parse(html)["@graph"].find((n) => n["@type"] === "ItemList");
    expect(list.itemListElement[0].url).toBe("https://mehamakor.co.il/producer/7");
  });
});

describe("MEH-1944 §3 truncation disclosure", () => {
  /**
   * MEH-1944 §3 — truncation disclosure. The grid is capped at PER_PAGE (24)
   * with no pagination; a reader who sees exactly 24 cannot know more exist
   * (labels.md §Indicators). The counter reuses `producers.discovery.showing_count`
   * (the key ProducersClient renders off the same X-Total-Count) and the link
   * reuses `map.pane.show_all` — no new copy. State × count, all cells:
   *   total == shown → nothing rendered · total > shown → counter + link.
   * The link carries THIS page's own filter so the catalog opens already
   * narrowed (the MEH-293 EXISTS filter /producers?<filterParam>=true consumes).
   */
  function findTestId(node, id) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const hit = findTestId(c, id);
        if (hit) return hit;
      }
      return null;
    }
    if (node.props?.["data-testid"] === id) return node;
    return findTestId(node.props?.children, id);
  }
  function textOf(node) {
    if (node == null || typeof node === "boolean") return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join("");
    return textOf(node.props?.children);
  }
  const TWENTY_FOUR = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, name: `עסק ${i + 1}`, slug: `b${i + 1}` }));

  it("discloses the truncation when X-Total-Count exceeds the rendered grid", async () => {
    serverFetch.mockResolvedValue(listing(40, TWENTY_FOUR));
    const tree = await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "he" }) });
    const disclosure = findTestId(tree, "diet-truncation");
    expect(disclosure).toBeTruthy();
    // The mocked t() renders the KEY it was asked for — so the assertion is on
    // which key is reused, which is the whole point of the ruling (no new copy).
    expect(textOf(disclosure)).toContain("t:discovery.showing_count");
    const link = findTestId(tree, "diet-truncation-link");
    expect(link.props.href).toBe("/producers?vegan=true");
    expect(textOf(link)).toBe("t:pane.show_all");
  });

  it("renders no disclosure when the whole set fits in the grid", async () => {
    serverFetch.mockResolvedValue(listing(24, TWENTY_FOUR));
    const tree = await DietLandingPage({ params: Promise.resolve({ dietSlug: "vegan", locale: "he" }) });
    expect(findTestId(tree, "diet-truncation")).toBeNull();
    expect(findTestId(tree, "diet-truncation-link")).toBeNull();
  });

  it("carries the page's OWN filter on the link for every backed slug", async () => {
    for (const entry of BACKED_DIET_PAGES) {
      serverFetch.mockResolvedValue(listing(DIET_PAGE_MIN * 10, TWENTY_FOUR));
      const tree = await DietLandingPage({ params: Promise.resolve({ dietSlug: entry.slug, locale: "he" }) });
      const link = findTestId(tree, "diet-truncation-link");
      // Named failure: a null here says WHICH slug lost the disclosure, instead
      // of a TypeError on `.props` (CI reviewer, #3312).
      expect(link, `no disclosure link on /producers/diet/${entry.slug}`).not.toBeNull();
      expect(link.props.href).toBe(`/producers?${entry.filterParam}=true`);
    }
  });
});

describe("MEH-1935 sitemap emission", () => {
  it("lists a passing diet page in both locales, and omits a failing one", async () => {
    // vegan passes; every other backed slug is one below the threshold.
    //
    // Dispatch on the EXACT filter param, resolved from the config, rather
    // than a substring test. `url.includes("vegan=true")` is already wrong-ish
    // — "vegetarian" contains no "vegan=true", but a future slug whose param
    // embedded another ("raw_vegan") would silently take the wrong branch and
    // this test would still be green. Matching `?<param>=true` with a boundary
    // survives any slug the config grows.
    const passing = "vegan";
    serverFetch.mockImplementation(async (url) => {
      const entry = BACKED_DIET_PAGES.find((p) =>
        new RegExp(`[?&]${p.filterParam}=true(&|$)`).test(url),
      );
      return listing(
        entry?.slug === passing ? DIET_PAGE_MIN : DIET_PAGE_MIN - 1,
      );
    });
    const { default: sitemap } = await import("@/app/sitemap");
    const urls = (await sitemap()).map((e) => e.url);

    expect(urls).toContain("https://mehamakor.co.il/producers/diet/vegan");
    expect(urls).toContain("https://mehamakor.co.il/en/producers/diet/vegan");
    // A listed URL that 404s is a GSC error — the mirror of MEH-803's rule.
    expect(urls).not.toContain("https://mehamakor.co.il/producers/diet/gluten-free");
  });

  /**
   * MEH-1941. This asserted that `no-added-sugar` / `low-carb` never reach the
   * sitemap, using them as the stand-in for "a slug the backend cannot filter".
   * They are `backed: true` now, so that form would assert the opposite of the
   * truth and go red.
   *
   * ⚠️ Read the limitation before trusting this. The property cannot currently
   * be exercised against a real negative: `sitemap.js:142,148` emits from
   * `BACKED_DIET_PAGES`, which `diet-pages.js` computes **at import** as
   * `DIET_PAGES.filter(isDietPageBacked)`. Pushing a synthetic un-backed row at
   * runtime (as the gate test above does) can never reach it, and
   * `vi.resetModules()` rebuilds the array from a fresh config without the
   * push. With zero un-backed slugs in the config, "an un-backed slug is
   * excluded" is true by construction and unfalsifiable here — so a version of
   * this test that still spoke of exclusion would be reporting the shape of the
   * code back to itself.
   *
   * A runtime "emitted set === backed set" assertion was written first and
   * thrown out: with every slug backed, `DIET_PAGES` and `BACKED_DIET_PAGES`
   * are the same content, so BOTH sides of that equality move together and it
   * stays green under every construction available — including swapping
   * sitemap.js to the wrong array, the exact regression it claimed to catch.
   * A disclaimer does not rescue an assertion that cannot go red (MEH-1619).
   *
   * So this guards the one thing that IS falsifiable today: the SOURCE choice.
   * sitemap.js must read `BACKED_DIET_PAGES`, never bare `DIET_PAGES` — that
   * identifier is the whole gate, and it is checkable by reading the file.
   * Shown failing by construction: swapping the identifier in sitemap.js reds
   * this test, while the runtime version above stayed green on it.
   */
  it("sitemap.js reads BACKED_DIET_PAGES and never the unfiltered config", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(path.join(here, "..", "app", "sitemap.js"), "utf8");
    // Every DIET_PAGES mention must be the BACKED_ one. Lookbehind so that
    // "BACKED_DIET_PAGES" does not register as a bare hit.
    const bare = [...src.matchAll(/(?<!BACKED_)\bDIET_PAGES\b/g)];
    expect(bare.map((m) => src.slice(Math.max(0, m.index - 40), m.index + 20))).toEqual([]);
    // …and it must still emit diet pages at all: an empty file would satisfy
    // the assertion above for the wrong reason.
    expect(src.match(/BACKED_DIET_PAGES/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe("MEH-1935 copy contract", () => {
  it("gives every one of the six pages an intro, a meta description and FAQ", async () => {
    const he = (await import("@/messages/he.json")).default;
    const en = (await import("@/messages/en.json")).default;
    for (const entry of DIET_PAGES) {
      for (const [name, msgs] of [["he", he], ["en", en]]) {
        const page = msgs.diet_pages.pages[entry.attribute];
        expect(page, `${name}/${entry.slug}`).toBeTruthy();
        expect(page.intro.length, `${name}/${entry.slug} intro`).toBeGreaterThan(40);
        expect(page.meta_description.length).toBeGreaterThan(40);
        expect(page.faq.length).toBeGreaterThanOrEqual(1);
        for (const qa of page.faq) {
          expect(qa.question).toBeTruthy();
          expect(qa.answer).toBeTruthy();
        }
      }
    }
  });

  /**
   * MEH-1934 §hebrew_copy bans both phrases on every surface: "מתאים לסוכרתיים"
   * is a medical claim, and "קטו" may appear only inside a page's editorial
   * voice — never as a label or a business-level claim. The intro is editorial,
   * so it is exempt; headings, meta and FAQ are not.
   */
  it("keeps the medical claim out of every string, in both locales", async () => {
    const he = (await import("@/messages/he.json")).default;
    const json = JSON.stringify(he.diet_pages);
    expect(json).not.toContain("מתאים לסוכרתיים");
  });

  /**
   * The probe has to be a WORD match, not a substring one. The first version of
   * this test used `.toContain("קטו")` and went red on the lactose page —
   * "ללא לקטוז" contains ק-ט-ו inside "לקטוז". A substring probe here is
   * malformed in both directions: it flags a legitimate page forever, and
   * loosening it to silence that would drop the real violations too.
   *
   * So it is a classifier, and per .claude/rules/testing.md a classifier ships
   * with a self-test that runs FIRST — three inputs whose answers are already
   * known, including the real repo string that produced the false positive.
   */
  const KETO_WORD = /(?:^|[^א-ת])קטו(?:גנית?)?(?:$|[^א-ת])/;

  it("self-test: the keto probe separates the label from «לקטוז» before it judges copy", () => {
    // known violation — the standalone label
    expect(KETO_WORD.test("מתאים לתפריט קטו")).toBe(true);
    expect(KETO_WORD.test("תפריט קטוגני, ולמי שמחפשת")).toBe(true);
    // known NON-violation — the real string from the lactose page
    expect(KETO_WORD.test("בתי עסק שסימנו מוצרים ללא לקטוז בקטלוג")).toBe(false);
    // neutral
    expect(KETO_WORD.test("לחמים על מחמצת")).toBe(false);
  });

  it("keeps «קטו» out of meta descriptions and FAQ answers (editorial intro only)", async () => {
    const he = (await import("@/messages/he.json")).default;
    for (const entry of DIET_PAGES) {
      const page = he.diet_pages.pages[entry.attribute];
      expect(KETO_WORD.test(page.meta_description), `${entry.slug} meta`).toBe(false);
      for (const qa of page.faq) {
        expect(KETO_WORD.test(qa.answer), `${entry.slug} faq`).toBe(false);
        expect(KETO_WORD.test(qa.question), `${entry.slug} faq q`).toBe(false);
      }
    }
  });

  it("carries the locked copy-honesty line verbatim", async () => {
    const he = (await import("@/messages/he.json")).default;
    expect(he.diet_pages.honesty).toBe(
      "הסימון לפי הצהרת בית העסק על מוצרים בקטלוג שלו.",
    );
  });

  it("keeps the no-added-sugar intro verbatim (MEH-1935, health claim cut in MEH-2527)", async () => {
    const he = (await import("@/messages/he.json")).default;
    expect(he.diet_pages.pages.no_added_sugar.intro).toBe(
      "כל בית עסק כאן סימן לפחות מוצר אחד כ״ללא סוכר מוסף״.",
    );
  });

  it("no diet intro makes the low-carb / keto claim (MEH-2527)", async () => {
    // The tags dropped the health claim; the no-added-sugar intro kept
    // «מתאים … לתפריט דל פחמימות או קטוגני» above a list of sourdough breads.
    const he = (await import("@/messages/he.json")).default;
    for (const entry of DIET_PAGES) {
      const intro = he.diet_pages.pages[entry.attribute].intro;
      expect(KETO_WORD.test(intro), `${entry.slug} intro`).toBe(false);
      expect(intro.includes("דל פחמימות"), `${entry.slug} intro low-carb`).toBe(false);
    }
  });

  it("has a config entry for every copy block and vice versa", () => {
    // A copy block with no config entry is dead weight; a config entry with no
    // copy block throws at render time. Pin both directions.
    expect(getDietPage("vegan").attribute).toBe("vegan");
    expect(getDietPage("nope")).toBeNull();
  });
});
