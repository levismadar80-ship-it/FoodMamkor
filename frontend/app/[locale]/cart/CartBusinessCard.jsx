// @ts-check
"use client";
/**
 * Module:   CartBusinessCard
 * Purpose:  One business's saved cart on /cart: the business, each line
 *           with its photo and the same − n + stepper as the order sheet
 *           (OrderSheetLines: a quantity is changed or a line taken out here),
 *           the total (and, for a business that delivers, that a delivery fee is
 *           not in it yet), how much is missing to the business's minimum, and two
 *           actions: «להמשך ההזמנה» (the business page with the order sheet
 *           open on the same cart, MEH-4821) and «לרוקן».
 * Touches:  GET /producers/{id} (name, page link) and
 *           GET /producers/{id}/order-menu (what is orderable now, prices);
 *           localStorage through saveCart / clearSavedCart, and
 *           noteUnavailable: what the menu read found gone, for the header.
 * Does NOT: send an order or pick a time: the order is sent from the business
 *           page (OrderSheet), which checks everything again. Prices here use
 *           the same rules as the business page's bar (lib/order-cart.js).
 * States:   loading (skeleton, for the name and for the lines) · the business no longer takes site orders
 *           (menu returns 404) · temporary menu error with retry · every line gone
 *           from the menu (same) · some lines gone (a note) · no time open (the reason, and
 *           the contact button in place of «להמשך ההזמנה») · all orderable.
 * Layout:   (22/12/2026, Sapir «מאשרת») the business's photo and name with a
 *           chevron to its page, a bin at the inline end that asks first
 *           (CartClearDialog); the lines with the price and «ליחידה», and an outlined
 *           stepper; «סה״כ» on its own row; «להמשך ההזמנה» full width. Big
 *           carts (Amazon, Etsy, Wolt) keep removal away from the checkout
 *           button; the 14/12 layout had «לרוקן» beside it.
 * History:  MEH-4069 follow-up 14/12/2026 (the cart page; photos, the
 *           stepper and the minimum after Sapir's «תחקור», same day);
 *           design pass 22/12/2026
 */

import { CaretLeft, Trash } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Link } from "@/i18n/navigation";
import OrderSheetLines from "@/components/public/OrderSheetLines";
import Button, { buttonLook } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import BusinessLogo from "@/components/BusinessLogo";
import IconButton from "@/components/ui/IconButton";
import ProductThumb from "@/components/ui/ProductThumb";
import RollingAmount from "@/components/ui/RollingAmount";
import { SkeletonBlock } from "@/components/Skeleton";
import { useOrderBusiness } from "@/app/[locale]/order/[id]/OrderBusinessLinks";
import { GetOrderMenuProducersProducerIdOrderMenuGetResponse } from "@/lib/generated/api.zod";
import { keepOrderable, multiBuySavingAgorot, pickedLine, pickedTotalAgorot, setQty, withDailyStock } from "@/lib/order-cart";
import { openOrderPath } from "@/lib/order-link";
import { fulfilmentsOffered, withShippable } from "@/lib/order-sheet";
import { splitKey } from "@/lib/product-variants";
import { clearSavedCart, noteUnavailable, readSavedCart, restoreCartLine, saveCart } from "@/lib/order-cart-saved";
import { dismissToast, showToast } from "@/lib/toast";
import NoOpenTimes from "@/components/public/NoOpenTimes";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import { getPrimaryContactHref } from "@/lib/contact-method";
import MinOrderProgress from "@/components/public/MinOrderProgress";
import { formatAgorot } from "@/lib/money";
import { shekelsText } from "@/lib/product-orders";
import { producerPath } from "@/lib/producer-path";
import { currentOpener } from "@/lib/opener";
import { useApi } from "@/lib/use-api";
import CartClearDialog from "./CartClearDialog";

const BUSINESS_PHOTO_PX = 40;

function parseMenu(/** @type {unknown} */ data) {
  return withDailyStock(GetOrderMenuProducersProducerIdOrderMenuGetResponse.parse(data));
}

