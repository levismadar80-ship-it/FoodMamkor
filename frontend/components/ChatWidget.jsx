// @ts-check
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X, PaperPlaneTilt } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import useBackCloses from "@/lib/use-back-closes";
import useDragToClose from "@/lib/use-drag-to-close";
import { FLOATING_PANEL } from "@/components/ui/floating-panel";
import IconCircle from "@/components/ui/IconCircle";
import { PHONE_SHEET, SheetHandle } from "@/components/ui/phone-sheet";
import Box from "@/components/ui/Box";
import { useKeyboardRoom } from "@/lib/use-visual-viewport-box";
import { useMediaQuery } from "@/lib/use-client-store";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import CollectionNotice from "@/components/CollectionNotice";
import { usePathname } from "@/i18n/navigation";
import { SITE_PROMPT_IDS, siteChatPrompts, sitePromptKey } from "@/lib/site-chat-prompts";
import ChatMessageText from "@/components/ChatMessageText";
import { CHAT_INPUT_MAX, chatTargetKey, openSubjectChat, useBusinessChatRequest } from "@/lib/business-chat";
import { usePageSubject } from "@/lib/assistant-subject";
import AnswerHelped from "@/components/AnswerHelped";
import BusinessChatAfterAnswer from "@/components/BusinessChatAfterAnswer";
import SeedMark from "@/components/brand/SeedMark";
import AssistantQuestions from "@/components/AssistantQuestions";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import { currentOpener } from "@/lib/opener";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";

/**
 * ChatWidget — the panel of the site's AI assistant.
 *
 * No launcher of its own, at any width (Sapir 29/12: one fixed place on the
 *   whole site). The assistant is one round button beside the search in the
 *   header (components/AssistantButton.jsx), plus a row with words in the search
 *   screen and in the account menu. They ask this widget to open through
 *   lib/business-chat.js. Until 29/12 a computer had a floating button in the
 *   corner on most pages and the header's on the rest: it lay over sign-up
 *   buttons and hearts, and nobody could learn where it is. Before that, on a
 *   phone: MEH-1410, MEH-2499, MEH-2835, MEH-4821.
 *
 * Panel: a phone gets it full width from the bottom; from md up 360px in the
 *   corner. Its title says what it answers about: the site, one business, or
 *   what the page declared (lib/assistant-subject.js: an event, a guide…).
 *
 * Another page (MEH-4821): the conversation stays, a new opening line says what
 *   it is about from here on, and only what comes after that line is sent. A
 *   business page alone starts afresh (MEH-3489).
 *
 * Business page (MEH-3489): a business's questions carry producer_id. Focus
 *   returns to the button that asked.
 */

// The suggested questions of the site-wide chat are chosen by page
// (lib/site-chat-prompts.js). They are IDs, not copy: the rendered question
// comes from the message files (sitePromptKey, MEH-1617).

// The two prompts that answer instantly from the message file — no API call,
// no model drift, no Anthropic cost. The others go to Claude Haiku
// via POST /chat, which uses the matching knowledge-base sections in
// backend/app/routers/chat.py::SYSTEM_PROMPT so the answers stay consistent
// with these canonical ones.
//
// MEH-1617 — WHY THIS IS AN ID SET AND NOT A TEXT MAP: this used to be an
// object keyed by the Hebrew question string, matched byte-for-byte against
// the clicked text. Once the prompts became translation keys that lookup would
// silently miss on /en — the click would fall through to the API, losing the
// instant answer and paying for it. Keying on a locale-independent id makes
// the match survive translation.
// DO NOT reintroduce a text-keyed lookup.
//
// v2 rewrite (feature/chatbot-plain-hebrew-v2): plain everyday Hebrew,
// active voice on approval ("הצוות שלנו בודק ומאשר" not "מאושר"),
// explicit about WHAT is being approved ("העסק שלך" / "המוצר שלך"),
// and specific timeframes (an approval deadline, per MEH-1347 / "תוך שעות ספורות")
// instead of vague "תוך זמן קצר". No tech jargon like "מודרציה" /
// "פרופיל" — we say "העסק שלך" because that's what the user thinks
// they're registering. That copy now lives verbatim at chat.answers.*.
const ANSWERED_PROMPT_IDS = new Set(["register", "find_nearby"]);

