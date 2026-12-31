// @ts-check
"use client";
/**
 * Module:   OrderStepper
 * Purpose:  The «הוספה» control at the inline end of one product row on a
 *           business page that takes orders: «הוספה» at zero, − n + after,
 *           «אזל כרגע» when the business marked it sold out
 *           (the owner's own word; it stays until she turns it back, MEH-4503).
 * Does NOT: hold state — ProducerDetail owns the picks (lib/use-order-cart.js)
 *           and passes the quantity in. It is a sibling of the row's button,
 *           never inside it: a button inside a button is not reachable.
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx (the
 *           row), components/public/OrderBar.jsx (the sum)
 * History:  MEH-3216 stage 5b (creation; placement A, Sapir 14/11); daily
 *           stock (27/11: «+» stops at what is left, «נשארו N» at 3 or less,
 *           «אזל לימים הקרובים» when no offered day has any left); a bin in
 *           place of «−» at 1, «+» off at the per-item cap with its reason
 *           (21/12, MEH-4619); `outlined` for the /cart lines (22/12);
 *           the photo that flies to the bag (lib/fly-to-cart.js, 23/12);
 *           `compact` round «+» for the search card's price line (Sapir 24/12);
 *           `rule`: a product's minimum and step (27/12)
 */

import { useEffect, useRef } from "react";
import { Minus, Plus, Trash } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { PHOTO_ADD, PHOTO_CHIP } from "@/components/ui/overlay-icon-button";
import { LOW_STOCK_AT } from "@/lib/daily-stock";
import { flyToCart } from "@/lib/fly-to-cart";
import { MAX_QTY_PER_ITEM } from "@/lib/order-cart-picks";
import { ANY_QUANTITY, nextDown, nextUp } from "@/lib/order-quantity";

const ROUND = "w-11 h-11 flex items-center justify-center rounded-full focus-ring disabled:opacity-50";
// On a photo the circles are px, not rem: at 200% text two 88px circles were
// wider than the photo they lie on (review of the photo grid, 24/12).
const ROUND_ON_PHOTO = "size-touch flex items-center justify-center rounded-full focus-ring disabled:opacity-50";
// The filled pill on a product row; a line in /cart draws it outlined, so it
// does not compete with the page's one green button (Sapir 22/12).
const FILLED = "bg-action-primary text-white";
const OUTLINED = "border border-action-primary text-action-primary bg-surface";
// How long a press waits for its quantity to come back (it is there on the next draw).
const PRESS_MS = 1000;

/**
 * «הוספה» as a round «+»: on a photo a ground of its own, on a price line an outline.
 * @param {{ onPhoto: boolean, label: string, onClick: () => void }} props
 */
function RoundAdd({ onPhoto, label, onClick }) {
  return (
    <IconButton className={onPhoto ? PHOTO_ADD : ROUND} label={label} data-testid="order-add" onClick={onClick}>
      {onPhoto ? (
        <Plus size={20} weight="bold" aria-hidden="true" />
      ) : (
        <span className={`flex h-9 w-9 items-center justify-center rounded-full ${OUTLINED}`}>
          <Plus size={18} weight="bold" aria-hidden="true" />
        </span>
      )}
    </IconButton>
  );
}

/**
 * «הוספה» at zero: the round «+», or the word.
 * @param {{ product: { name: string }, round: boolean, onPhoto: boolean, main: boolean, onClick: () => void }} props
 */
function AddControl({ product, round, onPhoto, main, onClick }) {
  const t = useTranslations("producer.detail.order_cart");
  if (round) return <RoundAdd onPhoto={onPhoto} label={`${t("add")} ${product.name}`} onClick={onClick} />;
  return (
    <Button
      variant={main ? "primary" : "outlined"}
      size={main ? "md" : "sm"}
      className={main ? "w-full" : ""}
      data-testid="order-add"
      onClick={onClick}
    >
      {t("add")}
      <span className="sr-only"> {product.name}</span>
    </Button>
  );
}

/** The button that stands where the pressed one was. @param {number} qty @param {boolean} plusIsOff */
const counterpart = (qty, plusIsOff) => {
  if (qty === 0) return "[data-testid=order-add]";
  return plusIsOff ? "[data-testid=order-minus]" : "[data-testid=order-plus]";
};

