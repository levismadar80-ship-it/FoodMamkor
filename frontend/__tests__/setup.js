import "@testing-library/jest-dom";
import { beforeEach, vi } from "vitest";
import { _resetExistenceLookup } from "../lib/existence-lookup";
import "./helpers/waitfor-last-check";
import { installStallReport } from "./helpers/stall-report";
import { installRepeatedLines } from "./helpers/repeated-lines";
import { installWindowWords } from "./helpers/window-words";

// A failed test reports sampled timer lateness (stall-report.js).
installStallReport();

// A window left open with too much explaining text fails its test (window-words.js).
installWindowWords();

// A sentence left on screen three times fails its test (repeated-lines.js).
installRepeatedLines();

// MEH-4605: the middleware's existence-lookup cache and timeout breaker live
// at module level; many tests mock fetch differently for the same slug.
beforeEach(() => {
  _resetExistenceLookup();
});

// A form's unsent text outlives the form (lib/use-kept-draft.js), so the next
// test in the file would find it. Imported here and not at the top: a module
// loaded before a test file's vi.mock keeps the real imports.
beforeEach(async () => {
  (await import("../lib/use-kept-draft")).forgetKeptDrafts();
});

// The filter panel's numbers are shared for a few seconds between callers of
// the same list (lib/use-facet-counts.js); each test asks afresh.
beforeEach(async () => {
  (await import("../lib/use-facet-counts")).resetFacetCountsShare();
});

// MEH-729: jsdom omits a few browser APIs that components touch during
// render/interaction. Stub them globally so unit tests don't each have to.
// These are environment shims, not behavioural mocks — no component logic
// is changed.

// `window.matchMedia` — used by getWhatsAppHref() desktop detection.
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

// `Element.prototype.scrollIntoView` — called by the settings page tab nav.
// `Element.prototype.scrollTo` — ChipScrollRow scrolls the active chip into
// view (/favorites mounts one since MEH-2560).
if (!Element.prototype.scrollTo) {
  Element.prototype.scrollTo = vi.fn();
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

// MEH-2579: app/ and components/ take Link from `@/i18n/navigation` (so an
// /en reader keeps /en). That module calls next-intl's createNavigation, whose
// next/navigation import does not resolve in jsdom. Default stand-in: Link
// renders the same plain <a href> next/link does, so DOM assertions are
// unchanged; a test that needs other behaviour still vi.mock()s the module
// in its own file, which overrides this one.
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  const toHref = (href) =>
    typeof href === "string"
      ? href
      : `${href?.pathname ?? ""}${href?.query ? `?${new URLSearchParams(href.query)}` : ""}${href?.hash ? `#${href.hash}` : ""}`;
  const Link = React.forwardRef(function Link({ href, children, prefetch, locale, scroll, replace, shallow, ...rest }, ref) {
    return React.createElement("a", { href: toHref(href), ...rest, ref }, children);
  });
  const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
  return {
    Link,
    redirect: vi.fn(),
    usePathname: () => "/",
    useRouter: () => router,
    getPathname: ({ href }) => toHref(href),
  };
});

// MEH-3987: `cacheLife` and `cacheTag` (next/cache) throw outside a Next build with
// `cacheComponents`. Files that are cached (`"use cache"`: app/sitemap.js,
// lib/llms-text.js, the locale layout) call them; under vitest the
// directive is a plain string and the calls are no-ops. A test that needs
// another part of next/cache still vi.mock()s it in its own file.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal()),
  cacheLife: () => {},
  cacheTag: () => {},
}));
