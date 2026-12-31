// @ts-check
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkle, X, PaperPlaneTilt } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import useBackCloses from "@/lib/use-back-closes";
import { useKeyboardRoom } from "@/lib/use-visual-viewport-box";
import { useMediaQuery } from "@/lib/use-client-store";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import CollectionNotice from "@/components/CollectionNotice";
import { usePathname } from "@/i18n/navigation";
import { SITE_PROMPT_IDS, siteChatPrompts, sitePromptKey } from "@/lib/site-chat-prompts";
import ChatMessageText from "@/components/ChatMessageText";
import { trackEvent } from "@/lib/analytics";
import { CHAT_INPUT_MAX, useBusinessChatRequest } from "@/lib/business-chat";
import BusinessChatAfterAnswer from "@/components/BusinessChatAfterAnswer";
import AssistantQuestions from "@/components/AssistantQuestions";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";

/**
 * ChatWidget — the site's AI assistant: its panel at every width, and from md
 * up a floating button in the bottom-end corner.
 *
 * Launcher (md and up): a 48px circle with the site's one AI mark, Sparkle
 *   (docs/DESIGN.md «Icons»), 24px from the bottom and the inline end
 *   (MEH-1135: logical, so it follows the locale), above the cookie banner
 *   through --cookie-banner-h. Clean: no X, no badge, no dot.
 * Phone (MEH-4821, Sapir 25/12): no floating button. It covered the list and
 *   sat on top of the bottom bar's cart, and it stepped aside on so many
 *   screens that it had no steady place. Now the assistant is one round button
 *   beside the search on every page (components/AssistantButton.jsx), plus a
 *   row with words in the search screen and in the account menu. They ask this
 *   widget to open through lib/business-chat.js. History of the phone button:
 *   MEH-1410, MEH-2499, MEH-2835.
 *
 * Panel: a phone gets it full width from the bottom; from md up 360px in the
 *   corner. Its title says what it answers about: the site or one business.
 *
 * Business page (MEH-3489) and /map, /favorites: `launcher={false}`, the panel
 *   opens only on request. A business's questions carry producer_id, and focus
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
// MEH-4300: the launcher (24px from the bottom, 48px tall, md and up) would
// cover the footer's last row at the end of every page. globals.css gives the
// footer a fixed 72px there; the reserve is static CSS, not set from here,
// because this widget mounts late and the page would grow after Back (spec 58).

/**
 * @param {{ launcher?: boolean }} [props]
 * launcher=false (a business page, /map, /favorites): no floating button on
 * any width; the panel opens only when something on the page asks for it
 * (lib/business-chat.js).
 */
