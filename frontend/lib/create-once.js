// @ts-check
/**
 * Module:   create-once
 * Purpose:  Posts a new row (a bag reservation, a product, an event) so that
 *           the server recognises it when the same form is sent again after its
 *           answer got lost, and answers with the row it already saved.
 *           A failure that says nothing about the save is handed on with the
 *           `create_unclear` code, so every form prints error.mapper.create_unclear.
 * Does NOT: keep the keys itself (lib/send-once.js does, by content, until the
 *           server settles the matter), or decide what the screen says.
 * Related:  backend/app/services/create_once.py (reads the header)
 * History:  2026-12-27 (creation)
 */
import { answerLost, sendOnce } from "@/lib/send-once";

/** A workshop or a recipe waits for the AI check before the answer: 20 s, twice (ai_client.py). */
export const AI_CHECKED_TIMEOUT_MS = 60_000;

/** No clear answer: the row may be there, and sending again adds no copy. */
export const CREATE_UNCLEAR = "create_unclear";
const NO_ANSWER = 503;

/** @param {any} error a coded 5xx is a refusal the server wrote on purpose: it stays */
function sayUnclear(error) {
  const { response } = error;
  if (answerLost(response) && typeof response?.data?.detail?.code !== "string") {
    error.response = { ...response, status: NO_ANSWER, data: { detail: { code: CREATE_UNCLEAR } } };
  }
  throw error;
}

/**
 * Runs the form's own `api.post`, handing it the request options that carry the
 * key. The call stays written in the form, where the guards that match routes
 * to screens read it.
 * @template Result
 * @param {"bag" | "event" | "experience" | "faq" | "group_buy" | "product" | "recipe" | "rescue_offer"} kind
 * @param {Record<string, any>} sent what makes two sends the same one; with
 *   `producer_id` where an admin adds rows to more than one business
 * @param {(once: { headers: Record<string, string> }) => Promise<Result>} post
 * @returns {Promise<Result>}
 */
export function createOnce(kind, sent, post) {
  return sendOnce({ kind, body: { producer_id: "mine", ...sent } }, ({ idempotency_key }) =>
    post({ headers: { "Idempotency-Key": idempotency_key } }),
  ).catch(sayUnclear);
}
