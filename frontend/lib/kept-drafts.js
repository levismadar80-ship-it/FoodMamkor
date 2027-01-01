// @ts-check
/**
 * Module:   kept-drafts
 * Purpose:  The texts lib/use-kept-draft.js keeps, and the count of sign-outs.
 * Touches:  this tab's memory only.
 * Does NOT: import anything. __tests__/setup.js empties it before every test,
 *           and through the hook that loaded the whole API client (about 3 s)
 *           into each test file.
 * Related:  lib/use-kept-draft.js.
 */

/** @type {Map<string, { from: string, by: string | null, value: any }>} `by`: who typed it, null for a guest */
export const drafts = new Map();

// Counts sign-outs: a form still open from before one no longer keeps.
export let round = 0;

/** On sign-out, and in tests. */
export function forgetKeptDrafts() {
  drafts.clear();
  round += 1;
}