/** Focus sits on another control of the page. @param {HTMLElement | null} root */
const focusIsElsewhere = (root) => {
  const active = document.activeElement;
  return Boolean(active && active !== document.body && !root?.contains(active));
};

/** @param {number | null} left @param {number} next the amount «+» would ask for */
const isLow = (left, next) => left !== null && (left <= LOW_STOCK_AT || next > left);
/** @param {number | null} left @param {number} next */
const hasStockNote = (left, next) => isLow(left, next) || next > MAX_QTY_PER_ITEM;

/**
 * «נשארו N» near the end, and whenever «+» has stopped, so a dead button
 * always says why. The same at the per-item cap (server-constants): «+» is
 * off and «עד 99 מכל מוצר» says why, instead of a tap that does nothing and
 * a vague pop-up (Sapir 21/12; Shopify greys + at the max and names it).
 * @param {{ left: number | null, next: number, words: string }} props
 */
function StockNote({ left, next, words }) {
  const t = useTranslations("producer.detail.order_cart");
  if (!hasStockNote(left, next)) return null;
  if (!isLow(left, next)) {
    return (
      <span className={`text-xs text-fg-muted ${words}`} data-testid="order-max-each">
        {t("max_each", { count: MAX_QTY_PER_ITEM })}
      </span>
    );
  }
  return (
    <span className={`text-xs text-fg-muted ${words}`} data-testid="order-left">
      {left === 0 ? t("sold_out_days") : t("left", { count: /** @type {number} */ (left) })}
    </span>
  );
}

/** The «−» button's name: out of the cart, one less, or a step less. @param {any} t @param {string} name @param {number} qty @param {number} down */
const minusLabel = (t, name, qty, down) => {
  if (down === 0) return t("remove_last", { name });
  return qty - down === 1 ? t("remove_one", { name }) : t("remove_some", { name, count: qty - down });
};

/** The most «+» may reach: the per-item cap, or what is left. @param {number | null} left */
const mostOf = (left) => Math.min(MAX_QTY_PER_ITEM, left ?? MAX_QTY_PER_ITEM);

/**
 * − n +, once something is picked.
 * @param {{ product: { name: string }, qty: number, set: (next: number) => void, full: boolean, outlined: boolean, onPhoto: boolean, rule: import("@/lib/order-quantity").QuantityRule }} props
 */
