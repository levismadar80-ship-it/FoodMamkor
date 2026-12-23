// @ts-check

/**
 * Module:   focus-new-page
 * Purpose:  After a move to another page, puts the keyboard and the screen
 *           reader at the start of its content. A full page load does this by
 *           itself; a client-side move leaves them on the link in the header or
 *           footer that was pressed, so the next Tab goes on from there.
 * Does NOT: scroll (the router owns the scroll), draw a ring (`#main-content`
 *           is `focus:outline-none`), or run on Back/Forward, where the reader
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
  // The page chose its own field (autofocus), or she moved between tabs of one
  // screen: leave the focus where it is. The same for a field she is typing in
  // and for a dialog that is open.
  // A link of the page just left is not such a place: Next keeps that page
  // mounted and hidden, and the browser has not taken the focus off it yet.
  const onScreen = active && active !== document.body && active.checkVisibility?.() !== false;
  if (onScreen) {
    if (main.contains(active) || active.matches(TYPING) || active.closest(OPEN_DIALOG)) return;
  }
  main.focus({ preventScroll: true });
}
