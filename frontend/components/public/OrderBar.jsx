// @ts-check
"use client";
/**
 * Module:   OrderBar
 * Purpose:  The bar at the bottom of a business page once the buyer picked at
 *           least one product: «להזמנה · {count} פריטים · {total} ₪», which
 *           opens the order sheet. On a phone it keeps the business's own
 *           contact button beside it as a round icon, so picking a product
 *           never hides the way to ask a question. Its round contact icon
 *           (ContactCircle) also sits beside «להזמנה» at the top of the page
 *           of a business that takes site orders (MEH-4001).
 * Does NOT: decide what can be ordered (lib/order-cart.js) or send anything
 *           (the order sheet does). It replaces StickyContactBar while it
 *           shows; ProducerDetail renders one or the other.
 * Related:  app/[locale]/producer/[id]/components/StickyContactBar.jsx (the
 *           contact link and its tracking, reused here unchanged)
 * History:  MEH-3216 stage 5b (creation; placement A, Sapir 14/11);
 *           MEH-4001 (ContactCircle, takesSiteOrdersFirst and scrollToProducts
 *           exported: the top of the page pairs «להזמנה» with the same circle
 *           before any product is picked); MEH-4261 (takesSiteOrdersFirst
 *           also needs an open pickup or delivery time)
 */

import { useTranslations } from "next-intl";

import { getCtaVariant } from "@/components/ContactCtaVariants";
import { getPrimaryContactHref, getPrimaryContactLabel, getPrimaryMethod, isPrimaryExternal } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { usePreviewMode } from "@/lib/preview-mode";
import { siteOrdersOpen } from "@/lib/order-cart"; // MEH-4261
import { shekelsText } from "@/lib/product-orders";
import { withReferralParams } from "@/lib/utils";

/**
 * @param {{
 *   producer: any,
 *   count: number,
 *   totalAgorot: number,
 *   onOpen: () => void,
 * }} props
 */
export default function OrderBar({ producer, count, totalAgorot, onOpen }) {
  const t = useTranslations();
  if (count < 1) return null;
  return (
    <div
      className="vv-pin fixed bottom-0 inset-x-0 z-sticky-bar flex justify-center gap-3 px-[14px] pointer-events-none"
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}
      data-testid="order-bar"
      data-chat-hide=""
    >
      <ContactCircle producer={producer} className="lg:hidden shadow-lg" testId="order-bar-contact" />
      <button
        type="button"
        onClick={onOpen}
        data-testid="order-bar-open"
        className="pointer-events-auto w-full max-w-md h-12 rounded-full bg-action-primary hover:bg-action-primary-hover text-white font-medium text-base shadow-lg focus-ring"
      >
        {t("producer.detail.order_cart.bar", { count, total: shekelsText(totalAgorot) })}
      </button>
    </div>
  );
}

// MEH-4001: the id ProducerSections gives the «מוצרים» section.
const PRODUCTS_SECTION_ID = "section-products";

/**
 * MEH-4001: the business takes orders on the site and has something to order,
 * so the page leads with «להזמנה» and the contact steps into a circle. With no
 * products there is nothing to scroll to, and the page keeps its contact button.
 * MEH-4261: and the order form has a time to offer (siteOrdersOpen); with none,
 * the page keeps its contact button and the header no «הזמנה מראש».
 * @param {any} producer
 */
export function takesSiteOrdersFirst(producer) {
  return siteOrdersOpen(producer) && producer?.products?.length > 0;
}

/** MEH-4001: «להזמנה» scrolls to the products, where «הוספה» starts an order. */
export function scrollToProducts() {
  const el = typeof document !== "undefined" ? document.getElementById(PRODUCTS_SECTION_ID) : null;
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * The business's primary contact as a 48px round icon: the same href, label
 * and tracking as its contact button. In the owner's preview it stays visible
 * and does not act (MEH-2916).
 * @param {{ producer: any, className?: string, testId?: string }} props
 */
export function ContactCircle({ producer, className = "", testId = "contact-circle" }) {
  const t = useTranslations();
  const isPreview = usePreviewMode();
  const method = getPrimaryMethod(producer);
  const raw = getPrimaryContactHref(producer, t("contact_cta.wa_greeting", { name: producer?.name || "" }));
  if (!raw) return null;
  const isWebsite = method === "website";
  const variant = getCtaVariant(method, producer);
  const Icon = variant.Icon;
  return (
    <a
      href={isPreview ? undefined : isWebsite ? withReferralParams(raw) : raw}
      {...(isPreview ? { "aria-disabled": "true", tabIndex: -1 } : {})}
      aria-label={getPrimaryContactLabel(producer, t)}
      {...(!isPreview && isPrimaryExternal(producer)
        ? { target: "_blank", rel: isWebsite ? "noopener" : "noopener noreferrer" }
        : {})}
      onClick={(e) => {
        if (isPreview) {
          e.preventDefault();
          return;
        }
        trackPrimaryCtaClick(producer.id, method);
      }}
      data-testid={testId}
      data-method={method}
      className={`pointer-events-auto shrink-0 w-12 h-12 flex items-center justify-center rounded-full bg-surface-card border border-action-primary text-action-primary focus-ring ${className}`}
    >
      <Icon size={20} aria-hidden="true" />
    </a>
  );
}
