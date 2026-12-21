// @ts-check
/**
 * Module:   business-chat
 * Purpose:  Open the site chat for ONE business from that business's page
 *           (MEH-3489). The page has no floating chat button (MEH-1168), so a
 *           button inside the page asks the mounted ChatWidget to open,
 *           scoped to this business.
 * Does NOT: render anything or call the API (ChatWidget.jsx does both), or
 *           decide which business the server reads (routers/chat.py:
 *           a name in the question wins, else this page).
 * History:  MEH-3489 (creation); MEH-3505 (the page's suggested questions
 *           travel with the request); MEH-3513 (the page's «ask the business»
 *           link travels with it too)
 */

import { useEffect } from "react";

/**
 * What one chat message may hold, in every chat box (the site chat, the
 * business page's field, the owner's assistant). A tighter cap than the
 * server's ChatMessage.content (2,000) on purpose: a question, not a
 * document. One name so the three boxes cannot drift (MEH-4443).
 */
export const CHAT_INPUT_MAX = 500;

const BUSINESS_CHAT_EVENT = "mehamakor:business-chat";
// The widget is a lazy chunk; a tap before it has mounted would be lost (an
// event has no memory). The last request is kept this long and replayed when
// the widget subscribes.
const REPLAY_MS = 10_000;
/**
 * @typedef {{ id: string, values?: Record<string, string> }} BusinessPrompt
 * @typedef {{ id: string, name: string, prompts: BusinessPrompt[], ask?: string, handoff?: import("@/lib/business-chat-handoff").BusinessHandoff | null }} BusinessChatTarget
 */
/** @type {{ business: BusinessChatTarget, at: number } | null} */
let pending = null;

/** @param {{ id: string, name: string, prompts?: BusinessPrompt[], ask?: string, handoff?: import("@/lib/business-chat-handoff").BusinessHandoff | null }} business */
export function openBusinessChat(business) {
  if (typeof window === "undefined" || !business?.id) return;
  const prompts = Array.isArray(business.prompts) ? business.prompts : [];
  // MEH-3505: a question tapped on the page is sent as the panel opens.
  const ask = typeof business.ask === "string" && business.ask.trim() ? business.ask : undefined;
  const handoff = business.handoff || null; // MEH-3513
  const detail = { id: business.id, name: business.name || "", prompts, ask, handoff };
  pending = { business: detail, at: Date.now() };
  window.dispatchEvent(new CustomEvent(BUSINESS_CHAT_EVENT, { detail }));
}

/**
 * Calls `onOpen({ id, name, prompts })` each time a page asks for the business chat.
 * @param {(business: BusinessChatTarget) => void} onOpen
 */
export function useBusinessChatRequest(onOpen) {
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    /** @param {Event} e */
    const handler = (e) => {
      const detail = /** @type {CustomEvent} */ (e).detail;
      pending = null;
      if (detail?.id) onOpen(detail);
    };
    window.addEventListener(BUSINESS_CHAT_EVENT, handler);
    if (pending && Date.now() - pending.at < REPLAY_MS) {
      const { business } = pending;
      pending = null;
      onOpen(business);
    }
    return () => window.removeEventListener(BUSINESS_CHAT_EVENT, handler);
  }, [onOpen]);
}
