// @ts-check
"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { useCityLabel } from "@/lib/place-names-context";
import api from "@/lib/api";
import { REGIONS } from "@/data/regions";
import { FLOATING_PANEL } from "@/components/ui/floating-panel";
import InlineMessage from "@/components/ui/InlineMessage";
import MarkedText from "@/components/ui/MarkedText";
import { errorMessage } from "@/lib/errors";
import { useCitiesPaste } from "@/components/cities-paste";
import { afterPress, pressInProgress } from "@/lib/press-in-progress";
import { useCombobox } from "@/lib/use-combobox";
import Pressable from "@/components/ui/Pressable";

/**
 * MEH-213: Multi-select city autocomplete backed by GET /cities?q=.
 *
 * Props:
 *   value    — string[] of currently selected city names
 *   onChange — (cities: string[]) => void
 *
 * RTL-aware: uses start-* and end-* logical classes. Never left-* or right-*.
 * Keyboard nav: ArrowUp/Down to move, Enter to add, Backspace to remove last.
 *
 * MEH-1128 D2 — token-recipe fallback (NOT ui/Input): a multi-select chip
 * input — selected-city chips + a flex-1 text input share one `focus-within`
 * bordered box, above an absolutely-positioned dropdown. There is no single
 * value and no endAdornment slot, so the ui/Input primitive can't wrap it.
 * D2 converges only the field radius to the canon (`rounded-[12px]`→
 * `rounded-md`); the composed structure + debounce/fetch/keyboard nav are
 * untouched (over-engineering guard: no autocomplete refactor).
 *
 * MEH-1254 — commit-on-type fix (Fluent/Clarity combobox pattern): a fully
 * typed city that exactly matches a suggestion commits on Enter (even with
 * activeIdx === -1 and multiple suggestions) and on blur; non-matching text
 * clears on blur so it's obvious it was NOT saved. autoComplete="off" keeps
 * browser autofill from bypassing the suggestion flow, and a muted helper
 * line shows while typed text is still uncommitted.
 *
 * MEH-1256 — optional region quick-add chips (showRegionChips, default
 * false; delivery contexts only — dashboard DeliveryCard + admin
 * ProducerForm). Clicking a region unions its data/regions.js city list
 * into value (dedupe); a fully-selected region renders disabled ("נוסף").
 * UI sugar only — no region entity is persisted.
 *
 * MEH-3867 — paste a list: two or more names pasted at once (comma, newline,
 * semicolon, tab) are checked in one POST /cities/match; known names become
 * chips, unknown ones are listed under the field instead of dropped
 * (components/cities-paste.js). Every consumer gets it; the hint line shows in
 * the delivery contexts (showRegionChips), where long lists are pasted.
 *
 * MEH-4541 — a typed city and a tap on «שמירה» saved nothing (pilot, 10/12).
 * Two causes, both fixed here:
 *   1. Enter came before the debounced suggestions, so it matched nothing and
 *      added nothing. Enter now fetches at once and adds the exact (or only)
 *      match, as «Enter to add» promises.
 *   2. A tap blurs the input on mousedown, and the blur added the city at
 *      once. The parent then grew (the delivery card adds a row per city), the
 *      Save button moved 452 px before mouseup, and the click went to an
 *      ancestor: no request, no error (the MEH-3449 shape). On iOS Safari a
 *      tap on a button does not blur the input at all, so nothing was added.
 *      Now every instance listens for clicks on the document, capture phase:
 *      a click outside the input and the list, while a typed city matches,
 *      adds it inside flushSync before React sees the click. The click lands
 *      on the button it started on, and its handler already sees the new
 *      list. A blur during a press leaves the text for that click; a blur
 *      with no press behind it (Tab, autofill) adds at once, as before.
 *   A city typed and tapped away before its suggestions arrived is still not
 *   added (no list to match it against): the text clears, as MEH-1254 shows.
 */

const sameCity = (c, q) => c.trim().normalize() === q.normalize();