/**
 * The lines of a cart that can still be ordered, priced as the business
 * page's bar prices them.
 * @param {Record<string, number>} picks
 * @param {import("@/lib/order-cart").OrderMenu} menu
 */
function cartLines(picks, menu) {
  const byId = new Map(menu.products.map((p) => [p.id, p]));
  const kept = keepOrderable(picks, menu.products);
  const lines = Object.entries(kept).flatMap(([key, qty]) => {
    const line = pickedLine(byId, key);
    return line ? [{ key, qty, line }] : [];
  });
  const estimate = lines.some(({ line }) => (line.variant ? line.variant.price_is_estimate : line.product.price_is_estimate));
  const shown = Object.fromEntries(lines.map(({ key, qty }) => [key, qty]));
  // After any «3 ב-100» deal, as the order bar and the server charge it.
  const total = pickedTotalAgorot(shown, menu.products);
  const saving = multiBuySavingAgorot(shown, menu.products);
  const short = menu.min_order_agorot != null && total < menu.min_order_agorot ? menu.min_order_agorot - total : 0;
  return { lines, shown, byId, total, saving, estimate, short, minimum: menu.min_order_agorot, gone: Object.keys(picks).length - lines.length };
}

/**
 * Whether this cart can be sent to her: a delivery fee is then added to «סה״כ»
 * in the order window.
 * @param {import("@/lib/order-cart").OrderMenu} menu
 * @param {ReturnType<typeof cartLines>} priced
 */
function cartDelivers(menu, { shown: picks, byId }) {
  const hasAlcohol = Object.keys(picks).some((key) => byId.get(splitKey(key).productId)?.contains_alcohol);
  const ways = withShippable(fulfilmentsOffered(menu, hasAlcohol), { picks, byId, split: splitKey });
  return ways.some((way) => way !== "pickup");
}

// Long enough to read the line and reach the button (Gmail offers 5 to 30 s).
const UNDO_MS = 8000;

// Taken off when the cart is emptied and when /cart is left (CartClient): an
// undo pressed later would write a cart no page shows, or bring back a sent one.
const UNDO_ID = "cart-line-removed";
export const dropCartUndo = () => dismissToast(UNDO_ID);

/**
 * The pressed button left the page. Focus goes to line `at` of this cart (the
 * one that took the place, or the one that came back), else to the page title.
 * @param {string} producerId @param {number} at
 */
function focusLine(producerId, at) {
  setTimeout(() => {
    const lines = document.querySelectorAll(`[data-producer-id="${producerId}"] [data-testid="order-sheet-line"]`);
    const next = lines[Math.min(at, lines.length - 1)]?.querySelector("button") ?? document.getElementById("cart-title");
    /** @type {HTMLElement | null} */ (next)?.focus();
  }, 0);
}

