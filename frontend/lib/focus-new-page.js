// @ts-check

/**
 * Module:   focus-new-page
 * Purpose:  After a move to another page, puts the keyboard and the screen
 *           reader at the start of its content. A full page load does this by
 *           itself; a client-side move leaves them on the link in the header or
 *           footer that was pressed, so the next Tab goes on from there.
 *           A link to a section (/about#faq) starts them at that section.
 * Does NOT: scroll (the router owns the scroll), draw a ring around the page
 *           (globals.css `#main-content:focus`), or run on Back/Forward, where the reader
 *           returns to a page she knows — the caller decides that
 *           (components/NavigationProgress.jsx).
 * History:  MEH-4467.
 */

const TYPING = "input, textarea, select, [contenteditable=true]";
const OPEN_DIALOG = "[role=dialog], dialog[open]";

export function focusNewPage() {
  const main = document.getElementById("main-content");
  const active = document.activeElement;
  if (!main) return;
  // The page chose its own field (autofocus), or she moved between tabs that
  // share a layout: leave the focus where it is. The same for a field she is typing in
  // and for a dialog that is open.
  // A link of the page just left is not such a place: Next keeps that page
  // mounted and hidden, and the browser has not taken the focus off it yet.
  const onScreen = active && active !== document.body && active.checkVisibility?.() !== false;
  if (onScreen && (main.contains(active) || active.matches(TYPING) || active.closest(OPEN_DIALOG))) return;
  const id = decodeURIComponent(window.location.hash.slice(1));
  if (!id) {
    main.focus({ preventScroll: true });
    return;
  }
  // A section that is not on the page yet: the page's top would be the wrong
  // place, and Tab from there would scroll her away from it.
  const section = document.getElementById(id);
  if (!section) return;
  if (section.tabIndex < 0) section.tabIndex = -1;
  section.focus({ preventScroll: true });
}
