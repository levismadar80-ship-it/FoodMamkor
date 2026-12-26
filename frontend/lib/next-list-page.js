// @ts-check
/**
 * Which page of /producers the infinite scroll asks for next (1-based), or null
 * when the list is whole.
 *
 * Why it can go back to page 1: the default order changes at midnight in Israel
 * (Sapir 23/12/2026). A list whose first page was drawn yesterday (a cached
 * page, a tab left open) gets its next page from today's order, so a business
 * can be on yesterday's page 2 and today's page 1 and be on neither page the
 * visitor got. The count says so: fewer businesses shown than there are. Then
 * the pages are read once more from the start; the caller drops the repeats.
 *
 * @param {{ page: number, got: number, pageSize: number, shown: number, total: number, rereading: boolean }} state
 *   page: the page that just landed · got: rows in it · shown: businesses on the
 *   screen, each once · total: X-Total-Count · rereading: already on the second pass
 * @returns {{ page: number, rereading: boolean } | null}
 */
export function nextListPage({ page, got, pageSize, shown, total, rereading }) {
  if (rereading && shown >= total) return null;
  if (got === pageSize) return { page: page + 1, rereading };
  return !rereading && shown < total ? { page: 1, rereading: true } : null;
}

/**
 * The pages of a list as one list, each business once (the first place wins).
 * Back after midnight joins today's first page to the pages of yesterday.
 *
 * @template {{ id: string }} T
 * @param {T[]} first @param {T[]} more @returns {T[]}
 */
export function joinPages(first, more) {
  const ids = new Set(first.map((item) => item.id));
  return [...first, ...more.filter((item) => !ids.has(item.id))];
}
