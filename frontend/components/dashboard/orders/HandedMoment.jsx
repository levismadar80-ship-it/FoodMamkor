// @ts-check
"use client";

/**
 * Module:   HandedMoment
 * Purpose:  What the business sees when it marks an order «נמסרה ללקוח» on the
 *           orders board: the card closes to one short line with a check, the
 *           line then leaves and the list folds; when it was the last one of
 *           «מאושרות» or «היום», the logo's flower opens above how many were
 *           handed over.
 * Does NOT: play for a decline, a cancel or «הלקוח לא הגיע», nor on the
 *           practice screen, the search or the calendar (a toast says it
 *           there). Does not hold the save back: the order is already
 *           «נמסרה» everywhere, only its line waits. Does not draw a second
 *           flower over the mark: the mark itself opens.
 * Related:  OrdersBoard.jsx (the one user), OrderActions.jsx (no toast where
 *           the line says it), lib/save-bloom.js, lib/use-list-fold.js
 * History:  Sapir 28/12/2026 (picked from a demo; wording the same day).
 */

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";

import SeedMark from "@/components/brand/SeedMark";
import Card from "@/components/ui/Card";
import { surfaceLook } from "@/components/ui/surface-look";
import { canAnimate } from "@/lib/motion-layer";
import { groupOrders, israelDay } from "@/lib/product-orders";
import { ORDER_ACCEPTED_STATUSES } from "@/lib/server-lists";
import { openSeedMark } from "@/lib/save-bloom";

const HOLD_MS = 900;
const FINGER_MS = 80;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const BLOOM_PX = 96;
/** The lists whose end is a moment: every order in them is still to be handed over. */
const ENDS = ["confirmed", "today"];

const LineShown = createContext(false);
export const HandedLineProvider = LineShown.Provider;
/** @returns {boolean} true where the closing line says «נמסרה», so no toast has to. */
export const useHandedLine = () => useContext(LineShown);

const todayInIsrael = () => israelDay(new Date().toISOString());

/** Whether a finger is on the screen now, so nothing moves under it. */
function useFinger() {
  const down = useRef(false);
  useEffect(() => {
    const read = (/** @type {TouchEvent} */ e) => {
      down.current = e.touches.length > 0;
    };
    const names = /** @type {const} */ (["touchstart", "touchend", "touchcancel"]);
    names.forEach((name) => window.addEventListener(name, read, { passive: true, capture: true }));
    return () => names.forEach((name) => window.removeEventListener(name, read, { capture: true }));
  }, []);
  return down;
}

/** @typedef {{ id: string, height: number, list: string }} ClosingLine */

/**
 * The lines on their way out, and when each one goes.
 * @param {() => void} onLeft a line has left the screen, and the button that was
 *   pressed with it, so the caller finds the focus a place
 */
function useClosing(onLeft) {
  const [closing, setClosing] = useState(/** @type {ClosingLine[]} */ ([]));
  const finger = useFinger();
  const timers = useRef(/** @type {Set<ReturnType<typeof setTimeout>>} */ (new Set()));
  const left = useRef(onLeft);
  const shown = useRef(0);
  useEffect(() => {
    left.current = onLeft;
  });
  // After the board is drawn without the line, so the place is there to focus.
  useEffect(() => {
    if (closing.length < shown.current) left.current();
    shown.current = closing.length;
  }, [closing]);
  useEffect(() => {
    const running = timers.current;
    return () => running.forEach(clearTimeout);
  }, []);
  const leaveIn = (/** @type {string} */ id, /** @type {number} */ ms) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      if (finger.current) {
        leaveIn(id, FINGER_MS);
        return;
      }
      setClosing((old) => old.filter((line) => line.id !== id));
    }, ms);
    timers.current.add(timer);
  };
  const close = (/** @type {ClosingLine} */ line) => {
    setClosing((old) => [...old, line]);
    leaveIn(line.id, HOLD_MS);
  };
  return { closing, close };
}

/**
 * @param {{ orders: any[], tools: Record<string, any[]>, onChanged: (order: any) => void, onLeft: () => void }} props
 *   tools: the group buys and bags of each list; a list that still holds one
 *   has not ended.
 */
