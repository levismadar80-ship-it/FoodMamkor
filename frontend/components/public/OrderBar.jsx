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
 *           before any product is picked)
 */

import { FLOATING_PANEL, FLOATS } from "@/components/ui/floating-panel";
import { surfaceLook } from "@/components/ui/surface-look";
import { useTranslations } from "next-intl";

import { getCtaVariant } from "@/components/ContactCtaVariants";
import { getPrimaryContactHref, getPrimaryContactLabel, getPrimaryMethod, isPrimaryExternal } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { useManualOrder, usePreviewMode } from "@/lib/preview-mode";
import { scrollBehavior } from "@/lib/reduced-motion";
import { shekelsText } from "@/lib/product-orders";
import { withReferralParams } from "@/lib/utils";
import ExternalLink from "@/components/ui/ExternalLink";
import { sideColumnBar } from "@/components/ui/side-card";
import Button from "@/components/ui/Button";
import RollingAmount from "@/components/ui/RollingAmount";
import MinOrderProgress from "@/components/public/MinOrderProgress";
import { formatAgorot } from "@/lib/money";

/**
 * @param {{
 *   producer: any,
 *   count: number,
 *   totalAgorot: number,
 *   minimumAgorot?: number | null,
 *   onOpen: () => void,
 *   sideColumn?: boolean,
 * }} props
 */
export default function OrderBar({ producer, count, totalAgorot, minimumAgorot = null, onOpen, sideColumn = false }) {
  const t = useTranslations();
  // MEH-3816: on «הוספת הזמנה» the owner orders for her customer; her own
  // contact button beside the bar is no use there.
  const manual = useManualOrder();
  if (count < 1) return null;
  return (
    <div
      // From md the cookie banner sits on the same edge, so the bar stands on it.
      className={`vv-pin fixed bottom-0 md:bottom-[var(--cookie-banner-h,0px)] inset-x-0 z-sticky-bar flex justify-center gap-3 px-[14px] pointer-events-none ${sideColumnBar(sideColumn)}`}
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}
      data-testid="order-bar"
      data-chat-hide=""
    >
      {!manual && <ContactCircle producer={producer} className={`lg:hidden ${FLOATS}`} testId="order-bar-contact" />}
      <div className="relative w-full max-w-md">
        {/* Over the button, not above it in the flow: it comes and goes, and
            the button must stay where the finger is. */}
        <MinOrderProgress
          leaves
          total={totalAgorot}
          minimum={manual ? null : minimumAgorot}
          shortText={t("producer.detail.order_cart.min_short", { sum: formatAgorot((minimumAgorot ?? 0) - totalAgorot) })}
          className={`pointer-events-auto absolute inset-x-0 bottom-full mb-2 ${FLOATING_PANEL} px-4 py-2.5`}
        />
        <OpenOrderButton
          count={count}
          totalAgorot={totalAgorot}
          onOpen={onOpen}
          testId="order-bar-open"
          className={`pointer-events-auto w-full ${FLOATS}`}
        />
      </div>
    </div>
  );
}

/**
 * «להזמנה · N פריטים» and the total: opens the order sheet. In the bar above, and in
 * the product sheet, which covers the bar (MEH-4821).
 * @param {{ count: number, totalAgorot: number, onOpen: () => void, testId: string, variant?: string, className?: string }} props
 */
export function OpenOrderButton({ count, totalAgorot, onOpen, testId, variant = "primary", className = "" }) {
  const t = useTranslations();
  const total = shekelsText(totalAgorot);
  return (
    <Button variant={variant} size="lg" onClick={onOpen} data-testid={testId} className={className}>
      {/* Into the pill's side padding: on a 320px phone the sum fell to a row of its own. */}
      <span className="-mx-3">
        <RollingAmount text={t("producer.detail.order_cart.bar", { count, total })} amount={total} />
      </span>
    </Button>
  );
}

// MEH-4001: the id ProducerSections gives the «מוצרים» section.
const PRODUCTS_SECTION_ID = "section-products";

/**
 * MEH-4001: the business takes orders on the site and has something to order,
 * so the page leads with «להזמנה» and the contact steps into a circle. With no
 * products there is nothing to scroll to, and the page keeps its contact button.
 * @param {any} producer
 */
export function takesSiteOrdersFirst(producer) {
  return Boolean(producer?.takes_site_orders && producer?.products?.length > 0);
}

/** MEH-4001: «להזמנה» scrolls to the products, where «הוספה» starts an order. */
export function scrollToProducts() {
  const el = typeof document !== "undefined" ? document.getElementById(PRODUCTS_SECTION_ID) : null;
  if (!el) return;
  el.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  // MEH-4467: the keyboard goes where the eye does.
  el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/**
 * The business's primary contact as a 48px round icon: the same href, label
 * and tracking as its contact button. In the owner's preview it stays visible
 * and does not act (MEH-2916). `contact` = the link the caller already worked
 * out (the product sheet's, whose WhatsApp message names the product).
 * @param {{ producer: any, className?: string, testId?: string, contact?: { method: string, href: string, label: string, external: boolean } }} props
 */
export function ContactCircle({ producer, className = "", testId = "contact-circle", contact }) {
  const t = useTranslations();
  const isPreview = usePreviewMode();
  const method = contact?.method ?? getPrimaryMethod(producer);
  const raw = contact?.href ?? getPrimaryContactHref(producer, t("contact_cta.wa_greeting", { name: producer?.name || "" }));
  if (!raw) return null;
  const isWebsite = method === "website";
  const variant = getCtaVariant(method, producer);
  const Icon = variant.Icon;
  return (
    <ExternalLink
      href={isPreview ? undefined : isWebsite ? withReferralParams(raw) : raw}
      {...(isPreview ? { role: "link", "aria-disabled": "true", tabIndex: -1 } : {})}
      aria-label={contact?.label ?? getPrimaryContactLabel(producer, t)}
      {...(!isPreview && (contact?.external ?? isPrimaryExternal(producer))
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
      className={`pointer-events-auto grid h-12 w-12 shrink-0 place-items-center text-action-primary focus-ring ${surfaceLook("white", "round", "strong")} ${className}`}
    >
      <Icon size={20} aria-hidden="true" />
    </ExternalLink>
  );
}
