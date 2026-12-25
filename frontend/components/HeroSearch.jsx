// @ts-check
"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
// MEH-1975: the LOCALE-AWARE Link and router, not plain next/link + next/navigation.
// routing.js sets localePrefix "as-needed" with defaultLocale "he", so Hebrew
// lives at /producers and English at /en/producers. A hardcoded "/producers"
// href therefore works in Hebrew and silently drops an English visitor onto
// the Hebrew route — the /en-stays-broken shape workflow.md cites from
// MEH-1721. Caught by the CI reviewer on #2758; my first version used plain
// next/link on the strength of a sibling file doing the same, which is
// precedent, not verification.
import { Link, useRouter } from "@/i18n/navigation";
import { MagnifyingGlass, ClockCounterClockwise, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { notifyClientStore, useMediaQuery, useStoredValue } from "@/lib/use-client-store";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { useRotatingSearchExample } from "@/lib/use-search-examples";
import { categoryLabel } from "@/lib/category-label";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import { useApi } from "@/lib/use-api";
import { popularSearchCategories } from "@/lib/home-categories";
import api from "@/lib/api";
import { highlightMatch } from "@/lib/highlight-match";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { avatarInitial } from "@/components/ui/Avatar";
import { OfferLine, offerPath, offersOf } from "@/components/SearchOffers";
import { AssistantRow } from "@/components/AssistantButton";
import SearchCorrectionNote from "@/components/SearchCorrectionNote";
import { producerPath } from "@/lib/producer-path";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import IconButton from "@/components/ui/IconButton";
import { useCityLabel } from "@/lib/place-names-context";
import { SkeletonRows } from "@/components/Skeleton";

/**
 * HeroSearch — hero autocomplete for the homepage (MEH-99).
 *
 * Routes to /producers?q= on submit.
 *
 * Two dropdown states:
 *   empty + focused + recent exist    → recent searches (🕐, localStorage)
 *   ≥2 chars typed                    → live autocomplete (producers / categories / cities)
 * MEH-3257: never use search-log trends. Approved static category shortcuts
 * may appear for an empty query even without recent searches.
 *
 * MEH-1684: the submit control is a CIRCLE (rounded-full) — it is the single
 * filled-primary control of the hero zone now that the "גלו בתי עסק" button is
 * gone from the chips row. Optional `placeholders` (array) rotates example
 * queries every ROTATE_MS; rotation pauses on focus/typing and never starts
 * under prefers-reduced-motion (the first string stays put).
 */

// --- Recent searches helpers (localStorage) ---
const RECENT_KEY = "mehamakor_recent_searches";
const MAX_RECENT = 5;
const DEBOUNCE_MS = 300;
const MAX_PER_SECTION = 5;
// 24/12/2026: products sit under the businesses, a few only.
const MAX_PRODUCTS = 3;
// Businesses offered under a search that found nothing.
const NO_RESULTS_BUSINESSES = 3;
// MEH-1685: total visible suggestions across ALL sections (Baymard choice-
// paralysis threshold). Three sections × MAX_PER_SECTION used to reach 15.
// The cap trims rows, never whole sections — see allocateCaps.
const MAX_TOTAL_MOBILE = 8;
const MAX_TOTAL_DESKTOP = 10;
// MEH-1685: thumbnail renders at 40px; 80px delivered = 2× for retina.
const THUMB_PX = 80;
const EMPTY_RESULT = { producers: [], products: [], offers: [], cities: [], categories: [], forQuery: null, forAsTyped: false, failed: false };

/**
 * MEH-1685: split a total budget across sections round-robin, so each
 * non-empty section keeps at least one row before any section gets a second.
 * Pure. `counts` = rows available per section (already ≤ perSection).
 *   allocateCaps([5, 5, 5], 8)  → [3, 3, 2]
 *   allocateCaps([5, 5, 5], 10) → [4, 3, 3]
 *   allocateCaps([1, 5, 0], 8)  → [1, 5, 0]
 */
function allocateCaps(counts, total) {
  const caps = counts.map(() => 0);
  let left = total;
  let progressed = true;
  while (left > 0 && progressed) {
    progressed = false;
    for (let i = 0; i < counts.length && left > 0; i++) {
      if (caps[i] < counts[i]) {
        caps[i] += 1;
        left -= 1;
        progressed = true;
      }
    }
  }
  return caps;
}

// How a name answers one typed letter: 0 = a word starts with it, 1 = it is
// inside a word, -1 = not there.
/** @param {string} name @param {string} letter */
function letterRank(name, letter) {
  const text = name.toLocaleLowerCase();
  const typed = letter.toLocaleLowerCase();
  if (text.split(/[\s,&/-]+/).some((word) => word.startsWith(typed))) return 0;
  return text.includes(typed) ? 1 : -1;
}

// One row of the list. On a phone the list is the screen: body-size text, a
// taller row and a hairline between rows instead of the card around them.
const ROW_CLASS =
  "px-3 py-2.5 text-sm cursor-pointer min-h-touch max-md:px-2 max-md:text-base max-md:border-b max-md:border-border";

function readRecentRaw() {
  // eslint-disable-next-line no-restricted-syntax -- a store read: null on the server and while hydrating (lib/use-client-store.js)
  return typeof window !== "undefined" ? localStorage.getItem(RECENT_KEY) : null;
}

function readRecent() {
  try {
    return parseRecent(readRecentRaw());
  } catch {
    return [];
  }
}

/** @param {string[]} list true when storage holds exactly this list */
function recentStored(list) {
  try {
    return readRecentRaw() === JSON.stringify(list);
  } catch {
    return false;
  }
}

/** @param {string | null} raw */
function parseRecent(raw) {
  try {
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

function pushRecent(query) {
  try {
    const prev = readRecent();
    const next = [query, ...prev.filter((q) => q !== query)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return readRecent();
  }
}

function deleteRecent(query) {
  try {
    const next = readRecent().filter((q) => q !== query);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return readRecent();
  }
}

export default function HeroSearch({
  placeholder,
  placeholders,
  srLabel,
  className = "",
  takeFocus = false,
  showEmptyGuide = false,
  fillScreen = false,
  initialValue = "",
  onDraftChange = undefined,
  onSearch = undefined,
  resultsHref = (query) => `/producers?q=${encodeURIComponent(query)}`,
  /** @type {((from: "search" | "no_results") => void) | undefined} */
  onAskAssistant = undefined,
}) {
  const t = useTranslations("search.hero");
  // The two product lines were written with this group (MEH-4019).
  const tProducts = useTranslations("search.smart");
  const tRoot = useTranslations();
  const cityLabel = useCityLabel();
  const router = useRouter();
  // MEH-1078: per-instance ids (useId is SSR-stable) so a transient double-
  // mount of HeroSearch can't collide id="hero-search-input" (duplicate-id-
  // active) or its aria wiring. data-testid stays stable — the specs gate on
  // toHaveCount(1) instead of relying on a unique testid.
  const uid = useId();
  const inputId = `${uid}-input`;
  const listboxId = `${uid}-listbox`;
  const rowId = (i) => `${uid}-row-${i}`;
  const [value, setValue] = useState(initialValue);
  const [results, setResults] = useState(EMPTY_RESULT);
  const [isOpen, setIsOpen] = useState(false);
  // -1: nothing is marked until the keyboard or a pointer marks it, so Enter
  // searches what is typed and never opens a row nobody chose (MEH-4821).
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [keyboardSelected, setKeyboardSelected] = useState(false);
  const [loading, setLoading] = useState(false);
  // MEH-3415: «לחפש בכל זאת» — re-run the query with no keyboard-layout
  // re-read. Any new keystroke clears it (see onChange).
  const [asTyped, setAsTyped] = useState(false);
  const [attempt, setAttempt] = useState(0); // bumped by «נסו שוב» after a failed search
  // MEH-4467: storage read as a store (empty on the server and while
  // hydrating); a write here replaces it for the rest of the visit.
  const storedRecentRaw = useStoredValue(readRecentRaw, null);
  const [recentOverride, setRecentOverride] = useState(/** @type {string[] | null} */ (null));
  // A list that storage took is read back from the store (so another tab's
  // change still arrives); only a list storage refused is held here.
  /** @param {string[]} next */
  const setRecentSearches = (next) => {
    notifyClientStore();
    setRecentOverride(recentStored(next) ? null : next);
  };
  const recentSearches = useMemo(
    () => recentOverride ?? parseRecent(storedRecentRaw),
    [recentOverride, storedRecentRaw]
  );
  const [isFocused, setIsFocused] = useState(false);
  // MEH-1685: viewport drives the total suggestion cap. Starts on the
  // stricter mobile cap; the dropdown only renders after typing, i.e. after
  // the effect below has measured, so there is no SSR/hydration exposure.
  // REUSES: components/BackToTop.jsx:45 — same md (768px) breakpoint read.
  const isDesktop = useMediaQuery("(min-width: 768px)") === true;
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const activePlaceholder = useRotatingSearchExample(placeholders, {
    paused: isFocused || value !== "",
    fallback: placeholder,
  });

  // Under two characters there is no autocomplete: drop the last answer
  // during render (MEH-4467), so typing back up to two characters never
  // shows an older query's rows.
  if (value.trim().length < 2 && results !== EMPTY_RESULT) setResults(EMPTY_RESULT);

  // Debounced autocomplete fetch.
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const handle = setTimeout(() => {
      setLoading(true);
      api
        .get("/search", {
          params: { q, limit: MAX_PER_SECTION, offers: true, ...(asTyped ? { as_typed: true } : {}) },
          signal: controller.signal,
        })
        // MEH-3415: remember which query these results answer, so the
        // correction note never pairs one query's correction with another's
        // text during the debounce.
        .then((r) => {
          if (!controller.signal.aborted) setResults({ ...(r.data || EMPTY_RESULT), forQuery: q, forAsTyped: asTyped });
        })
        // A failed request is marked, so it never reads as «אין תוצאות».
        .catch(() => {
          if (!controller.signal.aborted) setResults({ ...EMPTY_RESULT, forQuery: q, forAsTyped: asTyped, failed: true });
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(handle);
      controller.abort();
    };
  }, [value, asTyped, attempt]);

  const retrySearch = () => {
    setResults(EMPTY_RESULT);
    setAttempt((n) => n + 1);
    inputRef.current?.focus();
  };

  // Outside-click closes dropdown.
  useEffect(() => {
    const handler = (e) => {
      if (!containerRef.current?.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // MEH-1685: the ONE capped view of the results — both the rendered rows and
  // the keyboard model read from it, so arrow keys can never land on a row
  // that was sliced away.
  const trimmed = value.trim();
  const resultsAreCurrent = results.forQuery === trimmed && results.forAsTyped === asTyped;
  const visible = useMemo(() => {
    if (!resultsAreCurrent) return EMPTY_RESULT;
    const producers = results.producers.slice(0, MAX_PER_SECTION);
    const categories = results.categories.slice(0, MAX_PER_SECTION);
    const cities = results.cities.slice(0, MAX_PER_SECTION);
    const offers = offersOf(results).slice(0, MAX_PER_SECTION);
    const products = (results.products || []).slice(0, MAX_PRODUCTS);
    const [pCap, prodCap, oCap, cCap, cityCap] = allocateCaps(
      [producers.length, products.length, offers.length, categories.length, cities.length],
      isDesktop ? MAX_TOTAL_DESKTOP : MAX_TOTAL_MOBILE
    );
    return {
      producers: producers.slice(0, pCap),
      products: products.slice(0, prodCap),
      offers: offers.slice(0, oCap),
      categories: categories.slice(0, cCap),
      cities: cities.slice(0, cityCap),
    };
  }, [results, resultsAreCurrent, isDesktop]);

  // Flat rows for keyboard navigation in autocomplete mode.
  const flatRows = useMemo(() => {
    const rows = [];
    for (const p of visible.producers) {
      rows.push({ kind: "producer", id: p.id, data: p });
    }
    for (const product of visible.products) {
      rows.push({ kind: "product", id: product.id, data: product });
    }
    for (const offer of visible.offers) {
      rows.push({ kind: "offer", id: offer.id, data: offer });
    }
    for (const c of visible.categories) {
      rows.push({ kind: "category", id: c.id, data: c });
    }
    for (const city of visible.cities) {
      rows.push({ kind: "city", id: city, data: city });
    }
    return rows;
  }, [visible]);

  // Empty-state rows (recent searches) as keyboard-navigable options,
  // so the dropdown is one listbox model in both states (ARIA APG combobox).
  // Sapir 13/12 (#6455, kept on the 6576 design 19/12): five categories under
  // the recent searches, read on the first focus only (no request for a
  // visitor who never opens the search), never from search logs.
  const { data: categoriesData } = useApi(isFocused || isOpen ? "/categories" : null);
  const popular = useMemo(
    () => popularSearchCategories(/** @type {{ id: number, name: string, slug?: string | null }[] | undefined} */ (categoriesData)),
    [categoriesData]
  );
  // One letter is too short for the server, so the rows held here are narrowed
  // to it. The fixed list used to stay, with its first row marked: «ח» and
  // Enter opened «ירקות» (MEH-4821).
  const letter = trimmed.length === 1 ? trimmed : "";
  const shownRecent = useMemo(
    () => (letter ? recentSearches.filter((q) => letterRank(q, letter) === 0) : recentSearches),
    [recentSearches, letter]
  );
  const shownCategories = useMemo(() => {
    if (!letter) return popular;
    return /** @type {{ id: number, name: string, slug?: string | null }[]} */ (Array.isArray(categoriesData) ? categoriesData : [])
      .map((c) => ({ c, rank: letterRank(categoryLabel(tRoot, c), letter) }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MAX_PER_SECTION)
      .map(({ c }) => c);
  }, [popular, categoriesData, letter, tRoot]);
  const emptyRows = useMemo(
    () => [
      ...shownRecent.map((q) => ({ kind: "recent", id: q, data: q })),
      ...shownCategories.map((c) => ({ kind: "category", id: c.id, data: c })),
    ],
    [shownRecent, shownCategories]
  );

  // Derived open/mode flags (used by both the keyboard handler and render).
  const isAutocomplete = trimmed.length >= 2;
  const hasAutoResults = flatRows.length > 0;
  // Sapir 22/12 (Baymard «no results»: offer related paths, not only advice):
  // a search that found nothing offers the same five categories and the first
  // businesses of the catalog, read only then. A failed read offers nothing.
  const answered = isOpen && isAutocomplete && !loading && resultsAreCurrent;
  const searchFailed = answered && Boolean(results.failed);
  const foundNothing = answered && !results.failed && !hasAutoResults;
  const { data: catalogData } = useApi(foundNothing ? `/producers?limit=${NO_RESULTS_BUSINESSES}` : null);
  const suggestRows = useMemo(
    () => [
      ...popular.map((c) => ({ kind: "category", id: c.id, data: c })),
      .../** @type {any[]} */ (Array.isArray(catalogData) ? catalogData : [])
        .slice(0, NO_RESULTS_BUSINESSES)
        .map((p) => ({ kind: "producer", id: p.id, data: p })),
    ],
    [popular, catalogData]
  );
  const showAutocomplete = isOpen && isAutocomplete;
  const corrected = answered && !asTyped ? results.corrected_query : null;
  // «לחפש «…»» leads the list while typing: the visible way to search the words
  // as they are. Not beside a note that already carries that way out.
  const queryRows = isOpen && trimmed && !corrected && !foundNothing && !searchFailed
    ? [{ kind: "query", id: "query", data: trimmed }]
    : [];
  const showEmpty = isOpen && !isAutocomplete && emptyRows.length + queryRows.length > 0;
  const showGuide = showEmptyGuide && !trimmed && recentSearches.length === 0;
  // The single set of rows the arrow keys + activedescendant address.
  const navRows = foundNothing ? suggestRows : [...queryRows, ...(showAutocomplete ? flatRows : showEmpty ? emptyRows : [])];

  // The answer can take the «לחפש «…»» row away, and the marked index would then
  // name a row nobody chose: Enter would open the first business or category.
  const rowsMode = `${queryRows.length}|${foundNothing}`;
  const [markedMode, setMarkedMode] = useState(rowsMode);
  if (markedMode !== rowsMode) {
    setMarkedMode(rowsMode);
    setHighlightIdx(-1);
    setKeyboardSelected(false);
  }
  // A stale highlight must never turn into a selection of the first suggestion.
  if (highlightIdx >= navRows.length && highlightIdx !== -1) {
    setHighlightIdx(-1);
    setKeyboardSelected(false);
  }

  // Unified selection dispatch — autocomplete rows navigate, query rows search.
  const selectRow = (row) => {
    if (row.kind === "recent" || row.kind === "query") {
      submitRaw(row.data);
    } else {
      navigate(row);
    }
  };

  const handleFocus = () => {
    setIsOpen(true);
    setHighlightIdx(-1);
    setKeyboardSelected(false);
    // MEH-1684: freeze the rotating placeholder for as long as the field is
    // focused (blur re-arms it — see handleBlur).
    setIsFocused(true);
  };

  const submitRaw = (q = value.trim(), unscoped = false) => {
    if (!q) { onSearch?.(""); return; }
    const next = pushRecent(q);
    setRecentSearches(next);
    setValue(q);
    setIsOpen(false);
    if (onSearch) onSearch(q);
    else router.push(unscoped ? `/producers?q=${encodeURIComponent(q)}` : resultsHref(q));
  };

  const navigate = (row) => {
    setIsOpen(false);
    if (row.kind === "producer") {
      const path = producerPath(row.data);
      router.push(path);
    } else if (row.kind === "product") {
      // The business page opens the product's own sheet for `?product=`.
      const { id, producer_id, producer_slug } = row.data;
      const path = producerPath({ slug: producer_slug, id: producer_id });
      const query = `?product=${encodeURIComponent(id)}`;
      // Already on that business's page: a same-path push closes nothing and
      // the page has read its `?product=`, so load it again.
      const here = decodeURI(window.location.pathname);
      if (here.endsWith(decodeURI(path))) window.location.assign(window.location.pathname + query);
      else router.push(path + query);
    } else if (row.kind === "offer") {
      router.push(offerPath(row.data));
    } else if (row.kind === "category") {
      submitRaw(row.data.name);
    } else if (row.kind === "city") {
      // On /en the search page is asked for the town by the name on the row;
      // the server reads it as the stored one (MEH-3637).
      submitRaw(cityLabel(row.data), true);
    }
  };

  const handleKeyDown = (e) => {
    if (!isOpen) {
      if (e.key === "Enter") {
        e.preventDefault();
        submitRaw();
      }
      return;
    }

    // One keyboard model for both dropdown states (autocomplete + recent):
    // ArrowUp/Down move the active option; Enter selects it or submits typed text,
    // Escape closes, Delete removes the active recent query (APG combobox).
    if (navRows.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setKeyboardSelected(true);
        setHighlightIdx((i) => Math.min(i + 1, navRows.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setKeyboardSelected(true);
        setHighlightIdx((i) => i < 0 ? navRows.length - 1 : Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const row = navRows[highlightIdx];
        if (row && keyboardSelected) {
          selectRow(row);
        } else {
          // Keep direct navigation for an unambiguous exact business name,
          // never for a fuzzy suggestion (including a pointer hovering its row).
          const name = trimmed.toLocaleLowerCase();
          const exact = navRows.filter((r) => r.kind === "producer" && r.data.name?.trim().toLocaleLowerCase() === name);
          if (exact.length === 1) selectRow(exact[0]);
          else submitRaw();
        }
      } else if (e.key === "Escape") {
        setIsOpen(false);
      } else if (e.key === "Delete" && navRows[highlightIdx]?.kind === "recent") {
        e.preventDefault();
        const next = deleteRecent(navRows[highlightIdx].data);
        setRecentSearches(next);
        const left = letter ? next.filter((q) => letterRank(q, letter) === 0) : next;
        setHighlightIdx((i) => Math.min(i, queryRows.length + left.length - 1));
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      submitRaw();
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  // In the phone's full-screen sheet the list is the screen itself: a shadowed
  // card there was a box in a box, scrolling inside a page that scrolls. It
  // stays opaque and at least a screen tall, so nothing of the sheet shows
  // through, and its padding lets the last row clear the keyboard.
  const panelClass = `absolute top-full mt-2 inset-x-0 text-start ${
    fillScreen
      ? "bg-background min-h-dvh pb-[45dvh] md:min-h-0 md:pb-0 md:bg-surface md:border md:border-border md:rounded-md md:shadow-xl"
      : "bg-surface border border-border rounded-md shadow-xl"
  }`;
  let cursor = 0;
  const queryRow = queryRows.length > 0 && (
    <Row
      key="query"
      id={rowId(cursor++)}
      active={highlightIdx === 0}
      onSelect={() => submitRaw()}
      onHover={() => setHighlightIdx(0)}
    >
      <span className="flex items-center gap-3 min-w-0 text-primary font-medium" data-testid="hero-search-query">
        <MagnifyingGlass size={20} weight="regular" aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 break-words">{t.rich("search_typed", { query: trimmed, bdi: (chunks) => <bdi>{chunks}</bdi> })}</span>
      </span>
    </Row>
  );

  return (
    <>
    <div ref={containerRef} className={`${fillScreen ? "md:relative" : "relative"} flex items-center gap-2 min-w-0 ${className}`}>
      {srLabel && (
        <label htmlFor={inputId} className="sr-only">
          {srLabel}
        </label>
      )}
      <input
        ref={inputRef}
        id={inputId}
        data-testid="hero-search"
        // MEH-3080: the header's search sheet opens with the field ready to
        // type in; useDialogFocus moves focus to [data-autofocus].
        data-autofocus={takeFocus ? "" : undefined}
        type="text"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onDraftChange?.(e.target.value);
          setAsTyped(false);
          setIsOpen(true);
          setHighlightIdx(-1);
          setKeyboardSelected(false);
        }}
        onFocus={handleFocus}
        // MEH-1684: blur only re-arms the placeholder rotation — the dropdown
        // keeps its own outside-click close (the mousedown handler above), so a
        // click ON a dropdown row is not cut short by a blur-driven close.
        onBlur={() => setIsFocused(false)}
        onKeyDown={handleKeyDown}
        placeholder={activePlaceholder}
        // MEH-1684: `ps-3.5` puts the text's inset from the pill edge on the
        // INPUT, not on the wrapper — the dropdown is inset-x-0 against the
        // wrapper, so padding there would push it out of alignment with the
        // pill (logical prop: RTL start = right).
        className="flex-1 min-w-0 -my-2.5 py-2.5 md:my-0 md:py-0 ps-3.5 bg-transparent outline-none text-text placeholder:text-fg-muted text-base rounded-full"
        autoComplete="off"
        name="q"
        enterKeyHint="search"
        spellCheck={false}
        role="combobox"
        aria-expanded={showAutocomplete || showEmpty}
        aria-autocomplete="list"
        aria-controls={listboxId}
        aria-activedescendant={
          isOpen && highlightIdx >= 0 && navRows.length > 0
            ? rowId(Math.min(highlightIdx, navRows.length - 1))
            : undefined
        }
      />

      {/* Magnifying glass on the end-side (left in RTL) */}
      <IconButton
        onClick={() => submitRaw()}
        // MEH-991 (HOME-05): filled green submit per S14 (was icon-only).
        // MEH-1684: rounded-md → rounded-full. The Airbnb-editorial pill wants a
        // circle riding inside it, and with the "גלו בתי עסק" button gone from
        // the chips row this is the hero zone's ONE filled-primary control.
        // DO NOT add `.focus-ring` here — it sets `outline: none` and swaps in a
        // 40%-opacity PRIMARY ring, which lands on the pill's white fill at
        // ~1.6:1 and fails WCAG 1.4.11's 3:1 for focus indicators. On the cream
        // chips the same ring is fine; on this control the browser default
        // outline is the stronger indicator, so it is deliberately left alone.
        className="shrink-0 text-primary md:bg-action-primary md:hover:bg-action-primary-hover md:text-white rounded-full transition p-1 min-h-touch min-w-touch flex items-center justify-center"
        label={t("submit_aria")}
        data-testid="hero-search-submit"
      >
        <MagnifyingGlass size={24} weight="regular" aria-hidden="true" />
      </IconButton>

      {/* ---- Autocomplete dropdown (≥2 chars) ---- */}
      {showAutocomplete && (
        <div
          data-testid="hero-search-dropdown"
          className={`z-hero-suggestions ${panelClass} md:max-h-[70vh] md:overflow-auto ${fillScreen ? "" : "max-h-[70vh] overflow-auto"}`}
        >
          {corrected && (
            <SearchCorrectionNote
              corrected={corrected}
              original={trimmed}
              onSearchAsTyped={() => {
                setAsTyped(true);
                setLoading(true);
                setHighlightIdx(-1);
                setKeyboardSelected(false);
              }}
            />
          )}
          {/* MEH-1975: a no-results state has to offer a way out, not just
              report absence (NN/g: explain, then give one clear next action).
              This block used to be the bare sentence below — the highest-traffic
              search surface on the site, and a dead end. The same query typed
              here and submitted lands on /producers, which already does this
              well (FilterEmptyState: category chips + clear-all), so the way
              out is simply a door to that surface rather than a new pattern. */}
          {searchFailed && (
            <div className="px-3 py-3">
              <InlineMessage size="xs">{t("search_failed")}</InlineMessage>
              <Button type="button" variant="text" size="sm" className="-ms-3" onClick={retrySearch}>
                {tRoot("error.retry")}
              </Button>
            </div>
          )}
          {foundNothing && (
            <div className="px-3 py-3 max-md:px-2">
              <p className="text-xs text-fg-muted max-md:text-base max-md:text-text">
                {t("no_results_for")} &quot;{trimmed}&quot;
              </p>
              <p className="mt-1 text-xs text-fg-muted max-md:text-sm">{t("no_results_hint")}</p>
              <Link
                href={resultsHref(trimmed)}
                {...(onSearch ? { onNavigate: (event) => { event.preventDefault(); submitRaw(trimmed); } } : {})}
                className="mt-2 inline-block text-xs font-medium text-primary hover:underline max-md:mt-0 max-md:inline-flex max-md:items-center max-md:min-h-touch max-md:text-sm"
              >
                {t("no_results_cta")}
              </Link>
            </div>
          )}

          {/* Right under «no results», before the long lists of suggestions:
              this is where a question helps most (MEH-4821). */}
          {foundNothing && onAskAssistant && <AssistantRow onClick={() => onAskAssistant("no_results")} />}

          {/* Only rows live in the listbox: a note or a link inside it is a
              child a listbox may not have (axe aria-required-children). */}
          {/* Keyed: when the answer swaps the rows for a message, a new list is
              drawn under it; the old one does not slide down the page. */}
          <div key={rowsMode} id={listboxId} role="listbox" aria-label={srLabel || t("submit_aria")}>
          {queryRow && <ul role="presentation">{queryRow}</ul>}
          {foundNothing && popular.length > 0 && (
            <Section title={t("section_categories")} testId="hero-search-no-results-categories">
              {popular.map((c) => {
                const i = cursor++;
                return (
                  <Row
                    key={`suggest-${c.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "category", data: c })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <CategoryLine category={c}><span>{categoryLabel(tRoot, c)}</span></CategoryLine>
                  </Row>
                );
              })}
            </Section>
          )}
          {foundNothing && suggestRows.length > popular.length && (
            <Section title={t("no_results_businesses")} testId="hero-search-no-results-businesses">
              {suggestRows.slice(popular.length).map(({ data: p }) => {
                const i = cursor++;
                return (
                  <Row
                    key={`suggest-${p.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "producer", data: p })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <BusinessLine name={p.name} label={p.name} image={p.images?.[0] ?? p.logo_url} city={p.city} />
                  </Row>
                );
              })}
            </Section>
          )}

          {visible.producers.length > 0 && (
            <Section title={t("section_producers")}>
              {visible.producers.map((p) => {
                const i = cursor++;
                return (
                  <Row
                    key={`prod-${p.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "producer", data: p })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <BusinessLine name={p.name} label={highlightMatch(p.name, trimmed, { inverted: true })} image={p.image} city={p.city} />
                  </Row>
                );
              })}
            </Section>
          )}

          {visible.products.length > 0 && (
            <Section title={tProducts("section_products")} testId="hero-search-products">
              {visible.products.map((product) => {
                const i = cursor++;
                return (
                  <Row
                    key={`product-${product.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "product", data: product })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <div className="font-medium">{highlightMatch(product.name, trimmed, { inverted: true })}</div>
                    <div className="text-xs text-fg-muted mt-0.5">
                      {tProducts("product_by_prefix")} {product.producer_name}
                    </div>
                  </Row>
                );
              })}
            </Section>
          )}

          {visible.offers.length > 0 && (
            <Section title={tRoot("search.offers.heading")} testId="hero-search-offers">
              {visible.offers.map((offer) => {
                const i = cursor++;
                return (
                  <Row
                    key={`offer-${offer.kind}-${offer.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "offer", data: offer })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <OfferLine offer={offer} />
                  </Row>
                );
              })}
            </Section>
          )}

          {visible.categories.length > 0 && (
            <Section title={t("section_categories")}>
              {visible.categories.map((c) => {
                const i = cursor++;
                return (
                  <Row
                    key={`cat-${c.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "category", data: c })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    {/* MEH-3076: on /en the English name (the match is on the Hebrew
                        name, so there is nothing to highlight in it). */}
                    <CategoryLine category={c}>
                      <span>
                        {categoryLabel(tRoot, c) === c.name
                          ? highlightMatch(c.name, trimmed, { inverted: true })
                          : categoryLabel(tRoot, c)}
                      </span>
                    </CategoryLine>
                  </Row>
                );
              })}
            </Section>
          )}

          {visible.cities.length > 0 && (
            <Section title={t("section_cities")}>
              {visible.cities.map((city) => {
                const i = cursor++;
                return (
                  <Row
                    key={`city-${city}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "city", data: city })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    {/* MEH-3080: one span, or the flex-col Row put each part
                        of a highlighted name («בית» «לחם» «הגלילית») on its own line. */}
                    <span>
                      {cityLabel(city) === city ? null : `${cityLabel(city)} · `}
                      {cityLabel(city) === city
                        ? highlightMatch(city, trimmed, { inverted: true })
                        : <bdi lang="he">{highlightMatch(city, trimmed, { inverted: true })}</bdi>}
                    </span>
                  </Row>
                );
              })}
            </Section>
          )}
          </div>
          {(loading || !resultsAreCurrent) && !hasAutoResults && (
            // The rows to come: the same thumbnail, two lines and padding. Under
            // the «לחפש» row, so that row stays put when they go (MEH-4821).
            <SkeletonRows lines={2} thumb="w-10 h-10 rounded-full" rowClassName="px-3 py-2.5" className="py-1" label={t("loading")} />
          )}
        </div>
      )}

      {/* ---- Empty-input dropdown (recent searches) ---- */}
      {showEmpty && (
        <div className={`z-hero-suggestions ${panelClass}`}>
        <div id={listboxId} role="listbox" data-testid="hero-search-discovery">
          {queryRow && <ul role="presentation">{queryRow}</ul>}
          {shownRecent.length > 0 && (
          <Section title={t("recent_heading")} testId="hero-search-history">
            {shownRecent.map((q, j) => {
              const i = queryRows.length + j;
              return (
              <li
                key={q}
                id={rowId(i)}
                role="option"
                aria-selected={i === highlightIdx}
                className={`${ROW_CLASS} flex items-center justify-between max-md:py-0.5 ${
                  i === highlightIdx ? "bg-green-50 text-primary" : "text-text hover:bg-green-50/50"
                }`}
                onMouseEnter={() => setHighlightIdx(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submitRaw(q);
                }}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <ClockCounterClockwise
                    size={20}
                    className="text-fg-muted shrink-0"
                    aria-hidden="true"
                  />
                  {q}
                </span>
                {/* tabIndex -1: not a tab stop inside the option; keyboard
                    users remove via the Delete key (handleKeyDown). */}
                <Pressable
                  type="button"
                  tabIndex={-1}
                  className="text-fg-muted hover:text-text p-1.5 min-h-touch min-w-touch flex items-center justify-center"
                  aria-label={t("remove_recent_aria", { q })}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setRecentSearches(deleteRecent(q));
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </Pressable>
              </li>
              );
            })}
          </Section>
          )}
          {shownCategories.length > 0 && (
            <Section title={t("section_categories")} testId="hero-search-categories">
              {shownCategories.map((c, j) => {
                const i = queryRows.length + shownRecent.length + j;
                return (
                  <Row
                    key={`popular-${c.id}`}
                    id={rowId(i)}
                    active={i === highlightIdx}
                    onSelect={() => navigate({ kind: "category", data: c })}
                    onHover={() => setHighlightIdx(i)}
                  >
                    <CategoryLine category={c}>
                      <span data-testid="hero-search-popular">
                        {letter ? highlightMatch(categoryLabel(tRoot, c), letter, { inverted: true }) : categoryLabel(tRoot, c)}
                      </span>
                    </CategoryLine>
                  </Row>
                );
              })}
            </Section>
          )}
        </div>
        {/* Outside the listbox, which may hold only options. */}
        {onAskAssistant && <AssistantRow onClick={() => onAskAssistant("search")} />}
        </div>
      )}
    </div>
    {showGuide && (
      <p className={`mt-2 px-3 text-sm text-fg-muted ${fillScreen ? "max-md:hidden" : ""}`} data-testid="hero-search-empty-guide">
        {[t("section_producers"), t("section_categories"), t("section_cities")].join(" · ")}
      </p>
    )}
    </>
  );
}

// MEH-1685: circular producer thumbnail through the shared Cloudinary helper
// (1:1 fill crop, 80px delivered for a 40px circle). Decorative — the name is
// the adjacent text — so alt="" and no new copy. Imageless producers, and
// images that fail to load, fall back to an initial in the same circle.
// Same avatar/initial pattern as components/BottomNav.jsx:498.
function ProducerThumb({ name, image }) {
  const [failed, setFailed] = useState(false);
  const src =
    image && !failed
      ? optimizeCloudinary(image, { aspectRatio: IMAGE_RATIOS.square, width: THUMB_PX })
      : null;
  return (
    <span
      className="shrink-0 w-10 h-10 rounded-full overflow-hidden bg-green-50 flex items-center justify-center"
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover rounded-full"
        />
      ) : (
        <span
          data-testid="hero-search-thumb-initials"
          className="w-full h-full rounded-full flex items-center justify-center text-sm font-semibold text-primary"
        >
          {avatarInitial(name, "")}
        </span>
      )}
    </span>
  );
}

// Sapir 22/12: a category row carries the site's own line icon, the one its
// home tile and map chip use. Decorative: the name is beside it.
/** @param {{ category: { name: string, slug?: string | null }, children: import("react").ReactNode }} props */
function CategoryLine({ category, children }) {
  const { glyph: Glyph, isFallback } = resolveCategoryGlyph(category);
  return (
    <span className="flex items-center gap-3 min-w-0">
      {/* No icon rather than the fallback leaf (as in the chip rows), with its place kept. */}
      {isFallback ? <span className="w-5 shrink-0" aria-hidden="true" /> : <Glyph size={20} weight="regular" aria-hidden="true" className="shrink-0 text-primary" />}
      {children}
    </span>
  );
}

/** @param {{ name: string, label: import("react").ReactNode, image?: string | null, city?: string | null }} props */
function BusinessLine({ name, label, image, city }) {
  const cityLabel = useCityLabel();
  return (
    // MEH-1685: thumbnail on the start side (right in RTL).
    <div className="flex items-center gap-3 min-w-0">
      <ProducerThumb name={name} image={image} />
      <div className="min-w-0">
        <div className="font-medium">{label}</div>
        {city && <div className="text-xs text-fg-muted mt-0.5">{cityLabel(city)}</div>}
      </div>
    </div>
  );
}

/** @param {{title: string, children: import("react").ReactNode, testId?: string}} props */
function Section({ title, children, testId }) {
  return (
    <div role="group" aria-label={title} data-testid={testId} className="py-1">
      {/* MEH-1103: uppercase/tracking-wider dropped (MEH-867 rule — Hebrew has
          no uppercase and letter-spacing harms RTL legibility). Refs MEH-1073 T10. */}
      <div className="px-3 pt-2 pb-1 text-2xs font-semibold text-fg-muted max-md:px-2 max-md:pt-4 max-md:text-sm">
        {title}
      </div>
      {/* Audit 14/12 (axe aria-required-children/-parent): the options belong
          to the named group above, which a listbox may hold; a list between
          the two would cut them off from it. */}
      <ul role="presentation" className="py-1">{children}</ul>
    </div>
  );
}

function Row({ id, active, onSelect, onHover, children }) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      onMouseDown={(e) => {
        e.preventDefault();
        onSelect();
      }}
      onMouseEnter={onHover}
      className={`${ROW_CLASS} flex items-start flex-col justify-center max-md:py-3 ${
        active ? "bg-green-50 text-primary" : "text-text hover:bg-green-50/50"
      }`}
    >
      {children}
    </li>
  );
}
