// @ts-check
/**
 * Module:   create-once
 * Purpose:  Posts a new row (a bag reservation, a product, an event) so that
 *           the server recognises it when the same form is sent again after its
 *           answer got lost, and answers with the row it already saved.
 * Does NOT: keep the keys itself (lib/send-once.js does, by content, until the
 *           server settles the matter), or decide what the screen says.
 * Related:  backend/app/services/create_once.py (reads the header)
 * History:  2026-12-27 (creation)
 */
import api from "@/lib/api";
import { sendOnce } from "@/lib/send-once";

/** An event or workshop text goes through the AI check before the answer: 20 s, twice (ai_client.py). */
export const AI_CHECKED_TIMEOUT_MS = 60_000;

/**
 * @param {"bag" | "event" | "experience" | "faq" | "group_buy" | "product" | "recipe" | "rescue_offer"} kind
 * @param {string} url
 * @param {object} body
 * @param {{ timeout?: number }} [config]
 */
export function createOnce(kind, url, body, config) {
  // The address is part of what is sent: an admin adds rows to more than one business.
  return sendOnce({ kind, body: { ...body, producer_id: url } }, ({ idempotency_key }) =>
    api.post(url, body, { ...config, headers: { "Idempotency-Key": idempotency_key } }),
  );
}
