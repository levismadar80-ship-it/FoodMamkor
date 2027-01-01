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
 *           link travels with it too); MEH-4821 (openSiteChat: the same
 *           channel opens the chat about the whole site)
 */

import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";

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
/** What a chat is about: a business has no `kind` (MEH-3489); anything else a
 * page declared does (MEH-4821, lib/assistant-subject.js).
 * @typedef {{ kind?: string, id: string, name: string, prompts?: BusinessPrompt[], ask?: string, contact?: Record<string, any>, handoff?: import("@/lib/business-chat-handoff").BusinessHandoff | null }} ChatTarget */
/** One key per subject; null is the whole site. @param {ChatTarget | null} target */
export const chatTargetKey = (target) => (target ? `${target.kind || "business"}:${target.id}` : "site");

/** business: null = the chat about the whole site.
 * @type {{ business: ChatTarget | null, ask?: string, at: number } | null} */
let pending = null;

/** @param {{ id: string, name: string, prompts?: BusinessPrompt[], ask?: string, handoff?: import("@/lib/business-chat-handoff").BusinessHandoff | null }} business
 * @param {"page" | "header" | "search" | "chat"} [from] where it was opened, for the count (never which business) */
export function openBusinessChat(business, from = "page") {
  if (typeof window === "undefined" || !business?.id) return;
  trackEvent("assistant_opened", { from, about: "business" });
  const prompts = Array.isArray(business.prompts) ? business.prompts : [];
  // MEH-3505: a question tapped on the page is sent as the panel opens.
  const ask = typeof business.ask === "string" && business.ask.trim() ? business.ask : undefined;
  const handoff = business.handoff || null; // MEH-3513
  const detail = { id: business.id, name: business.name || "", prompts, ask, handoff };
  pending = { business: detail, at: Date.now() };
  window.dispatchEvent(new CustomEvent(BUSINESS_CHAT_EVENT, { detail }));
}

/**
 * Opens the assistant about what the page declared (MEH-4821).
 * @param {import("@/lib/assistant-subject").AssistantSubject} subject
 * @param {"header" | "chat"} from chat = the button inside an open chat about something else
 */
export function openSubjectChat(subject, from) {
  if (subject.kind === "business") {
    openBusinessChat(subject, /** @type {any} */ (from));
    return;
  }
  trackEvent("assistant_opened", { from, about: subject.kind });
  pending = { business: subject, at: Date.now() };
  window.dispatchEvent(new CustomEvent(BUSINESS_CHAT_EVENT, { detail: subject }));
}

/**
 * Opens the assistant about the whole site (MEH-4821), and counts where it was
 * opened from.
 * @param {"header" | "search" | "no_results" | "account_menu"} from
 * @param {string} [ask] what the visitor already typed in the search; sent as
 *   the panel opens, and never counted (MEH-4467)
 */
export function openSiteChat(from, ask) {
  if (typeof window === "undefined") return;
  trackEvent("assistant_opened", { from, about: "site" });
  const words = typeof ask === "string" ? ask.trim().slice(0, CHAT_INPUT_MAX) : "";
  pending = { business: null, ask: words, at: Date.now() };
  window.dispatchEvent(new CustomEvent(BUSINESS_CHAT_EVENT, { detail: { ask: words } }));
}

/**
 * Calls `onOpen({ id, name, prompts })` each time a page asks for the business
 * chat, and `onOpenSite(ask)` each time something asks for the site chat.
 * @param {(target: ChatTarget) => void} onOpen
 * @param {(ask?: string) => void} onOpenSite
 */
export function useBusinessChatRequest(onOpen, onOpenSite) {
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    /** @param {Event} e */
    const handler = (e) => {
      const detail = /** @type {CustomEvent} */ (e).detail;
      pending = null;
      if (detail?.id) onOpen(detail);
      else onOpenSite(detail?.ask);
    };
    window.addEventListener(BUSINESS_CHAT_EVENT, handler);
    if (pending && Date.now() - pending.at < REPLAY_MS) {
      const { business, ask } = pending;
      pending = null;
      if (business) onOpen(business);
      else onOpenSite(ask);
    }
    return () => window.removeEventListener(BUSINESS_CHAT_EVENT, handler);
  }, [onOpen, onOpenSite]);
}

/**
 * Whether anything on this visit has asked for the chat yet. No page has a
 * floating button, so ChatWidgetLazy.jsx downloads the chat only from then on;
 * the widget itself replays the request once it has arrived.
 * @returns {boolean}
 */
export function useChatRequested() {
  const [requested, setRequested] = useState(false);
  useEffect(() => {
    if (requested) return undefined;
    const onRequest = () => setRequested(true);
    window.addEventListener(BUSINESS_CHAT_EVENT, onRequest);
    // Asked before this effect ran: same memory the widget replays from.
    if (pending && Date.now() - pending.at < REPLAY_MS) onRequest();
    return () => window.removeEventListener(BUSINESS_CHAT_EVENT, onRequest);
  }, [requested]);
  return requested;
}