// MEH-3505: the business-page chat's suggested questions come from the page
// (lib/business-chat-prompts.js) with the request — none is fixed here, and
// none is canned: each goes to the model with the page's facts.

// MEH-4717: this is the client's per-request timeout, not a server deadline. The
// previous 15 s default could show an error while the reply was still running.
const CHAT_TIMEOUT_MS = 60000;

/** @typedef {import("@/lib/business-chat").ChatTarget} ChatTarget */

/** What the server is told the question is about. @param {ChatTarget | null} target */
function targetFields(target) {
  if (!target) return {};
  if (!target.kind) return { producer_id: target.id };
  const named = target.kind === "guide" ? { key: target.id } : { id: target.id };
  return { subject: { kind: target.kind, ...named } };
}

/** @param {ChatTarget} target @param {any} tBusiness @param {any} tSubject */
function openingLine(target, tBusiness, tSubject) {
  if (!target.kind) return tBusiness("opening", { name: target.name });
  // A workshop is asked about as an event is.
  const kind = target.kind === "experience" ? "event" : target.kind;
  return tSubject(`opening.${kind}`, { name: target.name });
}

/** @param {ChatTarget | null} target @param {any} t @param {any} tBusiness @param {any} tSubject */
function panelTitle(target, t, tBusiness, tSubject) {
  if (!target) return t("panel_title");
  return target.kind === "guide" ? tSubject("guide_title") : tBusiness("page_title", { name: target.name });
}

