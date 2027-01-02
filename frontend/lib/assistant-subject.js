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
import { eventWhen } from "@/lib/event-when";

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
const declare = (/** @type {AssistantSubject | null} */ next) => {
  current = next;
  listeners.forEach((listener) => listener());
};
const onSubjectChange = (/** @type {() => void} */ listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** What the page now shown is about; null on any other page. */
export const usePageSubject = () => useSyncExternalStore(onSubjectChange, () => current, () => null);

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
    declare(mine);
    return () => {
      // The next page may have registered already.
      if (current === mine) declare(null);
    };
  }, [key]);
}

/** The questions whose condition holds, the first three. @param {[string, any][]} rows */
const prompts = (rows) =>
  rows.filter(([, holds]) => Boolean(holds)).slice(0, MAX_BUSINESS_PROMPTS).map(([id]) => ({ id }));

/**
 * «Ask directly» stands only where the page itself writes to or calls this
 * number (RegistrationCta.jsx resolveAction): not on one that is over, closed
 * or full, needs no sign-up, or signs up on another site. A page that only
 * calls gets a call here too.
 * @param {any} item @param {boolean} over @param {any} owner whoever runs it: producer_id, producer_name, producer_phone
 */
const askDirectly = (item, over, owner) => {
  const { registration_method: method } = item;
  const byPhone = method === "whatsapp" || method === "phone";
  const full = item.max_participants != null && item.spots_left === 0;
  const closed = over || item.signup_closed || method === "none" || method === "external_url" || (byPhone && full);
  if (closed || !owner?.producer_phone || !owner.producer_id) return {};
  return {
    contact: {
      id: String(owner.producer_id),
      name: owner.producer_name || "",
      phone: owner.producer_phone,
      ...(method === "phone" ? { primary_contact_method: "phone" } : {}),
    },
  };
};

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
    ...askDirectly(event, over, event),
  };
}

/**
 * The event page's call: nothing in the owner's preview.
 * @param {any} event @param {{ preview: boolean, today: string, more: any[] }} page more: the owner's other events, this one may be among them
 */
export function useEventSubject(event, { preview, today, more }) {
  const over = event?.is_active === false || eventWhen(event?.event_date, today) === "past";
  const next = more.some((e) => String(e.id) !== String(event?.id));
  useAssistantSubject(preview ? null : eventSubject(event, { over, next }));
}

/**
 * @param {any} workshop GET /experiences/{id}
 * @param {{ over: boolean }} state over: its page takes no sign-up any more (a course that began included)
 * @returns {AssistantSubject | null}
 */
export function workshopSubject(workshop, { over }) {
  // Before the approval the server has no public facts about it.
  if (workshop?.status !== "approved") return null;
  return {
    kind: "experience",
    id: String(workshop.id),
    name: workshop.title,
    prompts: prompts([
      ["places", !over && workshop.max_participants != null],
      ["included", workshop.included],
      ["bring", workshop.requirements],
      ["allergens", workshop.allergens?.length], // guard-ok: whether to offer the question, no list is shown
      ["sign_up", !over],
    ]),
    ...askDirectly(workshop, over, workshop.host),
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
      ["allergens", groupBuy.allergens?.length], // guard-ok: whether to offer the question, no list is shown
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
      ["allergens", offer.allergens?.length], // guard-ok: whether to offer the question, no list is shown
    ]),
  };
}
