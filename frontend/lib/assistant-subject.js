// @ts-check
"use client";
/**
 * Module:   assistant-subject
 * Purpose:  How a page tells the site assistant what it is about (MEH-4821):
 *           an event, a workshop, a group buy, a surprise bag, an organizer, a
 *           guide, or the business picked on the map. The header's button then
 *           opens the assistant about it (components/AssistantButton.jsx).
 * Rule:     a question is offered only when the page holds its answer, as in
 *           lib/business-chat-prompts.js.
 * Does NOT: send facts to the server. Only kind and id travel; the server
 *           reads the rest (backend/app/services/chat_page_subject.py). A
 *           business's own page has its own way in (ProducerSections).
 * Related:  components/AssistantSubject.jsx (the same, from a server page).
 */
import { useEffect, useSyncExternalStore } from "react";
import { MAX_BUSINESS_PROMPTS } from "@/lib/business-chat-prompts";

/**
 * `contact`: whom «ask directly» reaches: the owner's public contact fields,
 * and the id its tap is counted for.
 * @typedef {{
 *   kind: "event" | "experience" | "group_buy" | "rescue_bag" | "organizer" | "guide" | "business",
 *   id: string,
 *   name: string,
 *   prompts?: { id: string }[],
 *   contact?: Record<string, any> & { id: string, name: string },
 * }} AssistantSubject
 */

/** @type {AssistantSubject | null} */
let current = null;
/** @type {Set<() => void>} */
const listeners = new Set();
const set = (/** @type {AssistantSubject | null} */ next) => {
  current = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (/** @type {() => void} */ listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What the page now shown is about; null on any other page. */
export const usePageSubject = () => useSyncExternalStore(subscribe, () => current, () => null);

/**
 * Called by a page, above its early returns; null while it has nothing to say
 * (still loading, or the owner's preview).
 * @param {AssistantSubject | null} subject plain data: it is compared by value
 */
export function useAssistantSubject(subject) {
  const key = subject ? JSON.stringify(subject) : "";
  useEffect(() => {
    if (!key) return undefined;
    const mine = JSON.parse(key);
    set(mine);
    return () => {
      // The next page may have registered already.
      if (current === mine) set(null);
    };
  }, [key]);
}

/** The questions whose condition holds, the first three. @param {[string, any][]} rows */
const prompts = (rows) =>
  rows.filter(([, holds]) => Boolean(holds)).slice(0, MAX_BUSINESS_PROMPTS).map(([id]) => ({ id }));

/** @param {any} phone @param {any} id @param {any} name */
const phoneContact = (phone, id, name) =>
  phone && id ? { contact: { id: String(id), name: name || "", phone } } : {};

/**
 * @param {any} event GET /events/{id}
 * @param {{ over: boolean, next: boolean }} state next: the page shows a later event of the same owner
 * @returns {AssistantSubject | null}
 */
export function eventSubject(event, { over, next }) {
  if (!event) return null;
  return {
    kind: "event",
    id: String(event.id),
    name: event.title,
    prompts: prompts([
      ["next_date", over && next],
      ["places", !over && event.max_participants != null],
      ["sign_up", !over],
      ["what_happens", event.description],
    ]),
    ...phoneContact(event.producer_phone, event.producer_id, event.producer_name),
  };
}

/**
 * @param {any} workshop GET /experiences/{id}
 * @param {{ over: boolean }} state
 * @returns {AssistantSubject | null}
 */
export function workshopSubject(workshop, { over }) {
  // Before the approval the server has no public facts about it.
  if (workshop?.status !== "approved") return null;
  const host = workshop.host;
  return {
    kind: "experience",
    id: String(workshop.id),
    name: workshop.title,
    prompts: prompts([
      ["places", !over && workshop.max_participants != null],
      ["included", workshop.included],
      ["bring", workshop.requirements],
      ["allergens", workshop.allergens?.length],
      ["sign_up", !over],
    ]),
    ...phoneContact(host?.producer_phone, host?.producer_id, host?.producer_name),
  };
}

/**
 * @param {any} groupBuy GET /group-buys/{id}
 * @param {{ joinable: boolean }} state
 * @returns {AssistantSubject | null}
 */
export function groupBuySubject(groupBuy, { joinable }) {
  if (!groupBuy) return null;
  return {
    kind: "group_buy",
    id: String(groupBuy.id),
    name: groupBuy.title,
    prompts: prompts([
      ["join_until", joinable],
      ["receive", groupBuy.pickup_note || groupBuy.delivery_note || groupBuy.fulfillment_note],
      ["allergens", groupBuy.allergens?.length],
    ]),
  };
}

/**
 * @param {any} offer GET /rescue/offers/{id}
 * @param {string} name
 * @returns {AssistantSubject | null}
 */
export function bagSubject(offer, name) {
  if (!offer) return null;
  const open = offer.state === "available";
  return {
    kind: "rescue_bag",
    id: String(offer.id),
    name,
    prompts: prompts([
      ["pickup", open],
      ["cancel_until", open && offer.cancel_until],
      ["allergens", offer.allergens?.length],
    ]),
  };
}