export default function CitiesAutocomplete({
  value = [],
  onChange,
  showRegionChips = false,
  pasteHint = true, // false in a list of these fields, from the second one on
}) {
  const t = useTranslations("search.cities_autocomplete");
  const tError = useTranslations("error");
  const cityLabel = useCityLabel();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  // MEH-4467: why the last read of the towns failed, or "". Without it the
  // line kept saying «pick from the list» with no list.
  const [readError, setReadError] = useState("");
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const listboxId = `cities-listbox-${useId()}`;
  // MEH-4541: what the document listener and late callbacks read, always
  // the latest render's (no stale list after an await or a timer).
  const latest = useRef({ value, query, suggestions, onChange });
  useLayoutEffect(() => {
    latest.current = { value, query, suggestions, onChange };
  });
  const cancelCommit = useRef(() => {});
  const asked = useRef(0); // the last request; its answer counts only while she is still in the field
  const { pasteResult, onPaste, clearPasteResult } = useCitiesPaste({ value, onChange });

  // Stops the wait before a request and the answer of one already sent:
  // clearTimeout alone let a slow answer reopen the list after Escape or a
  // pick (MEH-4467).
  const dropPending = useCallback(() => {
    clearTimeout(debounceRef.current);
    asked.current += 1;
  }, []);

  const fetchSuggestions = useCallback((q) => {
    dropPending();
    const ask = asked.current;
    debounceRef.current = setTimeout(async () => {
      try {
        const r = await api.get("/cities", { params: { q: q || undefined } });
        if (ask !== asked.current) return;
        const results = (r.data || []).filter((c) => !value.includes(c));
        setReadError("");
        setSuggestions(results);
        setOpen(results.length > 0);
        setActiveIdx(-1);
      } catch (err) {
        if (ask !== asked.current) return;
        setReadError(errorMessage(err, tError));
        setSuggestions([]);
        setOpen(false);
      }
    }, 200);
  }, [value, tError, dropPending]);

  useEffect(() => {
    return () => {
      dropPending();
      cancelCommit.current();
    };
  }, [dropPending]);

  // MEH-4541: add a typed city that matches before a click elsewhere runs
  // (see the header). Returns whether it added one.
  const commitTyped = useCallback(() => {
    const { value: v, query: q0, suggestions: sug, onChange: change } = latest.current;
    const q = q0.trim();
    const city = q ? sug.find((c) => sameCity(c, q)) : null;
    if (!city) return false;
    cancelCommit.current();
    dropPending();
    flushSync(() => {
      if (!v.includes(city)) change([...v, city]);
      setQuery("");
      setSuggestions([]);
      setOpen(false);
      setActiveIdx(-1);
    });
    return true;
  }, [dropPending]);

  useEffect(() => {
    const onClickCapture = (e) => {
      if (inputRef.current?.contains(e.target)) return;
      if (listRef.current?.contains(e.target)) return;
      commitTyped();
    };
    document.addEventListener("click", onClickCapture, true);
    return () => document.removeEventListener("click", onClickCapture, true);
  }, [commitTyped]);

  const handleInput = (e) => {
    const q = e.target.value;
    clearPasteResult();
    setQuery(q);
    fetchSuggestions(q);
  };

  const addCity = (city, { refocus = true } = {}) => {
    // MEH-1254: cancel any in-flight debounce — a late fetch would reopen
    // the dropdown after the field was already committed/cleared.
    dropPending();
    if (!value.includes(city)) onChange([...value, city]);
    setQuery("");
    setSuggestions([]);
    setOpen(false);
    setActiveIdx(-1);
    if (refocus) inputRef.current?.focus();
  };

  const removeCity = (city) => {
    onChange(value.filter((c) => c !== city));
  };

  // MEH-1256: region quick-add — union (dedupe) of value + the region's
  // cities. MEH-1346: the chip is now a TOGGLE — a fully-added region is
  // clickable again and removes exactly its city list (mirrors the
  // addCity/removeCity symmetry). Cities the user added individually that
  // happen to belong to the region ARE removed too — simplest correct
  // semantics, noted in the PR.
  const regionDone = (region) => region.cities.every((c) => value.includes(c));

  const addRegion = (region) => {
    const merged = [...value];
    for (const c of region.cities) {
      if (!merged.includes(c)) merged.push(c);
    }
    if (merged.length !== value.length) onChange(merged);
  };

  const removeRegion = (region) => {
    onChange(value.filter((c) => !region.cities.includes(c)));
  };

  // MEH-1254: a fully typed city counts as a selection when it exactly
  // matches one of the current suggestions (compare after trim; NFC
  // normalize so IME/autofill decomposed forms still match).
  const exactMatch = (q) =>
    q
      ? suggestions.find((c) => c.trim().normalize() === q.normalize()) || null
      : null;

  // MEH-4541: Enter with typed text and no match yet. Skip the debounce, ask
  // now, and add the exact match (or the only result). Anything else opens
  // the list as a normal fetch would. A newer keystroke wins over this answer.
  const resolveNow = async (q) => {
    dropPending();
    const ask = asked.current;
    try {
      const r = await api.get("/cities", { params: { q } });
      if (ask !== asked.current) return;
      if (latest.current.query.trim() !== q) return;
      setReadError("");
      const cur = latest.current.value;
      const results = (r.data || []).filter((c) => !cur.includes(c));
      const exact =
        results.find((c) => sameCity(c, q)) ||
        (results.length === 1 ? results[0] : null);
      if (exact) {
        if (!cur.includes(exact)) latest.current.onChange([...cur, exact]);
        setQuery("");
        setSuggestions([]);
        setOpen(false);
        setActiveIdx(-1);
      } else {
        setSuggestions(results);
        setOpen(results.length > 0);
        setActiveIdx(-1);
      }
    } catch (err) {
      if (ask === asked.current && latest.current.query.trim() === q) setReadError(errorMessage(err, tError));
    }
  };

  const { listOpen, handleArrow, inputProps, optionProps } = useCombobox({
    listId: listboxId,
    optionId: (i) => `${listboxId}-option-${i}`,
    open,
    count: suggestions.length,
    active: activeIdx,
    setActive: setActiveIdx,
    canRest: true,
    onOpen: () => setOpen(true),
  });

  const handleKeyDown = (e) => {
    if (handleArrow(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      const exact = exactMatch(query.trim());
      if (listOpen && suggestions[activeIdx]) {
        addCity(suggestions[activeIdx]);
      } else if (exact) {
        addCity(exact);
      } else if (query.trim() && suggestions.length === 1) {
        addCity(suggestions[0]);
      } else if (query.trim()) {
        // MEH-4541: Enter before the suggestions arrived — fetch now.
        resolveNow(query.trim());
      }
    } else if (e.key === "Backspace" && !query && value.length > 0) {
      removeCity(value[value.length - 1]);
    } else if (e.key === "Escape") {
      dropPending(); // an answer on its way must not open the list again
      setOpen(false);
      setActiveIdx(-1);
    }
  };

  // MEH-1254: commit an exact match on blur (click on "שמירה" must not lose
  // the typed city); clear non-matching text so it's obvious it wasn't saved.
  // A blur with no press behind it commits synchronously; a press's blur
  // leaves the text for that press's click (MEH-4541, above), so the save
  // handler sees the city and the button has not moved. Dropdown options preventDefault on
  // mousedown, so picking one never triggers this path.
  const handleBlur = () => {
    dropPending(); // a late answer must not open the list again
    const q = query.trim();
    const exact = exactMatch(q);
    if (exact && pressInProgress()) {
      // MEH-4541: a press caused this blur — its click adds the city
      // (commitTyped). If no click comes, add it after a wait.
      cancelCommit.current();
      cancelCommit.current = afterPress(commitTyped);
    } else if (exact) {
      addCity(exact, { refocus: false });
    } else if (q && !readError) {
      // After a failed read the text stays: it was not checked, not refused.
      setQuery("");
      setSuggestions([]);
    }
    setOpen(false); // a press on an option keeps the focus here, so this never beats it
  };

  return (
    <div className="relative">
      {/* MEH-1256: region quick-add chips (delivery contexts only) */}
      {showRegionChips && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {REGIONS.map((region) => {
            const done = regionDone(region);
            return (
              <Pressable
                key={region.key}
                type="button"
                aria-pressed={done}
                title={done ? t("region_remove_title", { region: cityLabel(region.name) }) : undefined}
                onClick={() => (done ? removeRegion(region) : addRegion(region))}
                // MEH-4778: 44px on a phone, 32px from md (was 22px; DESIGN.md
                // «Interactive sizing minimums», which also sets the 14px text).
                className={`inline-flex items-center whitespace-pre min-h-touch md:min-h-8 rounded-full border text-sm px-3 transition ${
                  done
                    ? "bg-green-50 border-primary/40 text-text hover:bg-danger-50 hover:border-danger-300"
                    : "bg-surface border-border text-text hover:bg-background"
                }`}
              >
                {cityLabel(region.name)}
                {done && <>{" · "}<MarkedText mark="done">{t("region_added")}</MarkedText></>}
              </Pressable>
            );
          })}
        </div>
      )}

      {/* Selected chips + input */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- mouse convenience: a click on the box focuses the input, which is itself in the tab order */}
      <div
        className="min-h-[42px] flex flex-wrap gap-1.5 items-center border border-control rounded-sm px-3 py-1 bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary cursor-text"
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((city) => (
          <span
            key={city}
            className="inline-flex items-center bg-green-50 text-text border border-border rounded-full text-sm ps-3"
          >
            {cityLabel(city)}
            <Pressable
              type="button"
              onClick={(e) => { e.stopPropagation(); removeCity(city); }}
              aria-label={t("remove_aria", { city: cityLabel(city) })}
              // A real 44px box, not `.tap-area`: the chips sit 6px apart, and
              // a hidden margin would remove the neighbour's city (MEH-4778).
              className="inline-flex items-center justify-center min-h-touch min-w-touch md:min-h-8 md:min-w-8 rounded-full text-fg-muted hover:text-error transition leading-none"
            >
              ×
            </Pressable>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            // MEH-3867: a list paste closes the suggestions, and cancels a
            // pending fetch that would reopen them over the result line.
            dropPending();
            setOpen(false);
            onPaste(e);
          }}
          onFocus={() => { if (suggestions.length > 0) setOpen(true); else fetchSuggestions(query); }}
          onBlur={handleBlur}
          placeholder={value.length === 0 ? t("placeholder") : ""}
          // The placeholder empties once a city is picked; the name must not.
          aria-label={t("placeholder")}
          className="flex-1 min-w-[120px] min-h-touch md:min-h-8 outline-none text-sm bg-transparent"
          {...inputProps}
        />
      </div>

      {/* MEH-1254: typed-but-uncommitted hint — muted, not an error.
          Hidden while a suggestion is arrow-highlighted (the user is already
          "picking from the list" — PR #1811 review). */}
      {query.trim() !== "" && activeIdx < 0 && (readError
        ? <InlineMessage size="xs" className="mt-1" data-testid="cities-read-error">{readError}</InlineMessage>
        : <p className="mt-1 text-xs text-fg-muted">{t("commit_hint")}</p>
      )}

      {/* MEH-3867: how to paste a list, and what the last paste did. */}
      {showRegionChips && pasteHint && !pasteResult && (
        <p className="mt-1 text-xs text-fg-muted">{t("paste_hint")}</p>
      )}
      {pasteResult && (
        <div className="mt-1 space-y-0.5" data-testid="cities-paste-result">
          {pasteResult.error && (
            <InlineMessage size="xs">{t("paste_error")}</InlineMessage>
          )}
          {!pasteResult.error && pasteResult.added > 0 && (
            <InlineMessage tone="success" size="xs">{t("paste_added", { count: pasteResult.added })}</InlineMessage>
          )}
          {!pasteResult.error && pasteResult.added === 0 && pasteResult.unmatched.length === 0 && (
            <InlineMessage tone="info" size="xs">{t("paste_all_present")}</InlineMessage>
          )}
          {pasteResult.unmatched.length > 0 && (
            <InlineMessage size="xs" data-testid="cities-paste-unmatched">
              {t("paste_unmatched", { cities: pasteResult.unmatched.join(", ") })}
            </InlineMessage>
          )}
        </div>
      )}

      {/* Dropdown */}
      {listOpen && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          // MEH-2102: z-index 1010, not 50 — the twin of the AddressSearch list.
          // (Prose rather than a token literal, matching AddressSearch. This is
          // convention and grep-hygiene only — ZTokenLedgerSync.test.js already
          // skips `//` lines, verified by injecting a token here and watching it
          // stay green, so the guard is not relying on this.)
          // 1010 clears Leaflet's panes (400) and its controls/attribution
          // (globals.css forces those to 1000/1001) and stays BELOW the global
          // header, which is its own stacking context and must keep winning.
          // Nothing between this list and an inline map creates a stacking
          // context, so all three compete at page level.
          // DEFENSIVE alignment, NOT a reproduced clipping — measured 16/08, no
          // current consumer places a map where this list can reach it. Do not
          // cite this value as evidence of a repaired bug. The measurement is
          // runnable rather than recited here, because file:line citations rot
          // and it does not: qa-meh2102-dropdown-vs-map.mjs [deleted probe, docs/media-archive.md].
          className={`absolute z-autocomplete start-0 end-0 mt-1 max-h-48 overflow-y-auto ${FLOATING_PANEL} text-sm`}
        >
          {suggestions.map((city, i) => (
            <li
              key={city}
              role="option"
              aria-selected={i === activeIdx}
              {...optionProps(i)}
              onMouseDown={(e) => { e.preventDefault(); addCity(city); }}
              className={`px-4 py-2.5 cursor-pointer transition ${
                i === activeIdx ? "bg-green-50 text-primary" : "hover:bg-background"
              }`}
            >
              {cityLabel(city)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
