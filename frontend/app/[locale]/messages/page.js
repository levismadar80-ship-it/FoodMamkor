// @ts-check
/**
 * Module:   messages (redirect stub)
 * Purpose:  The page only explained that the site has no inbox; the shopper
 *           FAQ on /about answers the same question («איך מהמקור עובדת?», open
 *           on arrival). The route stays so old links land there, not on a 404.
 * Does NOT: render anything.
 * History:  MEH-1323 (the page); 23/12/2026 (redirect, Sapir's decision card).
 */
import { redirect } from "@/i18n/navigation";
import { SHOPPER_FAQ } from "@/lib/shopper-faq";
import { HUB_FAQ_ANCHOR } from "@/lib/hub-faq-anchor";

export default async function MessagesRedirect({ params }) {
  const { locale } = await params;
  redirect({ href: `${SHOPPER_FAQ.path}#${HUB_FAQ_ANCHOR}`, locale });
}
