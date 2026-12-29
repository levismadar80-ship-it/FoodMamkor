// @ts-check
"use client";

import { buttonLook } from "@/components/ui/button-look";
import { orderFormOnWebsite } from "@/lib/contact-method"; // MEH-4147
import {
  WhatsappLogo,
  Phone,
  Globe,
  EnvelopeSimple,
  FacebookLogo,
  InstagramLogo,
  Receipt,
  CalendarCheck,
} from "@phosphor-icons/react";

/**
 * MEH-2813: ONE look + icon map for the primary contact CTA, read by every
 * surface that renders it: the button in the contact card (PrimaryContactButton),
 * the sticky bar and the product sheet.
 *
 * Sapir's pick, 28/12/2026 (MEH-4467), instead of 7/11's look per channel: every
 * way to contact a business is the same calm light green, with the icon in the
 * colour of the words. The full green is kept for «להזמנה», an order on the site.
 */

// Module scope only: each call makes a new component type, so never call it in render.
function phosphor(Icon) {
  return function PhosphorGlyph({ size = 20 }) {
    return <Icon size={size} weight="fill" aria-hidden="true" />;
  };
}

const ICONS = {
  whatsapp: phosphor(WhatsappLogo),
  phone: phosphor(Phone),
  website: phosphor(Globe),
  email: phosphor(EnvelopeSimple),
  instagram: phosphor(InstagramLogo),
  facebook: phosphor(FacebookLogo),
  external_order: phosphor(Receipt),
  // MEH-4564: the booking link (Ontopo, Tabit…).
  reservation: phosphor(CalendarCheck),
};
const LOOK = buttonLook("contact", "lg");

/**
 * @param {string} method the primary method (getPrimaryMethod)
 * @param {any} [producer] MEH-4147: with it, an order form on the business's
 *   own website wears the globe (its label says «באתר של העסק»).
 */
export function getCtaVariant(method, producer) {
  const onWebsite = method === "external_order" && producer && orderFormOnWebsite(producer);
  return { Icon: ICONS[onWebsite ? "website" : method] || ICONS.whatsapp, className: LOOK };
}
