// @ts-check
"use client";

/**
 * Module:   OwnerAssistant
 * Purpose:  The dashboard assistant's entry: one «עוזרת» button, in the
 *           dashboard's tab row from sm, and in the site header on a phone
 *           (seven names did not fit the row at 390) and from xl (one bar), and the panel it opens. Keeps the conversation while the owner moves
 *           between screens and for a week in this browser, tells the server
 *           which screen she is on, and opens on a question when a screen
 *           asks it to (openOwnerAssistant).
 * Touches:  localStorage through lib/owner-assistant-store.js (the API calls
 *           are OwnerAssistantPanel's).
 * Does NOT: render the site chat (components/ChatWidget.jsx, kept off the
 *           dashboard by ChatWidgetLazy so there is one assistant per screen).
 * Placement: in the sticky chrome, not a floating button. MEH-2602 took the
 *           floating chat off dashboard phones because it covered chips and
 *           fields; a button in the row covers nothing and stays reachable on
 *           every screen (Shopify Sidekick sits in the admin's top bar).
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (mount) ·
 *           lib/owner-pages.js (which screen a URL is)
 * History:  owner assistant (26/11); kept across reloads, opened from the
 *           dashboard home (26/11, MEH-3902).
 */

import { wideFrom } from "@/lib/screen-widths";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Sparkle } from "@phosphor-icons/react";
import { usePathname } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import Pressable from "@/components/ui/Pressable";
import OwnerAssistantPanel from "@/components/owner-assistant/OwnerAssistantPanel";
import { ownerSectionFor } from "@/lib/owner-pages";
import { useAuth } from "@/lib/auth-context";
import { ONE_BAR } from "@/lib/owner-bar";
import { trackEvent } from "@/lib/analytics";
import { useMediaQuery } from "@/lib/use-client-store";
import { useOpenOwnerAssistant } from "@/lib/owner-page-updated";
import { clearOwnerChat, loadOwnerChat, saveOwnerChat } from "@/lib/owner-assistant-store";

const OPEN_ID = "owner-assistant-open";
// The empty place Header.jsx keeps beside the account.
const HEADER_SLOT = "header-owner-tools";
/** @typedef {import("./OwnerAssistantPanel").OwnerMessage} Msg */
const EMPTY = /** @type {Msg[]} */ ([]);

/** @param {{ className?: string }} props */
export default function OwnerAssistant({ className = "" }) {
  const word = useTranslations("chat")("launcher_word"); // the same word as in the shop pages
  const pathname = usePathname();
  const { user } = useAuth();
  const userId = user?.id;
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(/** @type {string | null} */ (null));
  const [draft, setDraft] = useState({ words: "" });
  // The conversation carries the user it belongs to: a different user (or
  // none) sees an empty chat at once, and nothing of one person's is ever
  // saved under another's key.
  const [chat, setChat] = useState(/** @type {{ owner: unknown, messages: Msg[] }} */ ({ owner: undefined, messages: [] }));
  const messages = chat.owner === userId ? chat.messages : EMPTY;
  const setMessages = useCallback((/** @type {(m: Msg[]) => Msg[]} */ update) => {
    setChat((c) => ({ owner: userId, messages: update(c.owner === userId ? c.messages : EMPTY) }));
  }, [userId]);
  const [mounted, setMounted] = useState(false);
  const oneBar = useMediaQuery(ONE_BAR);
  const wide = useMediaQuery(wideFrom("sm"));
  // Asked as Tailwind asks `sm:`, so a width of 639.5 has a button too.
  // In the header on a phone, and from xl, where the dashboard has one bar.
  const inRow = wide !== false && oneBar !== true;
  const slot = mounted && !inRow ? document.getElementById(HEADER_SLOT) : null;
  const loadedFor = useRef(/** @type {unknown} */ (undefined));

  // eslint-disable-next-line react-hooks/set-state-in-effect -- portal target and browser storage exist only after mount (hydration)
  useEffect(() => setMounted(true), []);
  // Read the stored conversation once per signed-in user, then keep it saved.
  useEffect(() => {
    if (!userId || loadedFor.current === userId) return;
    loadedFor.current = userId;
    setChat({ owner: userId, messages: loadOwnerChat(userId) });
  }, [userId]);
  useEffect(() => {
    if (userId && chat.owner === userId && chat.messages.length) saveOwnerChat(userId, chat.messages);
  }, [chat, userId]);

  const openPanel = useCallback((/** @type {string | null} */ prompt = null, /** @type {string} */ words = "") => {
    setAsk(prompt);
    setDraft({ words }); // a new object each time: the same words can come twice
    setOpen(true);
    trackEvent("owner_assistant_open", { section: ownerSectionFor(pathname), from: words ? "search" : prompt ? "nudge" : "button" });
  }, [pathname]);
  useOpenOwnerAssistant((prompt, words) => openPanel(prompt || null, words));
  const newChat = () => {
    clearOwnerChat(userId);
    setChat({ owner: userId, messages: [] });
  };

  const close = useCallback(() => {
    setOpen(false);
    // Button did not forward a ref before React 19 (MEH-1522), so focus goes back by its id.
    /** @type {HTMLElement | null} */ (document.querySelector(`[data-testid="${OPEN_ID}"]`))?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (/** @type {KeyboardEvent} */ e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  return (
    <>
      {slot ? createPortal(
        <FloatingShape framed
          as={Pressable}
          type="button"
          onClick={() => (open ? close() : openPanel())}
          aria-expanded={open}
          aria-label={word}
          title={word}
          data-testid={OPEN_ID}
          className="group grid size-touch shrink-0 place-items-center text-primary focus-ring max-md:text-fg-muted"
        >
          <Sparkle size={20} aria-hidden="true" className={`max-md:size-6 ${FLOATING_ICON}`} />
        </FloatingShape>,
        slot,
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => (open ? close() : openPanel())}
          aria-expanded={open}
          data-testid={OPEN_ID}
          // max-sm:hidden: a phone never paints it in the row before the header place is found.
          className={`max-sm:hidden xl:hidden shrink-0 inline-flex items-center justify-center gap-1 md:gap-1.5 lg:gap-2 min-w-touch px-1 md:px-2.5 lg:px-4 py-3 !text-sm font-medium !text-fg-muted hover:!text-text ${className}`}
        >
          <Sparkle size={18} aria-hidden="true" />
          <span>{word}</span>
        </Button>
      )}
      {/* Portalled: the tab row is sticky (it had a backdrop blur until
          MEH-4161, which made `fixed` relative to the row); keep it portalled. */}
      {mounted && open && createPortal(
        <OwnerAssistantPanel
          messages={messages}
          setMessages={setMessages}
          section={ownerSectionFor(pathname)}
          onClose={close}
          onNewChat={newChat}
          ask={ask}
          draft={draft}
        />,
        document.body,
      )}
    </>
  );
}
