// @ts-check
/**
 * Module:   use-paged
 * Purpose:  20 rows a page for a list the browser already holds in full
 *           (Sapir 23/12, admin lists on a phone: reviews were 14,383 px).
 *           Filters and search run on the whole list before it gets here.
 * Does NOT: fetch, or draw anything (components/admin/AdminPaged.jsx does).
 * Related:  lib/pagination.js, components/Pagination.jsx.
 */
import { useState } from "react";
import { clampPage } from "@/lib/pagination";

export const PAGE_ROWS = 20;

/**
 * The page is worked out while rendering, not reset in an effect: a new
 * `resetKey` (the filter, tab or search) reads as page 1 in the same frame,
 * and a list that shrank after a delete reads as its last page.
 *
 * @template T
 * @param {T[] | null | undefined} list the whole list, after filters
 * @param {string} [resetKey] changes when the filters change
 * @param {number} [size]
 */
export function usePaged(list, resetKey = "", size = PAGE_ROWS) {
  const [at, setAt] = useState({ key: resetKey, page: 1 });
  // React's own form for state that follows a value: set while rendering, so
  // a filter that is turned off and on again starts at page 1 too.
  if (at.key !== resetKey) setAt({ key: resetKey, page: 1 });
  const all = list ?? [];
  const total = all.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const page = at.key === resetKey ? clampPage(at.page, totalPages) : 1;
  const start = (page - 1) * size;
  return {
    rows: all.slice(start, start + size),
    page,
    totalPages,
    total,
    from: total === 0 ? 0 : start + 1,
    to: Math.min(start + size, total),
    /** @param {number} next */
    goTo: (next) => setAt({ key: resetKey, page: next }),
  };
}
