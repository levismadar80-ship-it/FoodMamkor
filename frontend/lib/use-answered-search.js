// @ts-check
// Module:   use-answered-search
// Purpose:  True once the list has answered for these search words, and from then
//           on until the words change: a row above the list that waits for it
//           never leaves while the same words load again (issue 8593).
// Touches:  nothing; React state only.
import { useState } from "react";

/**
 * @param {string} words what is searched, "" for no search
 * @param {boolean} loading the list has no answer yet
 * @param {...boolean} pending the rows' own answers, still on their way
 * @returns {boolean}
 */
export function useAnsweredSearch(words, loading, ...pending) {
  const [answered, setAnswered] = useState("");
  if (!loading && answered !== words) setAnswered(words);
  return Boolean(words) && answered === words && !pending.includes(true);
}
