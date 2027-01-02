// @ts-check
"use client";

/**
 * Module:   SwipeDeck
 * Purpose:  One pile of cards, any kind: a finger moves the top card right to
 *           keep it or left to pass, and the next one comes forward. Everything
 *           a swipe does a button does too (WCAG 2.5.1), with «undo» and the
 *           arrow keys. Right keeps on /he and /en alike, as people know it
 *           from Tinder, so the buttons stand in that order in both.
 * Does NOT: know what a card is (`renderCard`), keep anything (`onSwipe`,
 *           `onUndo` tell the caller), or order, reserve or join: a swipe is
 *           too easy to do by mistake for that.
 * Why ours: no package fits React 19 and leaves the page free to scroll
 *           (react-tinder-card: React 18 at most, and it holds the finger). The
 *           structure is beUI's swipe-deck and the sideways-only drag is Kibo
 *           UI's deck, both MIT, rewritten on framer-motion, which the site
 *           has: `drag="x"` sets `touch-action: pan-y`, so up and down scroll.
 * Licences: Copyright (c) 2026 Saurabh Chauhan (github.com/starc007/ui-components)
 *           Copyright (c) shadcnblocks (github.com/haydenbleasel/kibo)
 *           The MIT text of both: SwipeDeck.LICENSE.txt beside this file,
 *           and the site's licence page (scripts/third-party-licenses.mjs).
 * Related:  components/surprise/SurpriseDeck.jsx (the first user).
 * History:  02/01/2027 (creation, Sapir: one swipe for every kind).
 */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { ArrowCounterClockwise, HeartStraight, X } from "@phosphor-icons/react";
import IconButton from "@/components/ui/IconButton";

/** @typedef {"left" | "right"} Direction */
/** @typedef {{ key: string, title: string }} Card */

/** A drag this long decides; a quick flick needs less. */
const DECIDE_PX = 100;
const FLICK_PX = 30;
const FLICK_SPEED = 500;
/** Cards drawn, the top one included: the next photos are loading before they are needed. */
const PILE = 3;
const STEP_SCALE = 0.05;
const STEP_PX = 10;
const TILT_PX = 200;
const TILT_DEG = 10;
const AWAY_PX = 480;
const LEAVE_S = 0.25;

/** @param {{ offset: { x: number }, velocity: { x: number } }} info @returns {Direction | null} */
export function directionOf({ offset, velocity }) {
  const flicked = Math.abs(velocity.x) > FLICK_SPEED && Math.abs(offset.x) > FLICK_PX
    && Math.sign(velocity.x) === Math.sign(offset.x);
  if (!flicked && Math.abs(offset.x) < DECIDE_PX) return null;
  return offset.x > 0 ? "right" : "left";
}

/** @type {import("framer-motion").Variants} */
const leave = {
  leave: (/** @type {Direction} */ direction) => ({
    x: direction === "right" ? AWAY_PX : -AWAY_PX,
    opacity: 0,
    transition: { duration: LEAVE_S, ease: "easeOut" },
  }),
};

/** What letting go now would do, in words as well: a heart alone can read as decoration. */
const STAMP = "pointer-events-none absolute top-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-base font-bold";

/** `from`: «undo» brings the card back in from the side it left by.
 * @param {{ depth: number, name?: string, from?: Direction | null, onBack: () => void, stamps: { keep: string, pass: string }, onRelease: (direction: Direction) => void, children: import("react").ReactNode }} props */
