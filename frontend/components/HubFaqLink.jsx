// @ts-check
"use client";
/**
 * Module:   HubFaqLink
 * Purpose:  One short link to a hub's questions (HubFaq): «איך זה עובד?». The questions
 *           sit under the list, and the list has no pages, so with many group
 *           buys or bags nobody scrolls down to them. The link ends the
 *           subtitle above the list (variant "list") and on the offer
 *           page (variant "detail"), where the questions
 *           come up.
 * Does NOT: render the questions (HubFaq does), or move them.
 * Related:  components/HubFaq.jsx · lib/hub-faq-anchor.js (paths and the anchor)
 * History:  MEH-3949 (creation, Sapir 27/11 «שני קישורים», for group buys
 *           and for bags) · 27/12/2026 one label on all four hub tabs.
 *
 * @param {{ hub: "groupBuys" | "rescue" | "events" | "experiences", variant: "list" | "detail", item?: boolean, className?: string }} props
 */
import { useTranslations } from "next-intl";
import Link from "@/components/ui/Link";
import { HUB_FAQ_ANCHOR, HUB_FAQ_PATHS } from "@/lib/hub-faq-anchor";

export default function HubFaqLink({ hub, variant, item = false, className = "" }) {
  const tLink = useTranslations("hub_faq");
  const path = HUB_FAQ_PATHS[hub];
  // One href for both: on the hub page itself Next scrolls to the hash with
  // no fetch, and from an offer page it opens the hub at the questions.
  // MEH-4421: a single-item page has no «מה בסל» to ask about; its line is
  // word for word the group-buy one, so it reads that key (no copied string).
  const detailKey = hub === "rescue" && !item ? "detail_rescue" : "detail_groupBuys";
  // Own key, not diet_pages.faq_heading: that namespace is server-only and
  // never reaches the client (lib/client-messages.js).
  const label = tLink(variant === "list" ? "list_link" : detailKey);
  const list = variant === "list";
  // «list» ends the hub's subtitle, so it is text with an invisible 44px reach
  // (`.tap-area`: only the page title and air around it). «detail» stands alone
  // on its line and carries the tap floor as a real box (MEH-4778).
  const link = (
    <Link href={`${path}#${HUB_FAQ_ANCHOR}`} className={`font-semibold ${list ? "tap-area whitespace-nowrap" : "inline-flex items-center min-h-touch md:min-h-8"}`} data-testid={`hub-faq-link-${variant}`}>
      {label}
    </Link>
  );
  if (list) return link;
  return <p className={`text-base ${className}`}>{link}</p>;
}
