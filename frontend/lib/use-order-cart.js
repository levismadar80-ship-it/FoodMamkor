// @ts-check
"use client";
/**
 * Module:   use-order-cart
 * Purpose:  The buyer's picks on one business page, held by ProducerDetail so
 *           the product rows and the order bar read the same state.
 * Touches:  GET /producers/{id}/order-menu, once per business, and only when
 *           the page payload says `takes_site_orders`; inside the owner's
 *           preview GET /producers/me/order-menu/preview instead (MEH-3746).
 *           The picks are kept per business in localStorage
 *           (lib/order-cart-saved.js) and restored on the first menu load,
 *           checked against the menu read then; never inside the preview.
 *           Only her own changes (and «להזמין שוב») write it, so a product
 *           sold out for today stays saved; she is told once, on restore
 *           (`cart.some_gone` / `cart.all_gone`). A second tab on the same
 *           business follows this one (`storage` event, MEH-4467).
 *           On the first load, one toast says what left the saved cart or
 *           changed its price since (lib/cart-changes.js, MEH-4467).
 * Does NOT: hold anything but product keys and quantities. The other
 *           hand-offs in are «להזמין שוב» (lib/order-again.js): a stash left
 *           by the order page, and a cart link (lib/order-link.js, MEH-2109),
 *           each merged once when the menu loads; the link wins.
 * Related:  lib/order-cart.js (the pure helpers this wraps)
 * History:  MEH-3216 stage 5b (creation); MEH-3746 (inside the owner's
 *           preview: her own menu, read even while ordering is off);
 *           MEH-3764 («להזמין שוב» hand-off); 30/11/2026 (saved cart);
 *           MEH-4518 (the owner's free lines count in the bar);
 *           MEH-2109 (cart link from an AI assistant);
 *           MEH-4821 (`?order=open` from /cart, `openRequests`);
 *           MEH-4575 (remembers how she reached the page, lib/order-channel.js)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import { applyOrderAgain, takeOrderAgain } from "@/lib/order-again";
import { takeCartLink, takeOpenOrder } from "@/lib/order-link";
import { rememberChannel } from "@/lib/order-channel";
import { repricedLines, seenNow } from "@/lib/cart-changes"; // MEH-4467
import { isSavedCartChange, noteUnavailable, readSavedCart, readSeen, saveCart, saveSeen, unavailableLines } from "@/lib/order-cart-saved";
import { isolate } from "@/lib/bidi";
import { shekelsText } from "@/lib/product-orders";
import { showToast } from "@/lib/toast";
import { keepOrderable, loadOrderMenu, loadOwnerMenuPreview, pickedCount, pickedTotalAgorot, setQty } from "@/lib/order-cart";
import { freeCount, freeTotalAgorot, useFreeLines } from "@/lib/manual-free-lines";
import { useManualOrder, useOwnerOrderMenu } from "@/lib/preview-mode";

/** @typedef {import("@/lib/order-cart").OrderMenu} OrderMenu */
/** @typedef {import("@/lib/order-cart").MenuProduct} MenuProduct */

/**
 * @typedef {{
 *   menu: OrderMenu | null,
 *   pending: boolean,
 *   byId: Map<string, MenuProduct>,
 *   picks: Record<string, number>,
 *   change: (id: string, qty: number) => void,
 *   reload: () => void,
 *   failed: boolean,
 *   count: number,
 *   totalAgorot: number,
 *   openRequests: number,
 * }} OrderCart
 */

/**
 * The one toast that says what «להזמין שוב» put in the cart.
 * @param {(key: string, values?: Record<string, string>) => string} t
 * @param {{ added: number, skipped: string[] }} result
 */
function orderAgainToast(t, { added, skipped }, reason) {
  // MEH-4125: after «לשנות את ההזמנה» the order was cancelled seconds ago, so
  // «מהפעם הקודמת» would read wrong; the toast says it was cancelled.
  const k = reason === "change" ? "change_" : "";
  if (added === 0) showToast.info(t(`${k}none_available`));
  else if (skipped.length > 0) showToast.info(t(`${k}added_some`, { names: skipped.join(", ") }));
  else showToast.success(t(`${k}added_all`));
}

/**
 * The toast for a cart link (lib/order-link.js): it carries no names, so a
 * partial fill says so without listing them.
 * @param {(key: string) => string} t
 * @param {{ added: number, skipped: string[] }} result
 */
