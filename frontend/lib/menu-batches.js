// @ts-check
/**
 * Module:   menu-batches
 * Purpose:  Read more menu files than one request may carry (MEH-4590): split
 *           them into reads of MENU_FILES_PER_READ, then merge the rows and
 *           keep each product once. A Wolt store is 10–20 scrolled
 *           screenshots that overlap, and its «פופולרי» row repeats products.
 * Does NOT: call the API (the caller passes `read`), or decide which of two
 *           rows with one name is right — the first one read is kept and the
 *           owner sees the count of merged rows on the review screen.
 * Related:  backend/app/routers/menu_import.py MAX_FILES (5 per read) ·
 *           components/MenuImport.jsx.
 * History:  MEH-4590 (creation; before it, files past the 5th were dropped
 *           without a word).
 */

/** The server's MAX_FILES per read (routers/menu_import.py). */
export const MENU_FILES_PER_READ = 5;
/** Four reads: a whole Wolt store fits, and the business's 30 reads a day last. */
export const MENU_MAX_FILES = 20;

/**
 * @template T
 * @param {T[]} files
 * @returns {T[][]}
 */
export function menuBatches(files) {
  /** @type {T[][]} */
  const batches = [];
  const kept = files.slice(0, MENU_MAX_FILES);
  for (let i = 0; i < kept.length; i += MENU_FILES_PER_READ) {
    batches.push(kept.slice(i, i + MENU_FILES_PER_READ));
  }
  return batches;
}

// REUSES: backend/app/routers/menu_import.py:_name_key — the publish route's
// duplicate rule, so a row merged here is one the server would skip anyway.
/** @param {string} name */
export const menuNameKey = (name) => name.replace(/\s+/g, " ").trim().toLocaleLowerCase("he");

/**
 * @template {{ name: string }} R
 * @param {R[][]} lists rows of each read, in the order read
 * @returns {{ rows: R[], merged: number }}
 */
export function mergeMenuRows(lists) {
  const seen = new Set();
  /** @type {R[]} */
  const rows = [];
  let merged = 0;
  for (const row of lists.flat()) {
    const key = menuNameKey(row.name);
    if (seen.has(key)) {
      merged += 1;
      continue;
    }
    seen.add(key);
    rows.push(row);
  }
  return { rows, merged };
}

/**
 * Every batch is read in turn; a read that fails does not throw away the rows
 * the others found (each read is a paid call).
 * @template {{ name: string }} R
 * @template F
 * @param {F[]} files
 * @param {(batch: F[]) => Promise<R[]>} read
 * @returns {Promise<{ rows: R[], merged: number, failed: boolean, capped: boolean, lastError: unknown }>}
 */
export async function readMenuInBatches(files, read) {
  const batches = menuBatches(files);
  /** @type {R[][]} */
  const lists = [];
  /** @type {unknown} */
  let lastError = null;
  for (const batch of batches) {
    try {
      lists.push(await read(batch));
    } catch (err) {
      lastError = err;
    }
  }
  return {
    ...mergeMenuRows(lists),
    failed: lists.length < batches.length,
    capped: files.length > MENU_MAX_FILES,
    lastError,
  };
}
