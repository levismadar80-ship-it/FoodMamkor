// @ts-check
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ISRAEL_CITIES } from "@/data/cities";
import api from "@/lib/api";
import Pressable from "@/components/ui/Pressable";
import { collator } from "@/lib/intl-cache";
// eslint-disable-next-line structural/saved-city-render -- offered in the list of a focused empty field, never painted before the tap
import { useUserCityInRender } from "@/lib/use-user-city";
import { useCityLabel } from "@/lib/place-names-context";
import { typedDir } from "@/lib/typed-dir";

/**
 * CitySearch — autocomplete input for Israeli cities.
 *
 * Props:
 *   - value (string)
 *   - onChange (fn(newValue, { known })) — `known` is true when newValue is a
 *     city the component can vouch for at emit time: picked from the list, or
 *     present in the static list ∪ the results already fetched for it. Callers
 *     that take one argument are unaffected (MEH-2241 chunk A).
 *   - onKnownChange (fn(known)) — optional. The async half of the same answer:
 *     fired when a fetch that resolves AFTER the emit changes whether the
 *     current value is known. Deliberately NOT a second onChange with the same
 *     value — at least one consumer resets its own derived state (a delivery
 *     verdict) on every onChange call, so an equal-value re-emit would wipe a
 *     result the user just asked for.
 *   - placeholder
 *   - label (always required for a11y; sr-only unless labelVisible)
 *   - labelVisible (boolean, default false) — when true the label renders
 *     visible above the field with the sibling recipe; MEH-1127
 *   - id (required for <label htmlFor>)
 *   - onSubmit (fn, called when user hits Enter)
 *   - useBackend (boolean) — if true, queries GET /cities?q=<value> for the
 *     current value (debounced, ≥2 chars) and merges the results with the
 *     static list. MEH-2241 chunk A: the endpoint is a prefix search capped at
 *     20 rows (cities.py MAX_RESULTS) since MEH-1343, so the old "fetch once
 *     without q" only ever knew the first 20 names alphabetically.
 *   - aria-describedby / aria-invalid — forwarded verbatim to the <input>
 *     (MEH-2022: the callers render the city error message themselves; these
 *     let it be programmatically associated. Omitted -> absent, byte-identical
 *     markup for every caller that does not pass them. aria-invalid also
 *     turns the box's border red, as ui/Input does (MEH-4467).)
 *
 * Shows dropdown after 2 characters. Keyboard navigation: ArrowUp/Down/Enter/Escape.
 *
 * MEH-1128 D2 — token-recipe fallback (NOT ui/Input): this is a composed
 * combobox — a transparent input inside a `focus-within` bordered wrapper, an
 * interactive `×` clear button as an end-element, and an absolutely-positioned
 * `role=listbox` dropdown. The ui/Input primitive can't express it (no
 * endAdornment — D1 excluded it by the over-engineering guard; and its border/
 * focus live on the input, not a focus-within wrapper). MEH-1127 already
 * converged the field recipe to the canon (`rounded-sm` since MEH-3092 · `border-border` ·
 * `min-h-touch` · focus ring), and the leading magnifier is the same
 * search-adornment the D1 gallery uses for its "יישוב" example — so no render
 * change here (a literal location-*pin* would misread on a city *search* field).
 */
// MEH-2241 chunk A — the anonymous /cities rate limit is 60/min; the debounce
// keeps a fast typist to a handful of requests per word, and the length floor
// matches the dropdown's own "shows after 2 characters" rule below.
const QUERY_DEBOUNCE_MS = 250;
const MIN_QUERY_LENGTH = 2;
const MAX_MATCHES = 8;
// Sorted once at module load — the static list never changes, so the merge
// below only re-sorts when fetched results actually join it.
const STATIC_CITIES_SORTED = [...ISRAEL_CITIES].sort(collator("he").compare);
const NO_FETCHED = Object.freeze([]);

