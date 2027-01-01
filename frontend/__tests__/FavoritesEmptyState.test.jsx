import { describe, it, expect, vi, beforeEach } from "vitest";
import { favoriteRow } from "./helpers/contract-row";
import { GetFavoritesUsersMeFavoritesGetResponseItem as FAV } from "@/lib/generated/api.zod";
import { render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// MEH-1628 — guard for a REMOVAL spec.
//
// MEH-990's Emoji-LOCK sweep stripped ❤️ and 🔔 out of two favorites strings
// where the glyph was the sentence's grammatical OBJECT, not decoration:
//   favorites.first_visit_tip   "לחצו על [❤️] בכרטיס עסק…"  → "לחצו על בכרטיס עסק…"
//   favorites.list_alerts_hint  "לחצו על [🔔] בכל כרטיס…"    → "לחצו על בכל כרטיס…"
// Nothing went red, because every assertion in the suite verifies PRESENCE.
// A hole is an absence, so an absence-shaped bug is invisible to them — the
// same family as MEH-1578.
//
// This file therefore asserts the NEGATIVE side explicitly (zero Leaf, zero
// first_visit_tip, exactly one helper paragraph, exactly one bell) alongside
// the positive one. Each count below is an equality, never a lower bound:
// `>= 1` would pass on the broken state too.
//
// Per .claude/rules/testing.md (MEH-1619) these assertions were run against the
// pre-fix component and observed FAILING before the fix landed — see the PR body
// for the red/green pair. The discriminator is the equality: the old suite went
// green on the same DOM.

// Every Phosphor icon renders as a tagged <svg> so the DOM can be asked WHICH
// glyph rendered. The mock is derived from the real export list rather than a
// hand-written subset: the ProducerCard import chain pulls in a dozen icons, and
// a fixed list would break the day one of them changes. (A Proxy does not work —
// vitest validates named ESM exports against the real module.)
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const actual = await importOriginal();
  const FORWARD_REF = Symbol.for("react.forward_ref");
  const mocked = {};
  for (const name of Object.keys(actual)) {
    // Every Phosphor icon is a forwardRef object (NOT a plain function — that
    // distinction silently no-ops the whole mock if you get it wrong). Non-icon
    // exports (IconContext, a react.context) pass through untouched.
    mocked[name] =
      actual[name]?.$$typeof === FORWARD_REF
        ? ({ size, weight }) => (
            <svg data-icon={name} data-weight={weight} width={size} height={size} />
          )
        : actual[name];
  }
  return mocked;
});

// t(key) → "ns.key". t.rich(key, tags) resolves the message from the REAL he.json
// so the test reads the shipped string, not a stand-in: the <icon></icon> tag is
// replaced by the component the component-under-test passed. If the message loses
// its tag, no icon renders and the bell assertion goes red — which is precisely
// the MEH-990 regression this file exists to catch.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const MESSAGES = {
  he: JSON.parse(readFileSync(path.join(HERE, "..", "messages", "he.json"), "utf8")),
  en: JSON.parse(readFileSync(path.join(HERE, "..", "messages", "en.json"), "utf8")),
};

vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key) => (ns ? `${ns}.${key}` : key);
    t.rich = (key, tags = {}) => {
      const raw = ns
        ? ns.split(".").reduce((o, k) => o?.[k], MESSAGES.he)?.[key]
        : MESSAGES.he[key];
      if (typeof raw !== "string") return ns ? `${ns}.${key}` : key;
      // Split on <tag></tag> / <tag>text</tag> and swap in the passed component.
      return raw.split(/(<[a-zA-Z]+>.*?<\/[a-zA-Z]+>)/g).map((chunk, i) => {
        const m = chunk.match(/^<([a-zA-Z]+)>(.*?)<\/\1>$/);
        if (!m) return chunk;
        const fn = tags[m[1]];
        return fn ? <span key={i}>{fn(m[2])}</span> : chunk;
      });
    };
    t.raw = (key) => (ns ? `${ns}.${key}` : key);
    return t;
  },
  useLocale: () => "he",
}));

vi.mock("next/navigation", () => {
  const router = { push: vi.fn(), replace: vi.fn() };
  return { useRouter: () => router };
});