function cartLinkToast(t, { added, skipped }) {
  if (added === 0) showToast.info(t("link_none_available"));
  else if (skipped.length > 0) showToast.info(t("link_added_some"));
  else showToast.success(t("link_added_all"));
}

/**
 * What fills the cart on this load: a cart link in the address bar wins over
 * a «להזמין שוב» stash (both are one-shot; the link is what she just opened).
 * @param {string} producerId
 */
function takeCartFill(producerId) {
  const link = takeCartLink();
  if (link) return { lines: link.map((line) => ({ ...line, name: "" })) /* cartLinkToast shows no names */, toast: cartLinkToast };
  const stash = takeOrderAgain(producerId);
  return stash ? { lines: stash.lines, reason: stash.reason, toast: orderAgainToast } : null;
}

/** The menu read, only when it answers for this business. @param {OrderMenu | null | undefined} read @param {string} producerId */
const menuOf = (read, producerId) => (read && read.producer_id === producerId ? read : null);

/** What of these picks this menu can take; nothing without a menu. @param {OrderMenu | null} menu @param {Record<string, number>} picks @returns {Record<string, number>} */
const orderableIn = (menu, picks) => (menu ? keepOrderable(picks, menu.products) : {});

/** The saved cart, empty when there is none. @param {string} producerId @returns {Record<string, number>} */
const savedPicks = (producerId) => readSavedCart(producerId) ?? {};

/** @type {Record<string, number>} */
const NO_PICKS = Object.freeze({});
/** @type {import("@/lib/manual-free-lines").FreeLine[]} */
const NO_FREE = [];

/**
 * Notes which saved lines are gone. When that is new, returns what says so.
 * @param {string} producerId
 * @param {Record<string, number>} stillThere the saved lines that can still be ordered
 * @param {(key: string) => string} tCart
 */
function noteGone(producerId, stillThere, tCart) {
  if (!noteUnavailable(producerId, stillThere)) return null;
  return Object.keys(stillThere).length > 0 ? tCart("some_gone") : tCart("all_gone");
}

/**
 * MEH-4467: the saved lines whose price moved since she last saw them; today's
 * prices are kept for the next visit.
 * @param {string} producerId
 * @param {Record<string, number>} saved
 * @param {MenuProduct[]} products
 */
function noteRepriced(producerId, saved, products) {
  const before = readSeen(producerId);
  saveSeen(producerId, seenNow(saved, products, before));
  return repricedLines(saved, products, before);
}

const PRICES_TOAST_MS = 8000; // names and prices to read, so longer than a plain message

/**
 * One toast for all that changed in her saved cart since the last visit.
 * @param {(key: string, values?: Record<string, string>) => string} t
 * @param {(key: string) => string} tCart
 * @param {{ gone: string | null, moved: { name: string, price: number }[] }} changes
 */
function cartChangesToast(t, tCart, { gone, moved }) {
  const names = moved.map((line) => t("cart_repriced_line", { name: isolate(line.name), price: shekelsText(line.price) })).join(", ");
  const said = [gone, names && t("cart_repriced", { names })].filter(Boolean);
  if (said.length === 0) return;
  showToast.info(said.join(" "), {
    ...(names ? { duration: PRICES_TOAST_MS } : {}),
    ...(gone ? { action: { label: tCart("title"), href: "/cart" } } : {}),
  });
}

/**
 * @param {{ id?: string, takes_site_orders?: boolean } | null | undefined} producer
 * @returns {OrderCart}
 */
