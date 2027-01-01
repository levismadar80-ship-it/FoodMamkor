// @ts-check
/**
 * Module:   support-chat
 * Purpose:  The WhatsApp chat with the site's support number, or null when the
 *           number is not configured: the caller then draws no link. It used to
 *           fall back to a made-up number, so a visitor would write to a stranger.
 * Related:  lib/utils.js (getWhatsAppChatHref), lib/env.client.js.
 * History:  MEH-4467 (creation).
 */
import { env } from "@/lib/env";
import { getWhatsAppChatHref } from "@/lib/utils";

/** @returns {string | null} */
export function supportChatHref() {
  const phone = env.NEXT_PUBLIC_SUPPORT_PHONE;
  return phone ? getWhatsAppChatHref(phone) : null;
}
