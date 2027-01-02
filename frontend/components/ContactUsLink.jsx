// @ts-check
/**
 * Module:   ContactUsLink
 * Purpose:  «כתבו לנו» on a public page: the one link, the one text and the one
 *           place it leads to, /contact. `useContactUs` is the same pair for a
 *           part that takes { href, label } (StatusPage, EmptyState).
 * Does NOT: serve the owner dashboard, where «כתבו לנו» opens a window
 *           (components/dashboard/ContactUsButton.jsx), or reach a business.
 * Related:  lib/contact-topics.js (the address and its topics),
 *           __tests__/ContactUsWording.test.js (fails on another wording, or
 *           on a page that writes the address itself).
 * History:  MEH-4821 (creation; the site asked in six wordings, Sapir 01/01/2027)
 */
import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";
import { contactPageHref } from "@/lib/contact-topics";

/** @param {string} [topic] the form opens on it */
export function useContactUs(topic) {
  const t = useTranslations("nav.footer");
  return { href: contactPageHref(topic), label: t("contact") };
}

// Apart from the link, so a sentence that brings its own words reads no messages.
const Words = () => useContactUs().label;

/**
 * Inside a sentence pass the sentence's own words as children. `variant` as in
 * ui/Link: «inherit» on a dark band or in a red message.
 * `businessId`: the business a problem with an order is about.
 * @param {{ topic?: string, businessId?: string | null, children?: import("react").ReactNode, variant?: string, className?: string, target?: string, onClick?: () => void, "data-testid"?: string }} props
 */
export default function ContactUsLink({ topic, businessId, children, ...rest }) {
  return <Link href={contactPageHref(topic, businessId)} {...rest}>{children ?? <Words />}</Link>;
}