export default function ChatWidget({ launcher = true } = {}) {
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
  // MEH-3489: the business the panel is scoped to (null = the site chat).
  // The opening line is kept in a ref so the API filter below drops it by
  // reference, whichever opening is showing.
  const [business, setBusiness] = useState(/** @type {{ id: string, name: string, prompts?: { id: string, values?: Record<string, string> }[] } | null} */ (null));
  const openingRef = useRef(openingMessage);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const panelRef = useRef(/** @type {HTMLDivElement | null} */ (null));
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
  // Without it a desktop load painted one frame of the MOBILE launcher
  // before jumping to the desktop pill. MEH-4467: read as a store (null on
  // the server and while hydrating), not set from an effect. MEH-4300: the
  // widget mounts after hydration (ChatWidgetLazy, ssr:false), so the store
  // has the real value on its first render, and the clearance below lands in
  // the same commit as the page (on Back it came ~65 ms late, spec 58).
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

  // MEH-3489: a business page asked for its chat — a fresh conversation about
  // that business (a site conversation is not carried into it).
  const tBusiness = useTranslations("chat.business");
  const businessIdRef = useRef(/** @type {string | null} */ (null));
  // With no launcher on the page, focus goes back to the page's own button.
  const returnFocusRef = useRef(/** @type {HTMLElement | null} */ (null));
  // MEH-3505: a question tapped on the page, sent once the panel has the business.
  const pendingAskRef = useRef(/** @type {string | null} */ (null));
  const [askCount, setAskCount] = useState(0); // a question sent into an open window changes nothing else
  const openForBusiness = useCallback((next) => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      returnFocusRef.current = document.activeElement;
    }
    if (businessIdRef.current !== next.id) {
      businessIdRef.current = next.id;
      const opening = { role: "assistant", content: tBusiness("opening", { name: next.name }) };
      openingRef.current = opening;
      setMessages([opening]);
      setError("");
    }
    // MEH-3505: the page's questions are re-read on every open, so a reopen of
    // the same business after its data changed shows the current ones.
    setBusiness(next);
    pendingAskRef.current = next.ask || null;
    setOpen(true);
  }, [tBusiness]);
  // MEH-4821: the site chat, asked for by the header button, the search screen
  // or the account menu. A conversation about one business is not carried in.
  const openForSite = useCallback((ask) => {
    if (document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
    if (businessIdRef.current !== null) {
      businessIdRef.current = null;
      openingRef.current = openingMessage;
      setMessages([openingMessage]);
      setBusiness(null);
      setError("");
    }
    pendingAskRef.current = ask || null; // the words typed in the search
    if (ask) setAskCount((count) => count + 1);
    setOpen(true);
  }, [openingMessage]);
  useBusinessChatRequest(openForBusiness, openForSite);

  const handleOpen = () => {
    trackEvent("assistant_opened", { from: "corner", about: "site" });
    setOpen(true);
  };

  // ── Standard chat effects ──
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending]);

  useEffect(() => {
    if (open && inputRef.current) {
      // MEH-1617: named `focusTimer` (was `t`) — `t` is the translations hook
      // at component scope now, and shadowing it here would be a trap.
      const focusTimer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(focusTimer);
    }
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
    const nextMessages = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    // MEH-3489: no canned site answers inside a business conversation.
    const answeredId = business ? undefined : promptId || promptIdByLabel[trimmed];
    if (answeredId && ANSWERED_PROMPT_IDS.has(answeredId)) {
      setMessages((prev) => [...prev, { role: "assistant", content: t(`answers.${answeredId}`) }]);
      return;
    }
    setSending(true);
    try {
      const apiMessages = nextMessages
        .filter((m, i) => !(i === 0 && m === openingRef.current))
        .map(({ role, content }) => ({ role, content }));
      // MEH-3489: the page's business travels with the question.
      const payload = business ? { messages: apiMessages, producer_id: business.id } : { messages: apiMessages };
      const res = await api.post("/chat", payload, {
        timeout: CHAT_TIMEOUT_MS,
        ...(await humanCheck("chat", scrollRef.current))[0],
      });
      const reply = res.data?.reply || t("fallback_reply");
      setMessages((prev) => [...prev, { role: "assistant", content: reply, links: res.data?.links }]);
    } catch (e) {
      if (e.response?.status === 429) {
        setError(t("error_rate_limit"));
      } else {
        setError(robotRefusal(e) || t("error_generic"));
      }
    } finally { setSending(false); }
  };

  // MEH-3505: send the page's tapped question after the render that set the
  // business, so it carries producer_id. Read once, then cleared.
  useEffect(() => {
    // MEH-3505: wait out a reply still in flight, or sendMessage drops the ask.
    if (!open || sending || !pendingAskRef.current) return;
    const ask = pendingAskRef.current;
    pendingAskRef.current = null;
    sendMessage(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sendMessage is recreated each render; the ref gates it
  }, [open, business, sending, askCount]);

  const handleSubmit = (e) => { e.preventDefault(); sendMessage(input); };

  // ── Positioning (all inline — no Tailwind specificity fights) ──
  // MEH-1135: logical inline-end (was physical `right`). Distances (16/24) and
  // the MEH-850 vertical calc are unchanged — only the horizontal axis flips
  // from physical to logical, so the FAB tracks the inline-END corner per locale.
  // MEH-4282: desktop clears the cookie banner too. At 24px flat the launcher
  // covered the banner's «רק הכרחיים» at 1280, so refusing cookies was harder
  // than accepting them. The var is 0 once the banner is gone.
  const DESKTOP_BOTTOM = "calc(24px + var(--cookie-banner-h, 0px))";
  /** @type {import("react").CSSProperties} */
  const launcherStyle = {
    // On desktop too under every window: at z-chat it was drawn over the open
    // order window (MEH-4467). The panel keeps z-chat.
    position: "fixed", zIndex: "var(--z-chat-launcher)",
    insetInlineEnd: 24,
    bottom: DESKTOP_BOTTOM,
  };
  // MEH-1135: desktop 360px box anchors to the same bottom-END corner as the
  // launcher (insetInlineEnd:24, insetInlineStart:auto); mobile stays full-width
  // (both inline insets 0 → spans edge-to-edge in either direction).
  /** @type {import("react").CSSProperties} */
  const panelStyle = {
    position: "fixed", zIndex: "var(--z-chat)",
    bottom: isDesktop ? DESKTOP_BOTTOM : 0,
    insetInlineEnd: isDesktop ? 24 : 0,
    insetInlineStart: isDesktop ? "auto" : 0,
    width: isDesktop ? 360 : "100%",
    maxHeight: isDesktop ? "min(560px, 80vh)" : "80vh",
    borderRadius: isDesktop ? 16 : "16px 16px 0 0",
  };

  if (!viewportKnown) return null;
  // MEH-4821: a phone has no floating button on any page. The assistant opens
  // from the round button beside the search (AssistantButton).
  const showLauncher = launcher && isDesktop;
  if (!showLauncher && !open) return null;

  return (
    <>
      {/* ── Launcher ── (from md up, and not where launcher=false) */}
      {/* A floating circle: its look is its own, so it sits on ui/Pressable
          (draws nothing), not on a Button size. */}
      {showLauncher && <Pressable
        onClick={open ? () => setOpen(false) : handleOpen}
        style={launcherStyle}
        data-testid="chat-launcher"
        data-yield-to-modal=""
        // MEH-2793: `print:hidden` — a floating chat button has no business on
        // paper, and it printed over the A6 QR card (MEH-2785) and the A5
        // rescue counter card (MEH-2649). The class goes on the component's
        // own elements, matching CookieBanner.jsx:70, NOT on `.vv-pin`: that
        // class is shared with BackToTop, AccountSheet, InstallPrompt and
        // BottomNav, so a rule on it would hide four unrelated components too.
        // It beats the inline style because that style sets position/zIndex
        // and never `display` — verified with a computed-style probe, not
        // assumed (frontend.md).
        className={[
          // MEH-2835: a 2px cream ring (ring-background) so the green circle
          // reads on green surfaces (footer, closing bands). Focus keeps the
          // cream ring and adds a dark outline outside it — the old
          // ring-primary/40 vanished on green and replaced the cream ring.
          "vv-pin print:hidden flex items-center justify-center rounded-full shadow-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text",
          "bg-primary text-white ring-2 ring-background hover:bg-primary-dark",
          "w-12 h-12",
        ].join(" ")}
        aria-label={open ? t("launcher_close_label") : t("launcher_open_label")}
        aria-expanded={open}
      >
        {open ? <X size={24} weight="bold" /> : <Sparkle size={24} aria-hidden="true" />}
      </Pressable>}

      {/* ── Chat panel ── */}
      {open && (
        <div
          style={{ ...panelStyle, ...keyboard?.panel }}
          className="vv-pin print:hidden flex flex-col bg-background border border-border shadow-lg overflow-hidden"
          role="dialog"
          ref={panelRef}
          aria-modal="false"
          data-yield-to-modal=""
          data-clarity-mask="true"
          aria-label={business ? tBusiness("page_title", { name: business.name }) : t("panel_title")}
        >
          {/* Header */}
          <div className="bg-primary text-white px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkle size={20} aria-hidden="true" className="flex-shrink-0" />
              <span className="font-headline-md font-bold text-base leading-snug line-clamp-2">
                {business ? tBusiness("page_title", { name: business.name }) : t("panel_title")}
              </span>
            </div>
            <Pressable
              type="button"
              onClick={() => setOpen(false)}
              className="tap-area p-2 rounded-full hover:bg-white/10 transition focus-visible:ring-2 focus-visible:ring-white/70"
              aria-label={t("panel_close_label")}
            >
              <X size={18} weight="bold" />
            </Pressable>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
            role="log" aria-live="polite" aria-label={t("log_label")}
          >
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
                <div className={`max-w-[85%] px-3 py-2 rounded-md text-sm leading-relaxed whitespace-pre-line ${
                  m.role === "user" ? "bg-primary text-white" : "bg-surface text-text border border-border"
                }`}>
                  {m.role === "assistant" ? <ChatMessageText text={m.content} links={m.links} /> : m.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-end">
                <div className="bg-surface text-fg-muted border border-border px-3 py-2 rounded-md text-sm">
                  <span className="inline-flex gap-1">
                    <span className="animate-pulse">●</span>
                    <span className="animate-pulse" style={{ animationDelay: "0.15s" }}>●</span>
                    <span className="animate-pulse" style={{ animationDelay: "0.3s" }}>●</span>
                  </span>
                </div>
              </div>
            )}
            {error && (
              <p role="status" className="text-xs text-danger-700 bg-danger-50 border border-danger-200 rounded-sm px-3 py-2">
                {error}
              </p>
            )}
            {/* MEH-3513: follow-ups + «ask the business» under the latest answer. */}
            {business && messages.length > 1 && !sending && messages[messages.length - 1].role === "assistant" && (
              <BusinessChatAfterAnswer business={business} messages={messages} onAsk={(label) => sendMessage(label)} />
            )}
            {!business && messages.length > 1 && !sending && messages[messages.length - 1].role === "assistant" && (
              <AssistantQuestions
                onPage
                className="pt-1"
                aria-label={t("panel_title")}
                questions={sitePrompts
                  .map((id) => ({ id, label: tAny(sitePromptKey(id)) }))
                  .filter(({ label }) => !messages.some((m) => m.role === "user" && m.content === label))}
                onAsk={(label, id) => sendMessage(label, id)}
              />
            )}
            {messages.length === 1 && !sending && (!business || (business.prompts || []).length > 0) && (
              <AssistantQuestions
                onPage
                className="pt-1"
                aria-label={business ? tBusiness("page_title", { name: business.name }) : t("panel_title")}
                data-testid={business ? "business-chat-suggestions" : undefined}
                questions={business
                  ? (business.prompts || []).map((p) => ({ id: p.id, label: tBusiness(`prompts.${p.id}`, p.values) }))
                  : sitePrompts.map((id) => ({ id, label: tAny(sitePromptKey(id)) }))}
                onAsk={(label, id) => sendMessage(label, business ? undefined : id)}
              />
            )}
          </div>

          {/* Composer */}
          {/* The press, not the focus: opening the chat focuses the field by itself, before anyone means to write. */}
          <form onSubmit={handleSubmit} onPointerDown={() => startHumanCheck("chat")} onChange={() => startHumanCheck("chat")} className="border-t border-border bg-surface px-3 py-1.5 md:py-2 flex items-center gap-2">
            <label htmlFor="chat-input" className="sr-only">{t("input_label")}</label>
            <input
              ref={inputRef} id="chat-input" type="text"
              value={input} onChange={(e) => setInput(e.target.value)}
              placeholder={t("input_placeholder")} maxLength={CHAT_INPUT_MAX} disabled={sending}
              className="flex-1 min-w-0 min-h-touch md:min-h-8 px-2 bg-transparent caret-primary outline-none focus-visible:ring-2 focus-visible:ring-primary rounded text-sm text-text placeholder:text-fg-muted disabled:opacity-50"
              autoComplete="off"
            />
            <IconButton
              type="submit" busy={sending} disabled={!input.trim()}
              className="bg-primary text-white p-2 rounded-full hover:bg-primary-dark transition disabled:opacity-50 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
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
      )}
    </>
  );
}
