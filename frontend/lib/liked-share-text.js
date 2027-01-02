// @ts-check
/**
 * Module:   liked-share-text
 * Purpose:  The WhatsApp message with what someone kept on «הפתיעו אותי», so
 *           two people can choose together: each card with its link, and the
 *           page itself for whoever wants to swipe too.
 * Does NOT: open WhatsApp (LikedCards.jsx does), or say a price: it changes,
 *           and the page the link opens says it.
 * History:  02/01/2027 (Sapir: «להוסיף»).
 */

/** More would be a wall of text in a chat; the message says how many are left. */
export const SHARED_CARDS_MAX = 8;

/**
 * @param {import("@/lib/liked-cards").LikedCard[]} cards newest first
 * @param {string} base the site's address with the language, no slash at its end
 * @param {(key: string, values?: Record<string, number>) => string} t the `surprise.share` messages
 */
export function likedShareText(cards, base, t) {
  const left = cards.length - SHARED_CARDS_MAX;
  return [
    t("intro"),
    ...cards.slice(0, SHARED_CARDS_MAX).map(({ title, who, href }) => `${[title, who].filter(Boolean).join(", ")}\n${base}${href}`),
    left > 0 && t("more", { count: left }),
    `${t("try")}\n${base}/surprise`,
  ].filter(Boolean).join("\n\n");
}