// MEH-2318: the static list and the /cities table spell some names differently
// — «תל אביב-יפו» here (data/cities.js, and the Tel Aviv chip in
// LocationModal.jsx:14) vs «תל אביב - יפו» in the
// seeded data.gov table — and an exact-string Set showed both. The city filter
// matches exactly (producer_listing.py:920), so a business that picked the
// table spelling would be invisible under the site's own Tel Aviv chip. The
// merge therefore keys on a notation-free form and keeps the STATIC spelling.
// REUSES: backend/app/routers/alerts.py:216-225 (_normalize_city) — same
// hyphen/maqaf/dash family, geresh/gershayim, whitespace and case folding.
const CITY_SEPARATORS = /[-־–—]/g; // hyphen, maqaf, en/em dash
function cityKey(name) {
  return (name || "")
    .replace(/׳/g, "'")
    .replace(/״/g, '"')
    .replace(CITY_SEPARATORS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
// MEH-3637: a town typed in English, compared with the English name shown for
// it. Spelling variants (Petach / Petah) are the server's job: /cities reads
// them, and its answer joins the list below.
const isLatinQuery = (/** @type {string} */ typed) => /[a-z]/i.test(typed) && !/[\u05D0-\u05EA]/.test(typed);
/** @param {string} name */
const englishKey = (name) => cityKey(name.replace(/['’‘]/g, ""));
const STATIC_KEYS = new Set(STATIC_CITIES_SORTED.map(cityKey));

/** @param {{ value?: string, onChange?: (value: string, meta: { known: boolean }) => void, placeholder?: string, label?: import("react").ReactNode, labelVisible?: boolean, id?: string, onSubmit?: (value: string) => void, onClear?: () => void, onKnownChange?: (known: boolean) => void, useBackend?: boolean, className?: string, pill?: boolean, required?: boolean, "aria-describedby"?: string, "aria-invalid"?: boolean, suggestSavedCity?: boolean, openOnFocus?: boolean, inlineSuggestions?: boolean }} props */
export default function CitySearch({
  value,
  onChange,
  placeholder,
  label,
  labelVisible = false,
  id,
  onSubmit,
  onClear,
  onKnownChange,
  useBackend = true,
  className = "",
  inlineSuggestions = false,
  // MEH-2592 C: a round field (the business page's delivery checker). Default
  // stays the rounded-sm field every form uses (MEH-3092).
  pill = false,
  // MEH-2015: same marker mechanism as ui/Input — aria-required on the input,
  // visual asterisk only when this component's own label is the visible one
  // (labelVisible; when sr-only, the OUTER label carries the marker).
  required = false,
  // MEH-2022: passthrough only — no error prop that renders its own message.
  // The callers own the error markup (a second renderer would be the
  // two-mechanisms smell, MEH-271); this just points the input at it.
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  // MEH-3857: the visitor's saved city, offered as the one option of an
  // empty field when it is focused. Offered, never filled in: a value written
  // after the first paint changed the page under her eyes (/group-buys, the
  // delivery checker). Sapir's choice, 25/11; Airbnb and Google Maps offer
  // recent places the same way.
  suggestSavedCity = false,
  openOnFocus = true,
}) {
  const savedCity = useUserCityInRender();
  const suggestion = suggestSavedCity ? savedCity : null;
  const t = useTranslations("search.city_search");
  const inputPlaceholder = placeholder ?? t("placeholder");
  const [isOpen, setIsOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  // Results of the last resolved query, tagged with the prefix they answer
  // (MEH-2241 chunk A). Tagging instead of clearing: results for "שד" are still
  // valid candidates while the user extends to "שדות", and a shorter/unrelated
  // value simply stops using them — no state write on every keystroke.
  const [backend, setBackend] = useState({ q: "", cities: [] });
  // MEH-3637: what the person typed, and the value it stands for. On /en the
  // field shows what they typed («Haifa») while the value handed out is the
  // stored town («חיפה»). A value set from outside, or picked, has no draft and
  // is shown by its name in the page's language. On /he text and value are the
  // same string.
  const [draft, setDraft] = useState({ text: "", value: "" });
  const townLabel = useCityLabel();
  const text = draft.value === (value || "") ? draft.text : townLabel(value) || "";
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  // Monotonic request id: a response is applied only if no newer query was
  // issued after it — the debounce stops most stale requests from being sent,
  // this stops the ones already in flight from landing out of order.
  const requestSeq = useRef(0);
  // What the last onChange said about the current value, so the async half
  // (onKnownChange) fires only when the answer actually changes.
  const lastKnown = useRef({ value: undefined, known: undefined });

  useEffect(() => {
    if (!useBackend) return;
    const q = text.trim();
    if (q.length < MIN_QUERY_LENGTH) return;
    const seq = ++requestSeq.current;
    const timer = setTimeout(() => {
      api
        .get("/cities", { params: { q } })
        .then((r) => {
          if (seq !== requestSeq.current) return;
          setBackend({ q, cities: Array.isArray(r.data) ? r.data : [] });
        })
        .catch(() => {
          if (seq === requestSeq.current) setBackend({ q, cities: [] });
        });
    }, QUERY_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, useBackend]);

  // Which fetched results still apply to the current value. Returns the same
  // array reference while the prefix relation holds, so the merge below does
  // not re-run on every keystroke.
  const fetched = useMemo(() => {
    const current = text.trim();
    return backend.q && current.startsWith(backend.q) ? backend.cities : NO_FETCHED;
  }, [backend, text]);

  const allCities = useMemo(() => {
    if (fetched.length === 0) return STATIC_CITIES_SORTED;
    // MEH-2318: a fetched name joins only if no static name already has its
    // key, and fetched names are de-duplicated among themselves the same way.
    const seen = new Set(STATIC_KEYS);
    const extra = [];
    for (const name of fetched) {
      const key = cityKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      extra.push(name);
    }
    if (extra.length === 0) return STATIC_CITIES_SORTED;
    return [...STATIC_CITIES_SORTED, ...extra].sort(collator("he").compare);
  }, [fetched]);

  // Known by key, not by exact string: a value already saved in the table's
  // spelling («תל אביב - יפו») must still count as a picked city after the
  // merge above stopped listing that spelling.
  const knownKeys = useMemo(() => new Set(allCities.map(cityKey)), [allCities]);
  const isKnown = (candidate) => knownKeys.has(cityKey((candidate || "").trim()));

  // Every emit goes through here so the second argument is never forgotten.
  const emit = (next, known = isKnown(next)) => {
    lastKnown.current = { value: next, known };
    onChange(next, { known });
  };

  /** The stored town for a fully typed English name, else the text itself. */
  const storedTown = (typed) => {
    if (!isLatinQuery(typed)) return typed;
    const key = englishKey(typed);
    return allCities.find((c) => townLabel(c) !== c && englishKey(townLabel(c)) === key) ?? typed;
  };

  const type = (next) => {
    const stored = storedTown(next);
    setDraft({ text: next, value: stored });
    emit(stored);
  };

  const pick = (city) => {
    setDraft({ text: townLabel(city), value: city });
    emit(city, true);
    setIsOpen(false);
    onSubmit?.(city);
  };

  const matches = useMemo(() => {
    // MEH-3857: offered only on a truly empty field; a space is her typing.
    if (!text && suggestion) return [suggestion];
    const q = text.trim();
    if (q.length < 2) return [];
    // MEH-2318: matched on the same key, so «תל אביב - יפו» or «תל אביב יפו»
    // typed by hand still finds «תל אביב-יפו».
    const qKey = cityKey(q);
    // MEH-2456: names that START with the query come first, then names that
    // only contain it — «תל» used to list «עתלית» above «תל אביב-יפו»
    // (alphabetical, ע before ת), and the cap could cut real prefix hits.
    const starts = [];
    const contains = [];
    // MEH-3637: a query in Latin letters is compared with the English names;
    // what the server answered for it is a match whatever its spelling.
    const latin = isLatinQuery(q);
    const latinKey = englishKey(q);
    const answered = latin ? new Set(fetched.map(cityKey)) : null;
    for (const c of allCities) {
      const k = latin ? englishKey(townLabel(c)) : cityKey(c);
      const wanted = latin ? latinKey : qKey;
      if (k.startsWith(wanted)) starts.push(c);
      else if (k.includes(wanted) || answered?.has(cityKey(c))) contains.push(c);
    }
    return [...starts, ...contains].slice(0, MAX_MATCHES);
  }, [text, allCities, suggestion, fetched, townLabel]);

  // «Tel Aviv», «Petach Tikva», «Akko»: the server knows the spelling, so the
  // list shows one town, but the text is not that town's shown name. Leaving
  // the field takes the one town offered, so English never stays as the value.
  const settleEnglish = () => {
    if (!isLatinQuery(text) || isKnown(value) || matches.length !== 1) return;
    setDraft({ text: townLabel(matches[0]), value: matches[0] });
    emit(matches[0], true);
  };

  // The async half: a fetch that resolves after the emit may change the answer
  // for the value the user still has in the field. Report that flip through
  // onKnownChange, never through a second onChange (see the prop doc above).
  useEffect(() => {
    if (!onKnownChange) return;
    if (lastKnown.current.value !== value) return;
    const known = knownKeys.has(cityKey((value || "").trim()));
    if (known === lastKnown.current.known) return;
    lastKnown.current = { value, known };
    onKnownChange(known);
  }, [knownKeys, value, onKnownChange]);

  // Close on outside click
  useEffect(() => {
    const handler = (e) => {
      if (!containerRef.current?.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleKeyDown = (e) => {
    if (!isOpen || matches.length === 0) {
      // MEH-3867: Enter never submits the surrounding form. Without this, in
      // the admin «פרטי בסיס» form a city typed with no list open (an off-list
      // spelling, «תל-מונד») was saved with the whole business on Enter.
      if (!openOnFocus && e.key === "ArrowDown" && matches.length > 0) {
        e.preventDefault();
        setHighlight(0);
        setIsOpen(true);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        onSubmit?.(value);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (matches[highlight]) {
        pick(matches[highlight]);
      } else if (onSubmit) {
        onSubmit(value);
      }
    } else if (e.key === "Escape") {
      // Escape closes the open list first, and only then the dialog around it.
      e.stopPropagation();
      setIsOpen(false);
    }
  };

  const handleClear = () => {
    setDraft({ text: "", value: "" });
    emit("", false);
    onClear?.();
    setHighlight(0);
    inputRef.current?.focus();
  };

  // MEH-3080: Tab out of the field closes the list, so it does not cover the
  // control the focus went to. A press outside is the mousedown handler above.
  const closeWhenFocusLeaves = (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setIsOpen(false);
  };

  // FEEDBACK_FIXES fix 4: min-w-0 everywhere so the input can shrink
  // inside flex containers without overflowing. The previous setup would
  // clip the placeholder on narrow viewports when the wrapper was
  // squeezed by sibling filters on /map.
  return (
    <div ref={containerRef} onBlur={closeWhenFocusLeaves} className={`relative min-w-0 ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className={labelVisible ? "block text-sm font-medium text-text mb-1 text-start" : "sr-only"}
        >
          {label}
          {required && labelVisible && (
            <span className="text-error" aria-hidden="true">
              {" *"}
            </span>
          )}
        </label>
      )}
      {/* MEH-1127: wrapper py-2 removed (input min-h-touch alone sets the ~44px
          field height, aligning with sibling register inputs); rounded-sm matches. */}
      <div className={`flex items-center gap-2 bg-surface border min-w-0 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary transition ${pill ? "rounded-full px-4" : "rounded-sm px-3"} ${ariaInvalid ? "border-error" : pill ? "border-primary/15" : "border-border"}`}>
        <svg className="w-4 h-4 text-fg-muted shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1 1 0 01-1.414 0l-4.243-4.243a8 8 0 1111.314 0z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
        {/* MEH-833: min-h-touch on input enforces the WCAG 2.5.5 / iOS touch-target floor on every CitySearch surface */}
        <input
          ref={inputRef}
          id={id}
          type="text"
          aria-required={required || undefined}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          value={text}
          dir={typedDir(text)}
          onChange={(e) => {
            type(e.target.value);
            setIsOpen(true);
            setHighlight(0);
          }}
          onFocus={openOnFocus ? () => setIsOpen(true) : undefined}
          onClick={!openOnFocus ? () => { setHighlight(0); setIsOpen(true); } : undefined}
          onKeyDown={handleKeyDown}
          onBlur={settleEnglish}
          placeholder={inputPlaceholder}
          className="flex-1 min-w-0 min-h-touch bg-transparent outline-none text-text placeholder:text-fg-muted text-start"
          autoComplete="off"
          role="combobox"
          aria-expanded={isOpen && matches.length > 0}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          // MEH-2195: completes the combobox contract — without this (and the
          // `id` on each option below) a screen reader has no way to announce
          // which suggestion the arrow keys are on. Gated on the SAME condition
          // as aria-expanded two lines up, so the two can never disagree about
          // whether the list is open.
          //
          // Clamped like HeroSearch.jsx:331-335: `highlight` is state while
          // `matches` is derived from `value`, so pointing at an id that does
          // not exist is the one failure worse than omitting the attribute.
          // Not reachable today (onChange resets to 0, ArrowDown is bounded,
          // and the async /cities merge only ever grows the set) — it is the
          // cheap guard, not a fix for an observed bug.
          aria-activedescendant={
            isOpen && matches.length > 0
              ? `${id}-option-${Math.min(highlight, matches.length - 1)}`
              : undefined
          }
        />
        {text && (
          <Pressable
            type="button"
            onClick={handleClear}
            tapArea
            className="text-fg-muted hover:text-text"
            aria-label={t("clear_aria")}
          >
            ×
          </Pressable>
        )}
      </div>

      {isOpen && matches.length > 0 && (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          // MEH-2108: z-[1010], matching AddressSearch.jsx:266 (3f9e7e5f). At the
          // previous z-[1000] this list tied EXACTLY with the values globals.css
          // forces on Leaflet controls (:324, :328) and with the MiniMap's own
          // fullscreen button (MiniMap.jsx:56) — and at equal z-index paint order
          // falls to DOM order, where the map is later (RegisterProducerClient
          // :1080 list vs :1206 map). Measured before the change: 9 of 15 sample
          // points inside the 72px intersection band were painted by map chrome.
          // 1010 clears panes:400, controls:1000 and the attribution:1001, and
          // stays BELOW the global header (Header.jsx:321, z-[1050]) so the header
          // still wins — matching the ledger in .claude/rules/rtl.md.
          className={`${inlineSuggestions ? "relative max-h-40" : "absolute max-h-72"} z-autocomplete mt-1 w-full bg-surface border border-border rounded-md shadow-lg overflow-auto`}
        >
          {matches.map((city, idx) => (
            <li
              key={city}
              // MEH-2195: the target of aria-activedescendant above. Index-based
              // rather than city-based because the input's value is arbitrary
              // user text and a Hebrew city name is not a valid id fragment.
              id={`${id}-option-${idx}`}
              role="option"
              aria-selected={idx === highlight}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(city);
              }}
              onMouseEnter={() => setHighlight(idx)}
              className={`px-3 py-2 cursor-pointer text-sm ${
                idx === highlight
                  ? "bg-green-50 text-primary"
                  : "text-text"
              }`}
            >
              <TownOption city={city} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One town in the list. On /en: the English name first, the Hebrew one beside
 * it, because signs and the business's own page use the Hebrew (MEH-4467).
 * @param {{ city: string }} props
 */
function TownOption({ city }) {
  const shown = useCityLabel()(city);
  if (shown === city) return city;
  return (
    <>
      {shown} <bdi lang="he" className="text-fg-muted">{city}</bdi>
    </>
  );
}
