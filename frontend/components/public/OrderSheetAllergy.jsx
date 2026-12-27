// @ts-check
"use client";

/**
 * Module:   OrderSheetAllergy
 * Purpose:  One line in the order sheet for someone with an allergy:
 *           talk to the business before ordering. The words are a link to a
 *           channel that reaches a person, so she need not close the sheet.
 * Does NOT: say what a product contains (ProductSheet does); show for an order
 *           the owner adds (the caller decides); link in the owner's preview.
 * Related:  components/public/OrderSheet.jsx, lib/contact-method.js
 * History:  MEH-4467 (27/12/2026)
 */

import { useTranslations } from "next-intl";

import ExternalLink from "@/components/ui/ExternalLink";
import { contactHref, getResolvedMethod } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { usePreviewMode } from "@/lib/preview-mode";
import { waGreeting } from "@/lib/wa-greeting";

// A website or an order form is not a place to ask, so it is skipped. With a
// site as the main channel the number may be a landline: a call before WhatsApp.
const TALK = ["phone", "whatsapp", "email", "instagram", "facebook"];
// These replace the page, and what she typed in the form would go with it.
const NEW_TAB = new Set(["whatsapp", "instagram", "facebook"]);

/** @param {any} producer @returns {string | undefined} */
function talkMethod(producer) {
  const main = getResolvedMethod(producer);
  return main && TALK.includes(main) ? main : TALK.find((method) => producer && contactHref(method, producer));
}

/** @param {{ producer: any }} props */
export default function OrderSheetAllergy({ producer }) {
  const t = useTranslations();
  const preview = usePreviewMode();
  const method = preview ? undefined : talkMethod(producer);
  const href = method && contactHref(method, producer, waGreeting(t, producer));
  return (
    <p className="mt-4 text-sm text-text" data-testid="order-sheet-allergy">
      {t.rich("producer.detail.order_sheet.allergy", {
        link: (words) => (method && href ? (
          <ExternalLink href={href} newTab={NEW_TAB.has(method)} onClick={() => trackPrimaryCtaClick(producer?.id, method)}
            className="text-primary underline focus-ring" data-testid="order-sheet-allergy-link">
            {words}
          </ExternalLink>
        ) : words),
      })}
    </p>
  );
}
