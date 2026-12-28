// @ts-check
/**
 * Module:   JoinCompareScene
 * Purpose:  One moment seen on both sides, over each comparison on
 *           /join/compare. `ChatScene`: a customer asks a price by message,
 *           next to the same answer in a shop. `HandoffScene`: someone finds
 *           the business here and moves on to the business's own site.
 *           `MenuScene`: the list a photographed menu becomes.
 *           `SearchScene`: the page's first picture, a search and the shop it leads to.
 * Touches:  nothing: static drawings. The product is the sample bakery's.
 * Does NOT: copy the look or the mark of any messaging app or shop system.
 * Related:  app/[locale]/join/compare/page.js (its only user).
 * History:  MEH-4574 (creation, 24/12/2026).
 */
import Image from "next/image";
import { ArrowLeft, LockSimple, MagnifyingGlass, MapPin, ShoppingCartSimple, Truck } from "@phosphor-icons/react/ssr";
import SmallTitle from "@/components/ui/SmallTitle";
import RowList from "@/components/ui/RowList";

const SHOP_PHOTO = "/images/join/shop-cover.webp";
const CHALLAH = "/images/join/sample-challah.webp";
const BREAD = "/images/join/sample-bread.webp";
const BOX = "flex flex-col rounded-lg border border-border bg-surface-card p-4 sm:p-5";
const FAKE_BUTTON = "mt-auto rounded-full px-4 py-2 text-center text-sm font-semibold";
const BUBBLE = "w-fit max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed text-text";

/** @param {{ title: string, tag?: string, children: import("react").ReactNode }} props */
function Side({ title, tag, children }) {
  return (
    <div className="flex flex-col">
      <p className="mb-2 flex flex-wrap items-center justify-between gap-2 font-semibold text-text">
        {title}
        {tag && <span data-testid="join-sample-label" className="shrink-0 rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-compact font-medium">{tag}</span>}
      </p>
      <div className={`${BOX} grow`}>{children}</div>
    </div>
  );
}

/** @param {{ name: string, photo?: string, className?: string, children: import("react").ReactNode }} props */
function Product({ name, photo = CHALLAH, className = "mb-4", children }) {
  return (
    <div className={`flex flex-wrap items-center gap-3 ${className}`}>
      <Image src={photo} alt="" width={80} height={80} className="h-20 w-20 shrink-0 rounded-md object-cover" />
      <div className="min-w-[min(100%,7rem)] flex-1 leading-relaxed">
        <p className="font-semibold text-text">{name}</p>
        {children}
      </div>
    </div>
  );
}

/** @param {{ t: (key: string) => string, tag: string }} props */
export function ChatScene({ t, tag }) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
      <Side title={t("scene_other")}>
        <div className="space-y-2">
          <p className={`${BUBBLE} bg-background-alt`}>{t("ask")}</p>
          <p className={`${BUBBLE} ms-auto bg-primary/10`}>{t("reply")}</p>
          <p className={`${BUBBLE} bg-background-alt`}>{t("ask2")}</p>
        </div>
      </Side>
      <Side title={t("scene_ours")} tag={tag}>
        <Product name={t("product")}>
          <p className="font-semibold text-text">{t("price")}</p>
          <p className="flex items-center gap-1.5 text-sm text-fg-muted"><Truck size={16} aria-hidden="true" />{t("delivery")}</p>
        </Product>
        <span className={`${FAKE_BUTTON} bg-primary/10 text-primary`}>{t("order")}</span>
      </Side>
    </div>
  );
}

/**
 * What a photographed menu becomes: a list with a photo and a price.
 * @param {{ t: (key: string) => string, tag: string }} props
 */
export function MenuScene({ t, tag }) {
  const items = [
    { name: t("social.product"), price: t("social.price"), photo: CHALLAH },
    { name: t("gains.menu.second"), price: t("gains.menu.second_price"), photo: BREAD },
  ];
  return (
    <Side title={t("gains.menu.scene")} tag={tag}>
      <RowList as="div">
        {items.map(({ name, price, photo }) => (
          <Product key={name} name={name} photo={photo} className="py-3 first:pt-0 last:pb-0">
            <p className="font-semibold text-text">{price}</p>
          </Product>
        ))}
      </RowList>
    </Side>
  );
}

/** @param {{ t: (key: string) => string, tag: string }} props */
export function HandoffScene({ t, tag }) {
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
      <Side title={t("scene_ours")} tag={tag}>
        <Product name={t("product")}>
          <p className="flex items-center gap-1.5 text-sm text-fg-muted"><MapPin size={16} aria-hidden="true" />{t("place")}</p>
        </Product>
        <span className={`${FAKE_BUTTON} inline-flex items-center justify-center gap-2 bg-primary/10 text-primary`}>
          {t("external_order")}
          <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
        </span>
      </Side>
      <Side title={t("scene_other")}>
        <p className="mb-4 flex items-center gap-2 rounded-full bg-background-alt px-4 py-1.5 text-sm text-text">
          <LockSimple size={16} aria-hidden="true" />{t("address")}
        </p>
        <p className="mb-4 flex items-center gap-2 text-text"><ShoppingCartSimple size={20} aria-hidden="true" />{t("cart")}</p>
        <span className={`${FAKE_BUTTON} border border-text/40 text-text`}>{t("checkout")}</span>
      </Side>
    </div>
  );
}

/**
 * The page's one strongest reason, drawn: a customer types a product, and the shop comes up.
 * @param {{ name: string, t: (key: string) => string, tag: string }} props
 */
export function SearchScene({ name, t, tag }) {
  return (
    <div className="mx-auto w-full max-w-md rounded-lg bg-background-alt p-4 sm:p-6 lg:max-w-none" data-testid="join-compare-page-picture">
      <SmallTitle className="mb-2">{t("hero.search_label")}</SmallTitle>
      <p className="flex items-center gap-3 rounded-full border border-border bg-surface-card px-5 py-3 text-lg text-text">
        <MagnifyingGlass size={20} className="shrink-0 text-primary" aria-hidden="true" />
        {t("hero.query")}
      </p>
      <SmallTitle className="mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
        {t("hero.result_label")}
        <span data-testid="join-sample-label" className="rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-compact font-medium">{tag}</span>
      </SmallTitle>
      {/* A row on a phone, so the shop's name and price stand on the first screen. */}
      <div className="flex flex-wrap overflow-hidden rounded-lg border border-border bg-surface-card sm:block">
        <div className="relative min-h-24 w-28 shrink-0 sm:aspect-[2/1] sm:w-auto">
          <Image src={SHOP_PHOTO} alt="" fill priority sizes="(min-width: 640px) 440px, 112px" className="object-cover" />
        </div>
        <div className="min-w-[min(100%,9rem)] flex-1 p-3 sm:p-4">
          <p className="text-lg font-bold text-text">{name}</p>
          <p className="flex items-center gap-1.5 text-sm text-fg-muted"><MapPin size={16} className="shrink-0" aria-hidden="true" />{t("hero.place")}</p>
          <p className="mt-2 flex items-center gap-2 border-t border-border pt-2 text-text sm:mt-3 sm:justify-between sm:pt-3">
            <span>{t("social.product")}</span>
            <span className="shrink-0 font-semibold">{t("social.price")}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