function PileCard({ depth, name, from, onBack, stamps, onRelease, children }) {
  const x = useMotionValue(0);
  const calm = useReducedMotion();
  const rotate = useTransform(x, [-TILT_PX, TILT_PX], calm ? [0, 0] : [-TILT_DEG, TILT_DEG]);
  const kept = useTransform(x, [FLICK_PX, DECIDE_PX], [0, 1]);
  const passed = useTransform(x, [-DECIDE_PX, -FLICK_PX], [1, 0]);
  const dragged = useRef(false);
  const top = depth === 0;
  // Once for one «undo»: onBack forgets the side, so a page shown again by Back
  // replays nothing. A card still on its way out is only turned round.
  const enter = useEffectEvent(() => {
    if (!from) return;
    onBack();
    if (calm) return;
    x.set(from === "right" ? AWAY_PX : -AWAY_PX);
    animate(x, 0, { duration: LEAVE_S, ease: "easeOut" });
  });
  useLayoutEffect(() => enter(), []);
  return (
    <motion.div
      role="group"
      aria-label={name}
      aria-hidden={top ? undefined : true}
      inert={!top}
      data-testid={top ? "swipe-card" : undefined}
      className={`absolute inset-0 select-none ${top ? "cursor-grab active:cursor-grabbing" : ""}`}
      style={{ x, rotate, zIndex: PILE - depth }}
      initial={false}
      // x and opacity too: «undo» can call a card back while it is still leaving.
      animate={{ x: 0, opacity: 1, scale: 1 - depth * STEP_SCALE, y: depth * STEP_PX }}
      variants={leave}
      // Only the top card flies out; one that «undo» pushed off the back just goes.
      exit={top ? "leave" : undefined}
      drag={top ? "x" : false}
      dragSnapToOrigin
      dragMomentum={false}
      onDragStart={() => { dragged.current = true; }}
      onDragEnd={(_event, info) => {
        // The click of this same press comes right after it, before any timer.
        setTimeout(() => { dragged.current = false; }, 0);
        const direction = directionOf(info);
        if (direction) onRelease(direction);
      }}
      // The finger that moved the card is not a tap on the link under it.
      onClickCapture={(event) => {
        if (!dragged.current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
      {top && (
        <>
          <motion.span aria-hidden="true" style={{ opacity: kept }} className={`${STAMP} left-4 bg-primary text-white`}>{/* rtl-ok: the side the finger came from */}
            <HeartStraight size={24} weight="fill" />{stamps.keep}
          </motion.span>
          <motion.span aria-hidden="true" style={{ opacity: passed }} className={`${STAMP} right-4 bg-surface text-text`}>{/* rtl-ok: the side the finger came from */}
            <X size={24} weight="bold" />{stamps.pass}
          </motion.span>
        </>
      )}
    </motion.div>
  );
}

const ROUND = "grid place-items-center rounded-full border border-border bg-surface transition-colors duration-fast focus-ring disabled:opacity-50";

/**
 * A new round is a new `key` on the deck. `pileClass` is the height the page has
 * for the pile, with the buttons still above a phone's bottom bar. `onSwipe`
 * returns false when the card was not kept and the page says so itself.
 * `takeFocus`: this round replaced another, so the button that asked for it is gone.
 * @template {Card} T
 * @param {{
 *   cards: T[],
 *   renderCard: (card: T) => import("react").ReactNode,
 *   onSwipe: (card: T, direction: Direction, place: number) => boolean | void,
 *   onUndo: (card: T, direction: Direction) => void,
 *   done: import("react").ReactNode,
 *   pileClass: string,
 *   takeFocus?: boolean,
 *   labels: { deck: string, pass: string, keep: string, undo: string, place: (place: number, of: number) => string,
 *     said: (direction: Direction | "back", title: string) => string },
 * }} props
 */
export default function SwipeDeck({ cards, renderCard, onSwipe, onUndo, done, pileClass, takeFocus = false, labels }) {
  const [past, setPast] = useState(/** @type {Direction[]} */ ([]));
  const [said, setSaid] = useState("");
  const [back, setBack] = useState(/** @type {Direction | null} */ (null));
  const root = useRef(/** @type {HTMLElement | null} */ (null));
  const pile = useRef(/** @type {HTMLDivElement | null} */ (null));
  const end = useRef(/** @type {HTMLDivElement | null} */ (null));
  const place = past.length;
  const top = cards[place];
  const last = past.at(-1);

  /** @param {Direction} direction */
  const swipe = (direction) => {
    if (!top) return;
    // The link she was on leaves with its card.
    if (pile.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true });
    setPast([...past, direction]);
    setBack(null);
    const taken = onSwipe(top, direction, place + 1) !== false;
    setSaid([taken && labels.said(direction, top.title), cards[place + 1]?.title].filter(Boolean).join(". "));
  };
  const undo = () => {
    if (!last) return;
    const card = cards[place - 1];
    setPast(past.slice(0, -1));
    setBack(last);
    setSaid(labels.said("back", card.title));
    onUndo(card, last);
  };

  const onKey = useEffectEvent((/** @type {KeyboardEvent} */ event) => {
    // One press is one card: a key held down repeats.
    if (event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // The arrows are the deck's only while nothing else on the page is in use.
    const at = /** @type {Node} */ (event.target);
    if (at !== document.body && !root.current?.contains(at)) return;
    if (event.key === "ArrowRight") swipe("right");
    else if (event.key === "ArrowLeft") swipe("left");
  });
  useEffect(() => {
    const listen = (/** @type {KeyboardEvent} */ event) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const start = useEffectEvent(() => {
    if (takeFocus && document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  });
  useEffect(() => start(), []);

  // The last press greys the button it was on, and the focus with it.
  const over = !top;
  useEffect(() => {
    const at = document.activeElement;
    if (over && (at === document.body || root.current?.contains(at))) end.current?.focus({ preventScroll: true });
  }, [over]);

  return (
    <section ref={root} tabIndex={-1} aria-label={labels.deck} data-testid="swipe-deck" className="mx-auto w-full max-w-sm outline-none">
      {/* Room under the pile for the edges of the cards behind. */}
      <div ref={pile} className={`relative isolate mb-5 w-full ${pileClass}`}>
        {over && (
          <div ref={end} tabIndex={-1} className="absolute inset-0 grid place-items-center rounded-xl bg-background-alt p-6 text-center outline-none" data-testid="swipe-done">
            {done}
          </div>
        )}
        <AnimatePresence initial={false} custom={last}>
          {cards.slice(place, place + PILE).map((card, depth) => (
            <PileCard key={card.key} depth={depth} onRelease={swipe} stamps={labels} from={depth === 0 ? back : null} onBack={() => setBack(null)}
              name={depth === 0 ? `${labels.place(place + 1, cards.length)}: ${card.title}` : undefined}>
              {renderCard(card)}
            </PileCard>
          ))}
        </AnimatePresence>
      </div>
      <div dir="ltr" className="flex items-center justify-center gap-5">{/* rtl-ok: «keep» is on the right, where the swipe goes */}
        <IconButton label={labels.pass} onClick={() => swipe("left")} disabled={over} className={`${ROUND} h-14 w-14 text-text hover:bg-background-alt`} data-testid="swipe-pass">
          <X size={24} weight="bold" aria-hidden="true" />
        </IconButton>
        <IconButton label={labels.undo} onClick={undo} disabled={!last} className={`${ROUND} h-11 w-11 text-fg-muted hover:bg-background-alt`} data-testid="swipe-undo">
          <ArrowCounterClockwise size={20} aria-hidden="true" />
        </IconButton>
        <IconButton label={labels.keep} onClick={() => swipe("right")} disabled={over} className={`${ROUND} h-14 w-14 text-primary hover:bg-green-50`} data-testid="swipe-keep">
          <HeartStraight size={24} weight="bold" aria-hidden="true" />
        </IconButton>
      </div>
      {!over && (
        <p className="mt-3 text-center text-sm text-fg-muted" aria-hidden="true" data-testid="swipe-place">{labels.place(place + 1, cards.length)}</p>
      )}
      <p aria-live="polite" className="sr-only">{said}</p>
    </section>
  );
}
