// @ts-check
"use client";

import { useTranslations } from "next-intl";
import {
  getPrimaryContactLabel,
  getPrimaryMethod,
  isExternalMethod,
  messageHref,
  talkMethod,
} from "@/lib/contact-method";
import { withReferralParams } from "@/lib/utils";
import { getCtaVariant } from "@/components/ContactCtaVariants";
import { QUIET_ROW_CTA } from "@/components/quiet-row-button";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-3999
import { waGreeting } from "@/lib/wa-greeting";
import { useHandoverChoice } from "@/components/HandoverChooser";
import ExternalLink from "@/components/ui/ExternalLink";

/**
 * Primary CTA button on ProducerDetail — color + icon + Hebrew label
 * driven by producer.primary_contact_method (MEH-17).
 *
 * Returns null when the required field is missing so the layout
 * gracefully collapses (backend validation should prevent this).
 */

// MEH-2813: colour + icon per method live in ContactCtaVariants.jsx, shared
// with the sticky bar so the two CTAs cannot drift apart again.

// MEH-4147: the WhatsApp prefill, shared with ContactCard's WhatsApp circle;
// it lives in lib/wa-greeting.js since the handover choice reads it too.
export { waGreeting };

/**
 * @param {{
 *   producer: import("@/types/entities").ProducerSummary,
 *   onClick?: (e: import("react").MouseEvent) => void,
 *   askHandover?: boolean,
 *   aboutOrder?: { message: string, label: string },
 * }} props
 * `askHandover`: the business page's own button (ContactCard) names the pickup
 * point or zone, or asks which one first. Off everywhere else (the order page,
 * a recipe), where a buyer is not starting an order (MEH-4157).
 * `aboutOrder`: the buyer already ordered, and writes about that
 * (components/OrderProblemHelp.jsx, MEH-4118). Her message instead of the
 * referral greeting, on a channel that reaches a person (never a website or an
 * order form), with the caller's words on a white button, since those pages
 * have a main button of their own (MEH-4467). Not counted as a contact lead.
 */
export default function PrimaryContactButton({ producer, onClick, askHandover = false, aboutOrder = undefined }) {
  const t = useTranslations();
  // MEH-3999: in the owner's preview the button is a look, not a link (the
  // MEH-2916 ruling for the circles): no href, no click counted.
  const isPreview = usePreviewMode();
  const method = aboutOrder ? talkMethod(producer) : getPrimaryMethod(producer);
  // Delivery days and pickup points: with no message of its own, a WhatsApp
  // button names the business's only pickup point / zone, or asks which one
  // first when there are two or more (components/HandoverChooser.jsx).
  const handover = useHandoverChoice(producer, askHandover && !aboutOrder);
  // MEH-2753: label + WhatsApp prefill come from messages (contact_cta.*).
  const rawHref = aboutOrder ? method && messageHref(method, producer, aboutOrder.message) : handover.href;
  if (!method || !rawHref) return null;

  // MEH-1525: a business-website CTA carries referral UTM and drops
  // `noreferrer` (keeps `noopener`) so the owner's analytics attributes the
  // click to mehamakor. Website method only — social / external_order links
  // and their `rel` are untouched.
  const isWebsite = method === "website";
  const href = isWebsite ? withReferralParams(rawHref) : rawHref;

  const variant = getCtaVariant(method, producer);
  const Icon = variant.Icon;
  const label = aboutOrder ? aboutOrder.label : getPrimaryContactLabel(producer, t);
  const external = isExternalMethod(method);

  return (
    <>
    <ExternalLink
      href={isPreview ? undefined : href}
      {...(isPreview ? { role: "link", "aria-disabled": /** @type {const} */ ("true"), tabIndex: -1 } : {})}
      // MEH-2999: the button records its own click, every channel, so no
      // mount site can forget it again (the recipe page recorded nothing,
      // and a non-WhatsApp primary never unlocked the review form).
      onClick={(e) => {
        if (isPreview) {
          e.preventDefault(); // MEH-3999
          return;
        }
        if (!aboutOrder) trackPrimaryCtaClick(producer?.id, method);
        onClick?.(e);
        if (!aboutOrder && handover.needsChoice) {
          e.preventDefault();
          handover.open();
        }
      }}
      {...(external && !isPreview
        ? { target: "_blank", rel: isWebsite ? "noopener" : "noopener noreferrer" }
        : {})}
      data-testid="primary-contact-button"
      data-inline-cta=""
      data-method={method}
      className={aboutOrder ? QUIET_ROW_CTA : `${variant.className} w-full text-center mb-2.5`}
    >
      {aboutOrder ? (
        <span className={`shrink-0 ${method === "whatsapp" ? "text-whatsapp" : "text-primary"}`}>
          <Icon size={20} />
        </span>
      ) : (
        <Icon size={20} />
      )}
      {label}
    </ExternalLink>
    {handover.dialog}
    </>
  );
}