function QtyGroup({ product, qty, set, full, outlined, onPhoto, rule }) {
  const t = useTranslations("producer.detail.order_cart");
  const up = nextUp(qty, rule);
  const down = nextDown(qty, rule);
  const { name } = product;
  const round = onPhoto ? ROUND_ON_PHOTO : ROUND;
  return (
    <div
      role="group"
      aria-label={product.name}
      className={`flex items-center rounded-full ${outlined ? OUTLINED : FILLED}`}
      data-testid="order-stepper"
    >
      {/* «−» first: in RTL it lands on the right and «+» on the left, as in
        placement A (Sapir 14/11). */}
      {/* At 1 (or at the product's minimum) the «−» takes the line out, so it shows a bin and says so:
        removing the last one is a choice, not a slip (the pattern of large
        grocery apps; Sapir 21/12 industry check). */}
      <IconButton
        className={round}
        label={minusLabel(t, name, qty, down)}
        onClick={() => set(down)}
        data-testid="order-minus"
      >
        {down === 0 ? (
          <Trash size={16} weight="bold" aria-hidden="true" />
        ) : (
          <Minus size={16} weight="bold" aria-hidden="true" />
        )}
      </IconButton>
      <span
        className={`${onPhoto ? "min-w-[24px]" : "min-w-[1.5rem]"} text-center font-medium`}
        aria-live="polite"
        data-testid="order-qty"
      >
        {qty}
      </span>
      <IconButton
        className={round}
        label={up - qty === 1 ? t("add_one", { name }) : t("add_some", { name, count: up - qty })}
        onClick={() => set(up)}
        disabled={full}
        data-testid="order-plus"
      >
        <Plus size={16} weight="bold" aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/**
 * @param {{
 *   product: { id: string, name: string, in_stock: boolean, left?: number | null },
 *   qty: number,
 *   onChange: (id: string, qty: number) => void,
 *   outlined?: boolean,
 *   compact?: boolean,
 *   onPhoto?: boolean,
 *   main?: boolean,
 *   rule?: import("@/lib/order-quantity").QuantityRule,
 * }} props
 *   `compact`: at zero a round «+» in place of the word, same accessible name.
 *   `onPhoto`: the control lies on the product's photo, so «הוספה» is a round
 *   «+» and the words get a light ground of their own.
 *   `main`: «הוספה» is the window's main button, filled and full width.
 *   `rule`: the least one order takes and its step; «הוספה» adds the least.
 */
export default function OrderStepper({ product, qty, onChange, outlined = false, compact = false, onPhoto = false, main = false, rule = ANY_QUANTITY }) {
  const t = useTranslations("producer.detail.order_cart");
  const root = useRef(/** @type {HTMLSpanElement | null} */ (null));
  // The qty a press asked for, when that press hides the pressed button.
  const moved = useRef(/** @type {number | null} */ (null));
  // The qty an adding press asked for, and until when it counts: a refused add
  // leaves it behind, and a later change from another tab is not this press.
  const added = useRef(/** @type {{ want: number, until: number } | null} */ (null));
  // Daily stock: the most she can pick on any offered day; null = no limit.
  const left = typeof product.left === "number" ? product.left : null;
  /** @param {number} n */
  const plusOff = (n) => nextUp(n, rule) > mostOf(left);
  // «הוספה» and the − n + group replace each other, and «+» turns off at the
  // cap, so the button that was pressed is gone or dead. Put focus on its
  // counterpart, or a keyboard or screen reader user lands on <body> (fresh
  // review of #4837; #7100 review: at 99 focus moves to «−»). Only when qty
  // became what the press asked for: a refused add (cart full) leaves qty as
  // it was, and a later change from elsewhere must not steal focus.
  useEffect(() => {
    const want = moved.current;
    moved.current = null;
    if (want === null || want !== qty) return;
    // Focus went somewhere else meanwhile (another control on the page): leave it.
    if (focusIsElsewhere(root.current)) return;
    const target = counterpart(qty, plusOff(qty));
    /** @type {HTMLElement | null | undefined} */ (
      root.current?.querySelector(target)
    )?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on qty only; plusOff reads this render's props
  }, [qty]);
  // On a product row the photo travels to the bag once the add went through:
  // a refused one (cart full) leaves qty as it was, and this does not run.
  useEffect(() => {
    const press = added.current;
    added.current = null;
    if (press && press.want === qty && performance.now() < press.until) flyToCart(root.current);
  }, [qty]);
  /** @param {number} next */
  const set = (next) => {
    const hides = (qty === 0) !== (next === 0) || (!plusOff(qty) && plusOff(next));
    moved.current = hides ? next : null;
    added.current = next > qty ? { want: next, until: performance.now() + PRESS_MS } : null;
    onChange(product.id, next);
  };
  // Sold out with nothing picked: the words alone. With some already in the
  // cart (it sold out since), the stepper stays so «−» can take them out.
  const words = onPhoto ? PHOTO_CHIP : "";
  // Fewer left than one order may take is sold out for her.
  const noneLeft = left !== null && left < rule.least;
  if (!product.in_stock || (noneLeft && qty === 0)) {
    return (
      <span className={`text-sm text-fg-muted ${words}`} data-testid="order-sold-out">
        {noneLeft && product.in_stock ? t("sold_out_days") : t("sold_out")}
      </span>
    );
  }
  const next = nextUp(qty, rule);
  const low = <StockNote left={left} next={next} words={words} />;
  const noted = hasStockNote(left, next);
  const boxed = noted ? "flex flex-col items-center gap-0.5" : "contents";
  if (qty === 0) {
    return (
      <span ref={root} className={noted ? `flex flex-col items-center gap-0.5 ${main ? "w-full" : ""}` : "contents"}>
        <AddControl product={product} round={compact || onPhoto} onPhoto={onPhoto} main={main} onClick={() => set(rule.least)} />
        {low}
      </span>
    );
  }
  return (
    <span ref={root} className={boxed}>
      <QtyGroup product={product} qty={qty} set={set} full={plusOff(qty)} outlined={outlined} onPhoto={onPhoto} rule={rule} />
      {low}
    </span>
  );
}
