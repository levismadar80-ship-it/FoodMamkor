// @ts-check
/**
 * Module:   dialog-open
 * Purpose:  Is a dialog open that holds the page: a confirm, a form, a sheet.
 *           A screen that updates by itself waits for it to close.
 * Does NOT: count a card that leaves the page usable (`aria-modal="false"`:
 *           the install card, the chat window). It can stay up for as long as
 *           the page is open, and updates would never arrive.
 * Related:  lib/use-order-live.js, lib/use-orders-live.js
 * History:  23/12/2026, moved out of use-orders-live.js (MEH-3964) when the
 *           buyer's order page became its second user.
 */

const HOLDS_THE_PAGE = '[role="dialog"]:not([aria-modal="false"]), [role="alertdialog"], dialog[open]';

export const dialogOpen = () => document.querySelector(HOLDS_THE_PAGE) !== null;