export function useHandedMoment({ orders, tools, onChanged, onLeft }) {
  const { closing, close } = useClosing(onLeft);
  // Marked from this board; with the orders due today it is the count at the end.
  const [marked, setMarked] = useState(/** @type {{ id: string, day: string | null }[]} */ ([]));
  // The lists whose last order was handed over, until one holds an order again.
  const [ended, setEnded] = useState(/** @type {string[]} */ ([]));
  const bloomRef = useRef(false);
  // The orders as they are now: two answers can come back to one drawn board.
  const latest = useRef(orders);
  useEffect(() => {
    latest.current = orders;
  }, [orders]);

  const openIn = (/** @type {any[]} */ of) => {
    const lists = groupOrders(of);
    return ENDS.filter((key) => lists[key].length + (tools[key]?.length ?? 0) > 0);
  };
  const open = openIn(orders);
  if (ended.some((key) => open.includes(key))) setEnded(ended.filter((key) => !open.includes(key)));

  /**
   * @param {any} updated
   * @param {{ height: number, list: string }} [card] the card that closes, and
   *   the list it is in; without it the order only counts (search, «לא שולמו»)
   */
  const changed = (updated, card) => {
    const old = latest.current;
    const now = old.map((o) => (o.id === updated.id ? updated : o));
    latest.current = now;
    if (updated.status === "handed" && ORDER_ACCEPTED_STATUSES.includes(old.find((o) => o.id === updated.id)?.status)) {
      setMarked((all) => [...all, { id: updated.id, day: todayInIsrael() }]);
      if (card) {
        const after = openIn(now);
        const over = openIn(old).filter((key) => !after.includes(key));
        close({ id: updated.id, ...card });
        setEnded((all) => [...all, ...over]);
        if (over.length > 0) bloomRef.current = true;
      }
    }
    onChanged(updated);
  };

  const day = todayInIsrael();
  const mine = new Set(marked.filter((m) => m.day === day).map((m) => m.id));
  const count = orders.filter((o) => o.status === "handed" && (mine.has(o.id) || israelDay(o.slot_start) === day)).length;
  return { closing, ended, count, bloomRef, changed };
}

/**
 * The card, closed to one line. It opens at the card's height and shrinks.
 * @param {{ order: any, height: number }} props
 */
export function HandedLine({ order, height }) {
  const t = useTranslations("dashboard.producer.orders.status");
  const line = useRef(/** @type {HTMLLIElement | null} */ (null));
  const mark = useRef(/** @type {HTMLSpanElement | null} */ (null));
  useLayoutEffect(() => {
    if (!canAnimate()) return;
    // After the list has measured this line at rest (use-list-fold.js), before the paint.
    queueMicrotask(() => {
      const el = line.current;
      if (!el) return;
      const rest = el.offsetHeight;
      if (height > rest) el.animate([{ height: `${height}px` }, { height: `${rest}px` }], { duration: 340, easing: EASE });
      mark.current?.animate([{ transform: "scale(0.4)" }, { transform: "scale(1.15)", offset: 0.6 }, { transform: "scale(1)" }], { duration: 380, easing: EASE });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the card closes
  }, []);
  return (
    <Card as="li" ref={line} className="overflow-hidden" data-testid="order-handed-line">
      <div className="flex items-center gap-3">
        <span ref={mark} aria-hidden="true" className={`${surfaceLook("solid", "round")} grid size-7 shrink-0 place-items-center`}>
          <Check size={16} weight="bold" />
        </span>
        <span className="min-w-0 flex-1 truncate own-direction font-bold text-text">{order.customer_name}</span>
        <span className="shrink-0 text-sm font-medium text-green-700">{t("handed")}</span>
      </div>
    </Card>
  );
}

/**
 * The end of a list: the flower, opening once, and how many were handed over.
 * @param {{ count: number, bloomRef: import("react").RefObject<boolean> }} props
 */
export function HandedEnd({ count, bloomRef }) {
  const t = useTranslations("dashboard.producer.orders");
  const flower = useRef(/** @type {HTMLSpanElement | null} */ (null));
  // Before the first paint, so the open flower does not flash before it opens.
  useLayoutEffect(() => {
    if (!bloomRef.current) return;
    bloomRef.current = false;
    openSeedMark(flower.current);
  }, [bloomRef]);
  return (
    <div className="flex flex-col items-center gap-4 py-8 text-center" data-testid="orders-handed-end">
      <span ref={flower}><SeedMark size={BLOOM_PX} /></span>
      <p className="font-medium text-green-700">{t("bulk.moved_handed", { n: count })}</p>
    </div>
  );
}
