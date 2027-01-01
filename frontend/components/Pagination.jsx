// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { buildPageRange, clampPage } from "@/lib/pagination";
import { useMediaQuery } from "@/lib/use-client-store";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";
import MarkedText from "@/components/ui/MarkedText";

/**
 * Pagination — numbered page buttons with prev/next arrows + a
 * per-page selector (MEH-23).
 *
 * Props:
 *   - page            (number)   current 1-indexed page
 *   - totalPages      (number)   total page count (>= 1)
 *   - onChange(page)             called with the new 1-indexed page
 *   - perPage         (number)   optional — omit to hide the selector
 *   - onPerPageChange (number)   called with the new per-page value
 *   - perPageOptions             default [10, 25, 50]
 *
 * Accessibility:
 *   role="navigation", aria-label="Pagination" (translated)
 *   aria-current="page" on the active button
 *   Disabled prev/next when at boundaries.
 *   Prev/next carry NO aria-label: their accessible name is the visible
 *   text («→ הקודם» / «הבא ←»), so a voice-control user who says «הקודם»
 *   reaches the button (WCAG 2.5.3 Label in Name, MEH-3549). An
 *   aria-label of «עמוד קודם» did not contain «הקודם» → axe
 *   label-content-name-mismatch (serious).
 *
 * @param {{ page: number, totalPages: number, onChange: (page: number) => void, perPage?: number, onPerPageChange?: (perPage: number) => void, perPageOptions?: number[] }} props
 */
export default function Pagination({
  page,
  totalPages,
  onChange,
  perPage,
  onPerPageChange,
  perPageOptions = [10, 25, 50],
}) {
  const t = useTranslations("common.pagination");
  const safePage = clampPage(page, totalPages);
  // A phone has room for the first, the current and the last page next to
  // prev and next; the neighbours come back from md.
  const phone = useMediaQuery("(max-width: 767.98px)") === true;
  const range = buildPageRange(safePage, totalPages, phone ? 0 : 1);
  const showPerPage = typeof perPage === "number" && typeof onPerPageChange === "function";

  const go = (n) => {
    const next = clampPage(n, totalPages);
    if (next !== safePage) onChange?.(next);
  };

  return (
    <nav
      role="navigation"
      aria-label={t("aria_label")}
      className={`flex flex-wrap items-center gap-3 mt-6 ${showPerPage ? "justify-between" : "justify-center md:justify-end"}`}
      data-testid="pagination"
    >
      {showPerPage ? (
        <label className="inline-flex items-center gap-2 text-sm text-fg-muted">
          {t("per_page_label")}
          <Select inline size="xs"
            value={perPage}
            onChange={(e) => onPerPageChange(Number(e.target.value))}
            aria-label={t("per_page_aria")}
          >
            {perPageOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
        </label>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-0.5 md:gap-1" role="group">
        <Pressable
          type="button"
          onClick={() => go(safePage - 1)}
          disabled={safePage <= 1}
          className="min-h-touch md:min-h-8 px-1.5 md:px-3 py-1.5 rounded-sm text-sm border border-border bg-surface hover:bg-green-50 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <MarkedText mark="back">{t("prev")}</MarkedText>
        </Pressable>

        {range.map((entry, i) => {
          if (entry === "…") {
            return (
              <span
                key={`ellipsis-${i}`}
                aria-hidden="true"
                className="px-0.5 md:px-2 text-fg-muted text-sm"
              >
                …
              </span>
            );
          }
          const active = entry === safePage;
          return (
            <Pressable
              key={entry}
              type="button"
              onClick={() => go(entry)}
              aria-current={active ? "page" : undefined}
              aria-label={t("page_aria", { page: entry })}
              className={`min-h-touch md:min-h-8 min-w-touch md:min-w-[36px] px-2 py-1.5 rounded-sm text-sm tabular-nums border transition-colors ${
                active
                  ? "bg-primary text-white border-primary"
                  : "bg-surface text-text border-border hover:bg-green-50"
              }`}
            >
              {entry}
            </Pressable>
          );
        })}

        <Pressable
          type="button"
          onClick={() => go(safePage + 1)}
          disabled={safePage >= totalPages}
          className="min-h-touch md:min-h-8 px-1.5 md:px-3 py-1.5 rounded-sm text-sm border border-border bg-surface hover:bg-green-50 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <MarkedText mark="next">{t("next")}</MarkedText>
        </Pressable>
      </div>
    </nav>
  );
}
