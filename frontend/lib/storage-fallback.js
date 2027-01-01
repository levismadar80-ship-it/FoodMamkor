// @ts-check
/**
 * Module:   storage-fallback
 * Purpose:  Give the site a working localStorage and sessionStorage in a
 *           browser that refuses them, so that every page still opens. What is
 *           kept lives in memory and is gone on the next full page load.
 * Does NOT: touch a browser whose storage works, or one that lets a page read
 *           but not write (a full quota: each write already expects that).
 * Related:  instrumentation-client.js (imports this first) ·
 *           __tests__/storageFallback.test.js
 * History:  MEH-4467 (creation).
 *
 * With «block all cookies and site data» on, Chrome throws a SecurityError on
 * the bare read of `window.localStorage`, before any getItem. An Android
 * WebView with DOM storage off answers null instead. About fifty places here
 * read it, the sign-in check on every page among them, and the first throw took
 * the whole page to the error screen (measured 24/12/2026: 8 pages of 8). One
 * stand-in before the app starts covers all of them, and the next one written.
 */

/** @returns {Storage} */
function memoryStorage() {
  /** @type {Map<string, string>} */
  const kept = new Map();
  return {
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(String(key)) ?? null,
    setItem: (key, value) => void kept.set(String(key), String(value)),
    removeItem: (key) => void kept.delete(String(key)),
    clear: () => kept.clear(),
  };
}

/** @param {Window} win @param {"localStorage" | "sessionStorage"} name */
function isUsable(win, name) {
  try {
    return Boolean(win[name]);
  } catch {
    // Chrome throws a SecurityError on the bare read when storage is blocked: that is the case this file exists for
    return false;
  }
}

/** @param {Window} win */
export function installStorageFallback(win) {
  for (const name of /** @type {const} */ (["localStorage", "sessionStorage"])) {
    if (isUsable(win, name)) continue;
    try {
      Object.defineProperty(win, name, { configurable: true, value: memoryStorage() });
    } catch {
      // A browser that will not let the property be replaced: as before.
    }
  }
}

if (typeof window !== "undefined") installStorageFallback(window);
