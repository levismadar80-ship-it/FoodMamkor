// @ts-check
/**
 * Module:   update-share
 * Purpose:  The WhatsApp message about an update a business published: its own
 *           words as written, then the link to its page.
 * Touches:  nothing: pure text.
 * Does NOT: send anything (components/dashboard/UpdateShare.jsx opens WhatsApp,
 *           and the owner picks the chat). Carry the photo: a wa.me link takes
 *           text only, so the chat shows the preview of the business page.
 * Related:  lib/discount-share.js (`discountSharePage`, the page and its link).
 * History:  30/12/2026, refs MEH-4467 (creation).
 */

/**
 * @param {{
 *   body: string,
 *   page: { url: string },
 *   takesOrders: boolean,
 *   tOrder: (key: string, values: { url: string }) => string,
 *   tDetails: (key: string, values: { url: string }) => string,
 * }} args  tOrder: dashboard.producer.orders.share.message; tDetails: story.canvas
 */
export function updateText({ body, page, takesOrders, tOrder, tDetails }) {
  const link = takesOrders ? tOrder("order", { url: page.url }) : tDetails("caption_link", { url: page.url });
  return `${body.trim()}\n\n${link}`;
}
