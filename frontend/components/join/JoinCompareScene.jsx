// @ts-check
/**
 * Module:   JoinCompareScene
 * Purpose:  One moment seen on both sides, over each comparison on
 *           /join/instagram. `ChatScene`: a customer asks a price by message,
 *           next to the same answer in a shop. `HandoffScene`: someone finds
 *           the business here and moves on to the business's own site.
 * Touches:  nothing: static drawings. The product is the sample bakery's.
 * Does NOT: copy the look or the mark of any messaging app or shop system.
 * Related:  app/[locale]/join/instagram/page.js (its only user).
 * History:  MEH-4574 (creation, 24/12/2026).
 */
import Image from "next/image";
import { ArrowLeft, LockSimple, MapPin, ShoppingBag, Truck } from "@phosphor-icons/react/ssr";

const CHALLAH = "/images/join/sample-challah.webp";
const BOX = "flex flex-col rounded-lg border border-border bg-surface-card p-4 sm:p-5";
const FAKE_BUTTON = "mt-auto rounded-full px-4 py-2 text-center text-sm font-semibold";
const BUBBLE = "w-fit max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed text-text";

/** @param {{ title: string, tag?: string, children: import("react").ReactNode }} props */
function Side({ title, tag, children }) {
  return (
    <div className="flex flex-col">
      <p className="mb-2 flex items-center justify-between gap-2 font-semibold text-text">
        {title}
        {tag && <span data-testid="join-sample-label" className="shrink-0 rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-xs font-medium">{tag}</span>}
      </p>
      <div className={`${BOX} grow`}>{children}</div>
    </div>
  );
}

/** @param {{ name: string, children: import("react").ReactNode }} props */
function Product({ name, children }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <Image src={CHALLAH} alt="" width={80} height={80} className="h-20 w-20 shrink-0 rounded-md object-cover" />
      <div className="min-w-0 leading-relaxed">
        <p className="font-semibold text-text">{name}</p>
        {children}
      </div>
    </div>
  );
}

/** @param {{ t: (key: string) => string, tag: string }} props */
export function ChatScene({ t, tag }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-6">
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

/** @param {{ t: (key: string) => string, tag: string }} props */
export function HandoffScene({ t, tag }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 md:gap-6">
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
        <p className="mb-4 flex items-center gap-2 text-text"><ShoppingBag size={20} aria-hidden="true" />{t("cart")}</p>
        <span className={`${FAKE_BUTTON} border border-text/40 text-text`}>{t("checkout")}</span>
      </Side>
    </div>
  );
}