export function useOrderCart(producer) {
  const t = useTranslations("order_again");
  const tApi = useTranslations("error.api"); // MEH-4467: one sentence with the server's «not taking» answer
  const tCart = useTranslations("cart");
  const producerId = producer?.id;
  // MEH-3746: the owner's preview shows the order form before ordering is on.
  // Only where the page opts in (OrderPreviewClient), never from preview mode
  // alone: the draft-preview page has no owner session (fresh review).
  const preview = useOwnerOrderMenu();
  // MEH-4518: the owner's lines that are not on the menu count in the bar.
  const allFree = useFreeLines();
  const free = useManualOrder() ? allFree : NO_FREE;
  const takesOrders = preview || Boolean(producer?.takes_site_orders);
  const [menu, setMenu] = useState(/** @type {OrderMenu | null} */ (null));
  // MEH-4452: the business whose menu read has ended (with a menu or not).
  // Until then a business that takes orders is `pending`, so the page can
  // hold the place of what the menu brings instead of moving when it lands.
  const [readFor, setReadFor] = useState(/** @type {string | null} */ (null));
  const [picks, setPicks] = useState(/** @type {Record<string, number>} */ ({}));
  // Bumped to read the menu again: the order sheet does it when the server
  // says a pick is no longer orderable, so the sold-out line drops out of the
  // picks and the page shows «אזל כרגע» (fresh review of #4837).
  const [failed, setFailed] = useState(false); // the menu read broke (MEH-4467)
  const [generation, setGeneration] = useState(0);
  const reload = useCallback(() => setGeneration((n) => n + 1), []);
  // MEH-4821: how many times this page was reached with `?order=open`
  // (lib/use-order-sheet-open.js opens the sheet when it goes up).
  const [openRequests, setOpenRequests] = useState(0);
  // The saved cart is read once, on the first menu load of this business;
  // until then nothing is written, or the empty first render would erase it.
  const restoredFor = useRef(/** @type {string | null} */ (null));
  // The business whose cart the browser holds: from then on storage decides.
  const stored = useRef(/** @type {string | null} */ (null));
  // MEH-4467: the menu her picks are made against, for the snapshot kept with
  // them. A ref: `change` reads it and must not be rebuilt when it lands.
  const products = useRef(/** @type {MenuProduct[]} */ ([]));

  // MEH-4575: how she reached this business (?src=, its QR, Instagram), kept
  // for the order she sends from here. Never in the owner's own preview.
  useEffect(() => {
    if (producerId && !preview && producer?.takes_site_orders) rememberChannel(producerId);
  }, [producerId, preview, producer?.takes_site_orders]);

  useEffect(() => {
    // Nothing to read: what is returned below is empty while the business
    // takes no orders, so no state is reset here.
    if (!producerId || !takesOrders) return undefined;
    let live = true;
    let broke = false;
    const onFail = () => { broke = true; };
    (preview ? loadOwnerMenuPreview(onFail) : loadOrderMenu(producerId, onFail)).then((read) => {
      if (!live) return;
      setFailed(broke);
      // The owner route answers for HER business; a page of another business
      // never shows her menu.
      const loaded = menuOf(read, producerId);
      setMenu(loaded);
      products.current = loaded?.products ?? [];
      setReadFor(producerId);
      // Read with the menu, so the sheet opens in the same render that brings
      // the restored cart; a menu read that failed leaves it for a reload.
      const fromCart = Boolean(loaded) && takeOpenOrder();
      if (fromCart) setOpenRequests((n) => n + 1);
      // MEH-3764: read after the menu, so a stash is spent only once it can be
      // checked against what is orderable now.
      // MEH-2109: or a cart link an AI assistant handed her (lib/order-link.js).
      // From /cart the saved cart is what she just saw, so a stash left from
      // an earlier read that failed is dropped, not used (MEH-4821).
      const waiting = loaded ? takeCartFill(producerId) : null;
      const stash = fromCart ? null : waiting;
      // The saved cart joins on the first load only; a reload of the menu
      // (generation) keeps what is in memory.
      // The first load of a business replaces whatever the hook held, so a
      // cart never carries over from one business to the next.
      // So does an arrival from /cart: this page may be the one kept behind it
      // (MEH-3987), still holding the picks from before she changed them there.
      const first = Boolean(loaded) && !preview && (fromCart || restoredFor.current !== producerId);
      const saved = first ? savedPicks(producerId) : null;
      if (first) restoredFor.current = producerId;
      const kept = (/** @type {Record<string, number>} */ current) => orderableIn(loaded, current);
      // Restoring writes nothing back: a product sold out for today stays in
      // storage and returns when it is back (only her own changes save).
      const restore = (/** @type {Record<string, number>} */ current) => kept(saved ?? current);
      // What this read found gone, for the header's number. A failed read
      // says nothing; no menu without a failure is a business that stopped.
      const known = !preview && (Boolean(loaded) || !broke);
      const gone = known ? noteGone(producerId, orderableIn(loaded, savedPicks(producerId)), tCart) : null;
      // Not beside «להזמין שוב» or a link: that cart is a new one.
      const moved = loaded && !stash && saved ? noteRepriced(producerId, saved, loaded.products) : [];
      if (!stash || !loaded) {
        setPicks(restore);
        // Said once, when it is first noted; from /cart she just read it there.
        if (first && !fromCart) cartChangesToast(t, tCart, { gone, moved });
        return;
      }
      const again = applyOrderAgain({}, stash.lines, loaded.products);
      if (again.added === 0) {
        // Nothing from that order can be ordered now: keep the saved cart.
        setPicks(restore);
        stash.toast(t, again, stash.reason);
        return;
      }
      // «להזמין שוב» starts from that order, not from a cart saved earlier
      // (Wolt's «Order again» replaces the basket the same way).
      // The toast is worked out against an empty cart: a stash is read on the
      // first menu load after the order page sent her here, before any pick
      // could be made (picking needs the menu). The cart itself merges into
      // whatever it holds, to stay right if that ever changes.
      setPicks((current) => {
        const next = applyOrderAgain(kept(first ? {} : current), stash.lines, loaded.products).picks;
        if (!preview) {
          saveCart(producerId, next);
          saveSeen(producerId, seenNow(next, loaded.products, {}));
        }
        return next;
      });
      stash.toast(t, again, stash.reason);
    });
    return () => {
      live = false;
    };
    // `t` is read, not reacted to: a locale switch must not re-read the menu.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t is read, not reacted to, a locale switch must not re-read the menu
  }, [producerId, takesOrders, preview, generation]);

  // MEH-3764: «להזמין שוב» to a business that stopped taking site orders.
  // The button opens /producer/{id}, which reads the business fresh in the
  // browser, so a cached `takes_site_orders` (the /[slug] page's 60 s) is not
  // what decides this toast.
  useEffect(() => {
    if (!producerId || takesOrders) return;
    takeOpenOrder(); // nothing to open: only clean the address
    if (takeCartLink() || takeOrderAgain(producerId)) showToast.info(tApi("orders_not_taking"));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tApi is read, not reacted to, a locale switch must not toast again
  }, [producerId, takesOrders]);

  // MEH-4467: the same business open in two tabs is one cart. Without this the
  // second tab kept the cart after the first one sent it, and could send it again.
  useEffect(() => {
    if (!producerId || preview || !menu) return undefined;
    const read = () => setPicks(keepOrderable(readSavedCart(producerId) ?? {}, menu.products));
    const follow = (/** @type {StorageEvent} */ event) => {
      if (isSavedCartChange(event, producerId)) read();
    };
    // A page kept alive in the background hears nothing, and Back after a sent
    // order returns to it with the picks still in memory: catch up on return.
    // With storage blocked nothing is ever held there, so memory stays.
    if (stored.current === producerId) read();
    else if (readSavedCart(producerId)) stored.current = producerId;
    globalThis.addEventListener("storage", follow);
    return () => globalThis.removeEventListener("storage", follow);
  }, [producerId, preview, menu]);

  const open = takesOrders ? menu : null;
  const shown = open ? picks : NO_PICKS;
  const byId = useMemo(() => new Map((open?.products ?? []).map((p) => [p.id, p])), [open]);
  const change = useCallback(
    (/** @type {string} */ id, /** @type {number} */ qty) => {
      setPicks((current) => {
        const next = setQty(current, { id, qty });
        // Her own change is what is saved (an empty cart removes the entry);
        // never from the owner's preview, never before this business's menu.
        // A sold-out line she cannot see here stays saved beside it.
        if (producerId && !preview && restoredFor.current === producerId) {
          // Not saved (storage full): what is stored is older than her picks.
          // Only a line this page does not show: one it shows is hers to remove.
          const hidden = Object.entries(unavailableLines(producerId)).filter(([key]) => !(key in current));
          const all = { ...next, ...Object.fromEntries(hidden) };
          if (!saveCart(producerId, all)) stored.current = null;
          else if (readSavedCart(producerId)) {
            stored.current = producerId;
            saveSeen(producerId, seenNow(all, products.current, readSeen(producerId)));
          }
        }
        return next;
      });
    },
    [producerId, preview],
  );

  return {
    menu: open,
    pending: takesOrders && !open && readFor !== producerId,
    byId,
    picks: shown,
    change,
    reload,
    failed: takesOrders && failed,
    count: pickedCount(shown) + (open ? freeCount(free) : 0),
    totalAgorot: open ? pickedTotalAgorot(shown, open.products) + freeTotalAgorot(free) : 0,
    openRequests,
  };
}