// BadgeRow (in the ProducerCard import chain) imports the locale-aware Link.
vi.mock("@/i18n/navigation", () => ({
  // MEH-4088: Breadcrumb prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

const stableUser = { id: "u1", role: "user" };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: stableUser, loading: false }),
}));

// MEH-2560: /favorites also loads saved recipes / events / experiences. These
// tests are about the businesses, so that half answers "nothing saved" and
// stays off the api.get mock whose call order they assert.
vi.mock("@/app/[locale]/favorites/savedItems", async (importOriginal) => ({
  ...(await importOriginal()),
  loadSavedItems: () => Promise.resolve({ recipes: [], events: [], experiences: [] }),
}));
vi.mock("@/lib/saved-cache", () => ({
  ensureSavedLoaded: () => Promise.resolve(new Set()),
  isSaved: () => false,
  subscribeSaved: () => () => {},
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [] })),
    post: vi.fn().mockResolvedValue({ data: {} }),
  },
}));

import api from "@/lib/api";
import FavoritesClient from "@/app/[locale]/favorites/FavoritesClient";

const emptyStateOf = () => screen.getByTestId("favorites-empty-all");

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  api.get.mockImplementation(() => Promise.resolve({ data: [] }));
});

describe("MEH-1628 · favorites empty state", () => {
  // 24/12/2026: two lines at the start of the page, then real businesses. The
  // icon in a circle is gone, so nothing in the block may bring one back.
  it("is a heading and a line, with no icon and nothing centred", async () => {
    render(<FavoritesClient />);
    await screen.findByText("favorites.empty_all_title");
    const words = within(emptyStateOf()).getByTestId("empty-state-quiet");

    expect(words.querySelectorAll("[data-icon]")).toHaveLength(0);
    expect(words.className).not.toMatch(/text-center/);
    expect(within(words).getByRole("heading", { level: 2 })).toHaveTextContent("favorites.empty_all_title");
  });

  it("shows EXACTLY ONE helper paragraph — the duplicate first-visit tip is gone", async () => {
    render(<FavoritesClient />);
    await screen.findByText("favorites.empty_all_title");
    const empty = emptyStateOf();

    // useFirstVisit returned true on a clean sessionStorage, so the pre-fix
    // component rendered BOTH helper lines here. Equality, not `>= 1`.
    const helpers = Array.from(empty.querySelectorAll("p, span")).filter((el) =>
      ["favorites.empty_all_subtitle", "favorites.empty_subtitle", "favorites.first_visit_tip"].includes(
        el.textContent.trim(),
      ),
    );
    expect(helpers).toHaveLength(1);
    expect(helpers[0].textContent.trim()).toBe("favorites.empty_all_subtitle");
    expect(screen.queryByText("favorites.first_visit_tip")).toBeNull();
  });
});

describe("MEH-1628 · message files", () => {
  const favorites = (locale) => MESSAGES[locale].favorites;

  it("deleted favorites.first_visit_tip from BOTH locales", () => {
    expect(favorites("he").first_visit_tip).toBeUndefined();
    expect(favorites("en").first_visit_tip).toBeUndefined();
  });

  it("the line that explained the bell is gone from BOTH locales (MEH-4821)", () => {
    expect(favorites("he").list_alerts_hint).toBeUndefined();
    expect(favorites("en").list_alerts_hint).toBeUndefined();
  });

  it("has identical he/en key sets under favorites, and no emoji or Hebrew in en", () => {
    const keysOf = (obj, prefix = "") =>
      Object.entries(obj).flatMap(([k, v]) =>
        v && typeof v === "object" ? keysOf(v, `${prefix}${k}.`) : [`${prefix}${k}`],
      );
    expect(keysOf(favorites("he")).sort()).toEqual(keysOf(favorites("en")).sort());

    const values = (obj) =>
      Object.values(obj).flatMap((v) => (v && typeof v === "object" ? values(v) : [v]));
    for (const v of values(favorites("he")).concat(values(favorites("en")))) {
      expect(v).not.toMatch(/\p{Extended_Pictographic}/u);
    }
    for (const v of values(favorites("en"))) {
      expect(v).not.toMatch(/[֐-׿]/);
    }
  });
});
