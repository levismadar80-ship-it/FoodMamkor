// @ts-check
/**
 * Module:   messages (redirect stub)
 * Purpose:  The page only explained that the site has no inbox; the shopper
 *           FAQ on /about answers the same question («איך מהמקור עובד?», open
 *           on arrival). The route stays so old links land there, not on a 404.
 * Does NOT: render anything.
 * History:  MEH-1323 (the page); 23/12/2026 (redirect, Sapir's decision card).
 */
import { redirect } from "@/i18n/navigation";
import { SHOPPER_FAQ } from "@/lib/shopper-faq";
import { HUB_FAQ_ANCHOR } from "@/lib/hub-faq-anchor";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export default async function MessagesRedirect({ params }) {
  const { locale } = await params;
  redirect({ href: `${SHOPPER_FAQ.path}#${HUB_FAQ_ANCHOR}`, locale });
}