/** @param {{ producerId: string, picks: Record<string, number> }} props */
export default function CartBusinessCard({ producerId, picks }) {
  const t = useTranslations("cart");
  const tCommon = useTranslations("common"); // one «ביטול» that undoes, as in DismissHintNotice
  const tShare = useTranslations("share");
  const tError = useTranslations("error");
  const [storageFailed, setStorageFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const { data: producer, isLoading: businessLoading } = useOrderBusiness(producerId);
  const { data, error, isLoading, isValidating, mutate } = useApi(`/producers/${producerId}/order-menu`, { transform: parseMenu, view: "cart-menu" });
  const menu = error ? null : data;
  const retryableError = error && error.response?.status !== 404;
  // The header's number leaves out what this read found gone (a 404: all).
  const stopped = error?.response?.status === 404;
  // Keyed on which lines there are, not on `picks`: a note is itself a storage
  // write, and two /cart tabs with menus of different ages would answer each
  // other's note for ever.
  const lineKeys = Object.keys(picks).join();
  useEffect(() => {
    if (menu) noteUnavailable(producerId, keepOrderable(readSavedCart(producerId) ?? {}, menu.products));
    else if (stopped) noteUnavailable(producerId, {});
  }, [producerId, lineKeys, menu, stopped]);
  const href = producer ? producerPath(producer) : null;
  const name = producer?.name ?? tShare("wa_message_business_fallback");
  const priced = menu ? cartLines(picks, menu) : null;
  const usable = Boolean(priced && priced.lines.length > 0);
  // MEH-4467: nothing to pick in the order window, so the main button is the
  // business's own contact channel. The page stays one tap away, on its name.
  const noTimes = menu?.slots?.length === 0;
  const contactable = Boolean(producer && getPrimaryContactHref(producer));
  const canContact = noTimes && contactable;
  // No online order here any more: the way on is to ask the business itself.
  const closed = !isLoading && !retryableError && !usable;
  const clear = () => {
    setAsking(false);
    dropCartUndo();
    const cleared = clearSavedCart(producerId);
    setStorageFailed(!cleared);
    // The card, and the bin the dialog hands focus back to, leave with the
    // cart: move focus to the page title after they are gone, not to <body>.
    if (cleared) setTimeout(() => document.getElementById("cart-title")?.focus(), 0);
  };

  /** A line taken out can be put back for a few seconds. */
  const change = (/** @type {string} */ key, /** @type {number} */ qty) => {
    const saved = saveCart(producerId, setQty(picks, { id: key, qty }));
    setStorageFailed(!saved);
    if (!saved || qty > 0) return;
    const line = { key, qty: picks[key], at: Object.keys(picks).indexOf(key) };
    // Its place among the lines on the page: a product no longer sold has none.
    const row = Object.keys(priced?.shown ?? {}).indexOf(key);
    showToast.info(t("line_removed"), {
      id: UNDO_ID,
      duration: UNDO_MS,
      action: {
        label: tCommon("undo"),
        // This card may be gone by then (its last line was the one taken
        // out), so the undo reads the saved cart, not this render.
        onClick: () => {
          if (restoreCartLine(producerId, line)) focusLine(producerId, row);
          else showToast.error(tError("generic"));
        },
      },
    });
    if (currentOpener()?.closest(`[data-producer-id="${producerId}"]`)) focusLine(producerId, row);
  };

  return (
    <Card as="section" data-testid="cart-business" data-producer-id={producerId}>
      <div className="flex flex-wrap items-center gap-3 pb-3">
        {businessLoading ? (
          // Not the «בית עסק» fallback: that is for a read that failed, and
          // while loading it looks like the business's name.
          <span aria-busy="true" className="flex-1 min-w-0 min-h-11 flex items-center gap-3" data-testid="cart-business-loading">
            <SkeletonBlock watch className="block w-10 h-10 shrink-0 rounded-full" />
            <SkeletonBlock className="block h-5 w-1/2" />
          </span>
        ) : (
          <BusinessName producer={producer} href={href} name={name} />
        )}
        <IconButton
          label={t("clear")}
          onClick={() => setAsking(true)}
          data-testid="cart-clear"
          className="shrink-0 -me-2 w-11 h-11 flex items-center justify-center rounded-full text-fg-muted hover:text-danger-600 focus-ring"
        >
          <Trash size={20} aria-hidden="true" />
        </IconButton>
      </div>

      {isLoading ? (
        <div aria-busy="true" className="space-y-2">
          <SkeletonBlock watch className="block h-5 w-3/4" />
          <SkeletonBlock className="block h-5 w-1/2" />
        </div>
      ) : retryableError ? (
        <div className="space-y-2">
          <p role="status" className="text-base text-fg-muted">{tError("generic")}</p>
          <Button variant="text" size="sm" busy={isValidating} onClick={() => void mutate()}>
            {tError("retry")}
          </Button>
        </div>
      ) : usable && priced ? (
        <>
          <div className="border-t border-border">
            {/* − to 0 takes the line out; the last line out removes the cart. */}
            <OrderSheetLines cartLook picks={priced.shown} byId={priced.byId} onChange={change} />
          </div>
          {/* MEH-4467: on vacation or with no window, said here and not only in the order window. */}
          {noTimes && <div className="mt-2"><NoOpenTimes producer={producer} allFull={Boolean(menu?.full_slots?.length)} testId="cart-no-slots" /></div>}
          {priced.gone > 0 && <p className="mt-2 text-sm text-fg-muted" data-testid="cart-some-gone">{t("some_gone")}</p>}
          <MinOrderProgress className="mt-2" total={priced.total} minimum={priced.minimum} shortText={t("min_short", { sum: formatAgorot(priced.short) })} />
        </>
      ) : (
        <p className="border-t border-border pt-3 text-base text-fg-muted" data-testid="cart-not-orderable">{menu ? t("all_gone") : t("not_taking")}</p>
      )}
      {closed && contactable && <div className="mt-3"><PrimaryContactButton producer={producer} /></div>}

      {storageFailed && <p role="status" className="mt-2 text-base text-fg-muted">{tError("generic")}</p>}
      {usable && priced && <CartTotal total={priced.total} saving={priced.saving} estimate={priced.estimate} />}
      {menu && priced && usable && cartDelivers(menu, priced) && (
        <p className="mt-1 text-sm text-fg-muted" data-testid="cart-delivery-later">{t("delivery_fee_later")}</p>
      )}
      {usable && canContact && <div className="mt-3"><PrimaryContactButton producer={producer} /></div>}
      {usable && href && !canContact && (
        <Link href={noTimes ? href : openOrderPath(href)} className={`${buttonLook("primary", "md")} w-full mt-3`} data-testid="cart-continue">
          {noTimes ? t("to_business") : tCommon("continue_order")}
        </Link>
      )}
      {usable && businessLoading && <SkeletonBlock className="block h-11 w-full mt-3" />}
      {asking && <CartClearDialog name={name} onConfirm={clear} onClose={() => setAsking(false)} />}
    </Card>
  );
}

/**
 * The business's photo (its logo, never cropped, MEH-3611; else its first
 * gallery photo, else its initial) and its name, linked to its page with a chevron that says so.
 * @param {{ producer: any, href: string | null, name: string }} props
 */
function BusinessName({ producer, href, name }) {
  const logo = producer?.logo_url || null;
  const face = (
    <>
      {logo ? <BusinessLogo url={logo} size={BUSINESS_PHOTO_PX} className="shrink-0" /> : <ProductThumb src={producer?.images?.[0] || null} name={name} px={BUSINESS_PHOTO_PX} className="w-10 h-10 rounded-full" initialClassName="text-lg" decorative />}
      <span className="min-w-0 font-semibold text-lg [overflow-wrap:anywhere]" translate="no">{name}</span>
    </>
  );
  return href ? (
    <Link href={href} className="flex-auto basis-40 min-w-0 min-h-11 flex items-center gap-3 text-primary hover:underline focus-ring rounded-md" data-testid="cart-business-link">
      {face}
      <CaretLeft size={16} weight="bold" aria-hidden="true" className="shrink-0 ltr:rotate-180" />
    </Link>
  ) : (
    <span className="flex-1 min-w-0 flex items-center gap-3 text-text">{face}</span>
  );
}

/** «סה״כ» and the sum on one row, as the order sheet prints them; above
 * them what a quantity deal took off, so the lines add up. @param {{ total: number, saving: number, estimate: boolean }} props */
function CartTotal({ total, saving, estimate }) {
  const t = useTranslations("producer.detail.order_sheet");
  const amount = shekelsText(total);
  return (
    <div className="mt-3 pt-3 border-t border-border">
      {saving > 0 && (
        <div className="mb-1 flex items-center justify-between gap-3 text-sm text-fg-muted" data-testid="cart-deal-saving">
          <span>{t("deal_saving_label")}</span>
          <span className="tabular-nums">
            {t.rich("deal_saving_amount", { amount: shekelsText(saving), num: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 font-semibold text-lg" data-testid="cart-total">
        <span>{t("total_label")}</span>
        <span className="tabular-nums">
          <RollingAmount text={t(estimate ? "amount_estimate" : "amount", { amount })} amount={amount} />
        </span>
      </div>
    </div>
  );
}
