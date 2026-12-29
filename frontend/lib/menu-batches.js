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
import SHARED from "@/lib/server-constants.json";

/** Screenshots only: a Wolt screen is never a PDF (MEH-4590; the dashboard and the signup opener). */
export const ACCEPT_SCREENSHOTS = "image/jpeg,image/png,image/webp";
/** The server's MAX_FILES per read (routers/menu_import.py). */
const MENU_FILES_PER_READ = SHARED.menu_files_per_read;
/** Four reads: a whole Wolt store fits, and the business's 30 reads a day last. */
const MENU_MAX_FILES = 20;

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

// REUSES: backend/app/services/product_import.py:_name_key — the publish
// route's duplicate rule, so a row merged here is one the server would skip
// anyway. __tests__/menuNameKey.test.js reads the server's case file.
/** @param {string} name */
export const menuNameKey = (name) => name.replace(/\s+/g, " ").trim().toLocaleLowerCase("he")
  .replaceAll(/[״“”„]/g, '"').replaceAll(/[׳’‘`´]/g, "'").replaceAll(/[\u05BE\u2010-\u2015\u2212]/g, "-");

/**
 * How complete a read row is: a price beats none, fewer «כדאי לבדוק» beats
 * more. A product cut off at the edge of one screenshot and whole in the next
 * keeps the whole one (review 21/12).
 * @param {any} row
 */
const completeness = (row) =>
  (row.price_min == null ? 0 : 100) - (Array.isArray(row.uncertain) ? row.uncertain.length : 0);

/**
 * One row per name, the most complete one; the diet labels any copy carried
 * are kept.
 * @template {{ name: string }} R
 * @param {R[][]} lists rows of each read, in the order read
 * @returns {{ rows: R[], merged: number }}
 */
export function mergeMenuRows(lists) {
  /** @type {Map<string, number>} */
  const at = new Map();
  /** @type {R[]} */
  const rows = [];
  let merged = 0;
  for (const row of lists.flat()) {
    const key = menuNameKey(row.name);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, rows.length);
      rows.push(row);
      continue;
    }
    merged += 1;
    const kept = /** @type {any} */ (rows[i]);
    const best = /** @type {any} */ (completeness(row) > completeness(kept) ? row : kept);
    const diet = [...new Set([...(kept.diet ?? []), .../** @type {any} */ (row).diet ?? []])];
    rows[i] = diet.length ? { ...best, diet } : best;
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
 * @param {(part: { n: number, total: number }) => void} [onPart] called before each read (MEH-4316)
 * @returns {Promise<{ rows: R[], merged: number, failed: boolean, capped: boolean, lastError: unknown }>}
 */
export async function readMenuInBatches(files, read, onPart) {
  const batches = menuBatches(files);
  /** @type {R[][]} */
  const lists = [];
  /** @type {unknown} */
  let lastError = null;
  for (const [i, batch] of batches.entries()) {
    onPart?.({ n: i + 1, total: batches.length });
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
