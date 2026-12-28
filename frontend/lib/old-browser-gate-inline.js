// @ts-check
/**
 * Module:   old-browser-gate-inline
 * Purpose:  Marks <html data-old-browser> in a phone or browser that cannot
 *           read the site's JavaScript, so OldBrowserNotice shows. Checked on
 *           a real iPhone, iOS 15.4 (23/12/2026): the page arrived, and then the
 *           buttons and the map did not work and nothing said why.
 *
 *           Two inline scripts, in this order. MARK sets the flag in ES5,
 *           which every browser reads. CLEAR is written in the newest syntax
 *           our bundles use (a class static block and a regex lookbehind;
 *           measured on .next/static/chunks, 23/12); a browser that cannot
 *           parse it drops the whole script, as it drops the bundles, and the
 *           flag stays. So the syntax is the check: no list of browser names
 *           or versions to keep. In practice: Safari / iOS before 16.4,
 *           Chrome and Android WebView before 94, Samsung Internet before 17,
 *           Firefox before 93. Discourse checks features and not names too
 *           (meta.discourse.org/t/358131).
 * Does NOT: run in a visitor's browser with JavaScript off (no flag there).
 * DO NOT:   merge the two, or call eval / new Function: a syntax error must
 *           cost only CLEAR, and the CSP refuses eval.
 * Related:  components/OldBrowserNotice.jsx, app/globals.css
 *           (`data-old-browser` rules), lib/reveal-gate-inline.js (same idea).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */
export const OLD_BROWSER_MARK_SCRIPT = 'document.documentElement.setAttribute("data-old-browser","");';

export const OLD_BROWSER_CLEAR_SCRIPT =
  '(class{static{/(?<=a)b/;document.documentElement.removeAttribute("data-old-browser")}});';