export default function ChatWidget() {
  const locale = useLocale();
  const t = useTranslations("chat");
  // MEH-1981: notice-at-collection. The line names Anthropic itself — "to whom
  // the data is passed" is a mandatory §11 item, not something a link can
  // carry. Copy approved verbatim 02/09 (rule 22); the link label is the one
  // the registration pages already use, so there is one privacy-link string.
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");

  // MEH-1617: a lazy useState initializer, so the object identity is stable for
  // the component's lifetime — the API-payload filter in sendMessage drops
  // messages[0] by reference, and rebuilding the object each render would leak
  // the opening line into the request body. (A ref written during render would
  // work too but trips react-hooks/refs; this is the idiomatic form.)
  const [openingMessage] = useState(() => ({ role: "assistant", content: t("opening") }));

  const [open, setOpen] = useState(false);
  // MEH-4467: the phone's Back closes the panel, as every other overlay.
  useBackCloses(open, () => setOpen(false));
  const [messages, setMessages] = useState(/** @type {{ role: string, content: string, links?: { text: string, href: string }[] }[]} */ ([openingMessage]));
  // What the panel is about (null = the site): MEH-3489, MEH-4821.
  const [target, setTarget] = useState(/** @type {ChatTarget | null} */ (null));
  // The line that opened this subject. What follows it is the conversation the
  // server gets; what came before is about something else.
  const [opening, setOpening] = useState(openingMessage);
  const thread = messages.slice(messages.indexOf(opening) + 1);
  const pageSubject = usePageSubject();
  // MEH-4821: a window left open while the visitor went on to another page.
  const elsewhere = pageSubject && chatTargetKey(pageSubject) !== chatTargetKey(target) ? pageSubject : null;
  const elsewhereKey = chatTargetKey(elsewhere);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const panelRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const dragHandle = useDragToClose({ panelRef, onClose: () => setOpen(false) });
  const keyboard = useKeyboardRoom(open);
  const inputRef = useRef(null);

  const tAny = useTranslations();
  const sitePrompts = siteChatPrompts(usePathname());

  // MEH-1617: reverse index (rendered question → id) for the CURRENT locale.
  // Before the i18n move, typing a suggested question by hand hit the canned
  // answer just like clicking it, because the lookup was on raw text. This
  // preserves that behaviour per-locale; without it, typing the question would
  // silently start costing an API call.
  const promptIdByLabel = {};
  for (const id of SITE_PROMPT_IDS) promptIdByLabel[tAny(sitePromptKey(id))] = id;

  // ── Responsive: desktop vs mobile ──
  // MEH-2499: `viewportKnown` is false until the media query has been read.
  // MEH-4467: read as a store (null on the server and while hydrating), not
  // set from an effect.
  const desktopQuery = useMediaQuery("(min-width: 768px)");
  const viewportKnown = desktopQuery !== null;
  const isDesktop = desktopQuery === true;

  // MEH-4467: on a phone the panel covers the page a chat link opens. One
  // listener on the panel, so every link in it closes it (Enter clicks too).
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || isDesktop || !panel) return undefined;
    const onClick = (/** @type {MouseEvent} */ e) => {
      if (/** @type {Element} */ (e.target).closest("a[href]")) setOpen(false);
    };
    panel.addEventListener("click", onClick);
    return () => panel.removeEventListener("click", onClick);
  }, [open, isDesktop]);

  const tBusiness = useTranslations("chat.business");
  const tSubject = useTranslations("chat.subject");
  const targetRef = useRef(/** @type {ChatTarget | null} */ (null));
  // Focus goes back to the button that asked.
  const returnFocusRef = useRef(/** @type {HTMLElement | null} */ (null));
  // MEH-3505: a question tapped on the page, sent once the panel has the subject.
  const pendingAskRef = useRef(/** @type {string | null} */ (null));
  const [askCount, setAskCount] = useState(0); // a question sent into an open window changes nothing else
  const openAbout = useCallback((/** @type {ChatTarget | null} */ next, /** @type {string | undefined} */ ask) => {
    // The button inside the panel is not where focus returns to.
    const opener = currentOpener();
    if (!opener || !panelRef.current?.contains(opener)) returnFocusRef.current = opener;
    const before = targetRef.current;
    targetRef.current = next;
    if (chatTargetKey(before) !== chatTargetKey(next)) {
      const line = next ? { role: "assistant", content: openingLine(next, tBusiness, tSubject) } : { ...openingMessage };
      // A business's conversation is its own (MEH-3489); others go on.
      const afresh = (before && !before.kind) || (next && !next.kind);
      setOpening(line);
      setMessages((all) => (afresh || !all.some((m) => m.role === "user") ? [line] : [...all, line]));
      setError("");
    }
    // MEH-3505: the page's questions are re-read on every open, so a reopen of
    // the same subject after its data changed shows the current ones.
    setTarget(next);
    pendingAskRef.current = ask || null;
    if (ask) setAskCount((count) => count + 1);
    setOpen(true);
  }, [tBusiness, tSubject, openingMessage]);
  const openForTarget = useCallback((next) => openAbout(next, next.ask), [openAbout]);
  // MEH-4821: the site chat, asked for by the header button, the search screen
  // (with the words typed there) or the account menu.
  const openForSite = useCallback((ask) => openAbout(null, ask), [openAbout]);
  useBusinessChatRequest(openForTarget, openForSite);

  // ── Standard chat effects ──
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending, elsewhereKey]); // the offer to ask about the new page is the last line

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Only after a close. The chat's code arrives with the first request, so its
  // first run here is still closed with the button already noted: returning
  // focus then used the note up, and the first real close had nowhere to go.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const closed = wasOpenRef.current && !open;
    wasOpenRef.current = open;
    if (!closed || !returnFocusRef.current) return;
    const el = returnFocusRef.current;
    returnFocusRef.current = null;
    if (el.isConnected) el.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [open]);

  // ── Send message logic ──
  // `promptId` is passed when a suggested chip is clicked; a typed message
  // resolves its id through promptIdByLabel above.
  const sendMessage = async (text, promptId) => {
    const trimmed = (text || "").trim();
    if (!trimmed || sending) return;
    setError("");
    const question = { role: "user", content: trimmed };
    setMessages((all) => [...all, question]);
    setInput("");
    // MEH-3489: no canned site answers in a conversation about one thing.
    const answeredId = target ? undefined : promptId || promptIdByLabel[trimmed];
    if (answeredId && ANSWERED_PROMPT_IDS.has(answeredId)) {
      setMessages((prev) => [...prev, { role: "assistant", content: t(`answers.${answeredId}`) }]);
      return;
    }
    setSending(true);
    // Right after its question: the subject may have changed while it was
    // written, and a business page may have started afresh.
    const reply = (/** @type {string} */ content, /** @type {any} */ links) =>
      setMessages((all) => {
        const at = all.indexOf(question) + 1;
        return at === 0 ? all : [...all.slice(0, at), { role: "assistant", content, links }, ...all.slice(at)];
      });
    try {
      // The subject travels with the question (MEH-3489, MEH-4821).
      const payload = {
        messages: [...thread, question].map(({ role, content }) => ({ role, content })),
        locale,
        ...targetFields(target),
      };
      const res = await api.post("/chat", payload, {
        timeout: CHAT_TIMEOUT_MS,
        ...(await humanCheck("chat", scrollRef.current))[0],
      });
      reply(res.data?.reply || t("fallback_reply"), res.data?.links);
    } catch (e) {
      const words = e.response?.status === 429 ? t("error_rate_limit") : robotRefusal(e) || t("error_generic");
      // The line at the bottom is the open subject's, and a question waiting
      // to be sent clears it.
      if (chatTargetKey(targetRef.current) === chatTargetKey(target) && !pendingAskRef.current) setError(words);
      else reply(words, undefined);
    } finally { setSending(false); }
  };

  // MEH-3505: send the page's tapped question after the render that set the
  // subject, so it carries the subject. Read once, then cleared.
  useEffect(() => {
    // MEH-3505: wait out a reply still in flight, or sendMessage drops the ask.
    if (!open || sending || !pendingAskRef.current) return;
    const ask = pendingAskRef.current;
    pendingAskRef.current = null;
    sendMessage(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sendMessage is recreated each render; the ref gates it
  }, [open, target, sending, askCount]);

  const handleSubmit = (e) => { e.preventDefault(); sendMessage(input); };

  // ── Positioning: a phone takes the site's sheet, the corner box is inline ──
  // MEH-1135: logical inline-end, so the panel tracks the corner per locale.
  // MEH-4282: above the cookie banner; the var is 0 once the banner is gone.
  const DESKTOP_BOTTOM = "calc(24px + var(--cookie-banner-h, 0px))";
  // From md up a 360px box in the bottom-END corner.
  /** @type {import("react").CSSProperties} */
  const panelStyle = {
    position: "fixed", zIndex: "var(--z-chat)",
    ...(isDesktop ? { bottom: DESKTOP_BOTTOM, insetInlineEnd: 24, insetInlineStart: "auto", width: 360, maxHeight: "min(560px, 80vh)" } : {}),
  };

  if (!viewportKnown || !open) return null;

  const title = panelTitle(target, t, tBusiness, tSubject);
  const questions = target
    ? (target.prompts || []).map((p) => ({ id: p.id, label: target.kind ? tSubject(`prompts.${p.id}`) : tBusiness(`prompts.${p.id}`, p.values) }))
    : sitePrompts.map((id) => ({ id, label: tAny(sitePromptKey(id)) }));
  const answered = !sending && thread.at(-1)?.role === "assistant";

  return (
    <div
      style={{ ...panelStyle, ...keyboard?.panel }}
      className={`${isDesktop ? `vv-pin ${FLOATING_PANEL}` : `${PHONE_SHEET} inset-x-0 bottom-0 max-h-[80vh]`} print:hidden flex flex-col overflow-hidden`}
      role="dialog"
      ref={panelRef}
      aria-modal="false"
      data-yield-to-modal=""
      data-clarity-mask="true"
      aria-label={title}
    >
      {!isDesktop && <SheetHandle drag={dragHandle} until="always" testId="chat-handle" className="pt-3 pb-1" />}
      {/* Header */}
      <div className={`flex items-center gap-3 border-b border-border bg-surface px-4 pb-3 ${isDesktop ? "pt-4" : "pt-1"}`}>
        <IconCircle tone="cream"><SeedMark size={32} /></IconCircle>
        <p className="m-0 min-w-0 flex-1 line-clamp-2 text-lg font-bold leading-snug text-text">{title}</p>
        <Pressable type="button" onClick={() => setOpen(false)} aria-label={t("panel_close_label")}
          className="-me-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text hover:bg-green-50"><X size={20} /></Pressable>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
        role="log" aria-live="polite" aria-label={t("log_label")}
      >
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
            <div className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-base leading-relaxed whitespace-pre-line ${
              m.role === "user" ? "bg-primary text-white" : "bg-green-50 text-text"
            }`}>
              {m.role === "assistant" ? <ChatMessageText text={m.content} links={m.links} /> : m.content}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-end">
            <Box tone="white" className="text-fg-muted px-3 py-2 text-sm">
              <span className="inline-flex gap-1">
                <span className="animate-pulse">●</span>
                <span className="animate-pulse" style={{ animationDelay: "0.15s" }}>●</span>
                <span className="animate-pulse" style={{ animationDelay: "0.3s" }}>●</span>
              </span>
            </Box>
          </div>
        )}
        {error && (
          <InlineMessage size="xs" variant="box" className="rounded-md px-3 py-2">
            {error}
          </InlineMessage>
        )}
        {answered && <AnswerHelped key={messages.length} about={target ? target.kind || "business" : "site"} />}
        {/* MEH-3513: follow-ups + «ask the business» under the latest answer. */}
        {target && answered && (
          <BusinessChatAfterAnswer business={target} messages={thread} onAsk={(label) => sendMessage(label)} />
        )}
        {!target && answered && (
          <AssistantQuestions
            onPage
            className="pt-1"
            aria-label={title}
            questions={questions.filter(({ label }) => !thread.some((m) => m.role === "user" && m.content === label))}
            onAsk={(label, id) => sendMessage(label, id)}
          />
        )}
        {thread.length === 0 && !sending && questions.length > 0 && (
          <AssistantQuestions
            onPage
            className="pt-1"
            aria-label={title}
            data-testid={target ? "business-chat-suggestions" : undefined}
            questions={questions}
            onAsk={(label, id) => sendMessage(label, target ? undefined : id)}
          />
        )}
        {elsewhere && !sending && (
          // A button, not a link: on the new page it is the main thing to do here.
          <Button type="button" variant="secondary" size="sm" className="w-full" data-testid="chat-ask-this-page"
            onClick={() => openSubjectChat(elsewhere, "chat")}>
            {tSubject("ask_about", { name: elsewhere.name })}
          </Button>
        )}
      </div>

      {/* Composer */}
      {/* The press, not the focus: opening the chat focuses the field by itself, before anyone means to write. */}
      <form onSubmit={handleSubmit} onPointerDown={() => startHumanCheck("chat")} onChange={() => startHumanCheck("chat")} className="border-t border-border bg-surface px-3 py-1.5 md:py-2 flex items-center gap-2">
        <label htmlFor="chat-input" className="sr-only">{t("input_label")}</label>
        <div className="min-w-0 flex-1">
          <Input
            ref={inputRef} id="chat-input" type="text" pill
            value={input} onChange={(e) => setInput(e.target.value)}
            placeholder={t("input_placeholder")} maxLength={CHAT_INPUT_MAX} disabled={sending}
            autoComplete="off"
          />
        </div>
        <IconButton
          type="submit" busy={sending} disabled={!input.trim()}
          className="flex h-11 w-11 shrink-0 items-center justify-center bg-primary text-white rounded-full hover:bg-primary-dark transition disabled:opacity-50 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          label={t("send_label")}
        >
          <PaperPlaneTilt size={16} weight="fill" style={{ transform: "scaleX(-1)" }} />
        </IconButton>
      </form>
      {/* The composer's white runs on behind the notice; flow-root keeps the
          notice's own top margin inside it (it showed as a strip of the page). */}
      <div className="flow-root bg-surface px-3 pb-2">
        <CollectionNotice
          message={tNotice("chat")}
          linkLabel={tPrivacyLink("privacy_link")}
          testId="chat-collection-notice"
        />
      </div>
    </div>
  );
}
