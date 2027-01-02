// @ts-check
"use client";

/**
 * Module:   OwnerAssistantPanel
 * Purpose:  The conversation inside the owner's dashboard assistant: her
 *           messages, the answers (with links to the right screen or card),
 *           questions to tap for the screen she is on, and what an answer
 *           opens in place (OwnerAssistantCard: page fields, products,
 *           photos, send for review), each saved only by her.
 * Touches:  POST /chat/owner · GET /producers/me (what the cards compare with
 *           and save onto) · PostHog events through lib/analytics.js.
 * Does NOT: hold the conversation (OwnerAssistant.jsx keeps it across screens
 *           and open/close) or decide what a draft row means (lib/page-fill.js).
 * Related:  backend/app/routers/chat_owner.py · components/PageFillReview.jsx ·
 *           components/ChatWidget.jsx (the public site chat, a separate widget)
 * History:  owner assistant (26/11); cards, English, measurement, a question
 *           asked from outside (26/11, MEH-3902); product photos attached
 *           from the camera button (MEH-4013, lib/owner-photos.js).
 */

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Sparkle, X, PaperPlaneTilt, ArrowCounterClockwise, Camera } from "@phosphor-icons/react";
import api from "@/lib/api";
import IconButton from "@/components/ui/IconButton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import CollectionNotice from "@/components/CollectionNotice";
import OwnerAssistantCard from "@/components/owner-assistant/OwnerAssistantCard";
import OwnerAssistantChangeCard from "@/components/owner-assistant/OwnerAssistantChangeCard";
import OwnerAssistantText from "@/components/owner-assistant/OwnerAssistantText";
import { announceOwnerPageUpdated } from "@/lib/owner-page-updated";
import { trackEvent } from "@/lib/analytics";
import { useBackClosesBelow } from "@/lib/use-back-closes";
import useDragToClose from "@/lib/use-drag-to-close";
import { PHONE_SHEET, SheetHandle } from "@/components/ui/phone-sheet";
import { useKeyboardRoom } from "@/lib/use-visual-viewport-box";
import { CHAT_INPUT_MAX } from "@/lib/business-chat"; // MEH-4443
import { MAX_PHOTOS, photoReply, sendOwnerPhotos } from "@/lib/owner-photos";
import {
  OwnerChatChatOwnerPostResponse as OwnerChatOut,
  GetMyProducerProducersMeGetResponse as OwnerProfile,
} from "@/lib/generated/api.zod";
import { languageOf } from "@/i18n/languages";

/** Questions to tap, by screen. The overview is where a new owner starts. */
const PROMPTS_BY_SECTION = /** @type {Record<string, string[]>} */ ({
  "/producer/dashboard": ["next_step", "fill", "add_products"],
  "/producer/dashboard/edit": ["fill", "add_products", "this_screen"],
});
const DEFAULT_PROMPTS = ["this_screen", "next_step", "fill"];

/**
 * @typedef {{ role: "user" | "assistant", content: string, draft?: any, products?: any[],
 *   action?: string, done?: string, photos?: import("@/lib/owner-photos").PhotoRow[],
 *   photosAdded?: number, change?: any, changeGen?: number, changeLine?: string }} OwnerMessage
 */

const NO_DRAFT = { words: "" };

/**
 * `ask`: a question to send once on open (an `owner_assistant.prompts` key).
 * `draft`: words typed elsewhere (the dashboard search), waiting in the field.
 * @param {{ messages: OwnerMessage[], setMessages: (fn: (m: OwnerMessage[]) => OwnerMessage[]) => void,
 *   section: string | null, onClose: () => void, onNewChat: () => void, ask?: string | null, draft?: { words: string },
 *   panelRef?: import("react").Ref<HTMLDivElement> }} props
 */
export default function OwnerAssistantPanel({ messages, setMessages, section, onClose, onNewChat, ask = null, draft = NO_DRAFT, panelRef }) {
  const t = useTranslations("owner_assistant");
  const locale = useLocale();
  const tNotice = useTranslations("privacy.collection_notice");
  const tPrivacyLink = useTranslations("auth.register.consumer.terms");
  const keyboard = useKeyboardRoom(true);
  const [input, setInput] = useState(draft.words);
  const [sending, setSending] = useState(false);
  // MEH-4013: what the wait line says — an answer, or photos being read.
  const [waitLine, setWaitLine] = useState({ key: "typing", count: 0 });
  const photoRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [error, setError] = useState("");
  const [profile, setProfile] = useState(/** @type {any} */ (null));
  const logRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const sendingRef = useRef(false);
  // Bumped by «שיחה חדשה»: an answer to the old conversation is dropped.
  const generation = useRef(0);

  // The panel may be open already when words arrive from the search (desktop).
  // Words she has typed here stay. Taken while rendering, when the draft
  // changes (React: «adjusting state when a prop changes»); the focus after.
  const [seenDraft, setSeenDraft] = useState(draft);
  if (draft !== seenDraft) {
    setSeenDraft(draft);
    if (draft.words) setInput((typed) => (typed.trim() ? typed : draft.words));
  }
  useEffect(() => {
    if (!draft.words) return;
    /** @type {HTMLElement | null} */ (document.querySelector('[data-testid="owner-assistant-input"]'))?.focus();
  }, [draft]);

  // MEH-4467: on a phone the panel covers the page, so Back closes it. From md
  // it sits beside the page, and Back stays the page's.
  useBackClosesBelow(768, true, onClose);
  const boxRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const dragHandle = useDragToClose({ panelRef: boxRef, onClose });
  // The opener needs the box too; one node, two refs.
  useImperativeHandle(panelRef, () => /** @type {HTMLDivElement} */ (boxRef.current), []);

  useEffect(() => {
    logRef.current?.scrollTo?.({ top: logRef.current.scrollHeight });
  }, [messages, sending]);

  useEffect(() => {
    /** @type {HTMLElement | null} */ (document.querySelector('[data-testid="owner-assistant-input"]'))?.focus();
  }, []);

  // The cards compare with and save onto her page, so it is read whenever an
  // open card is on screen and it is not loaded yet: after an answer, and
  // again when the panel is reopened (it unmounts on close). A failed read
  // leaves the answer in place; the card waits for the next try.
  const needsProfile = messages.some((m) => !m.done && (m.draft || m.products || m.action || m.photos));
  useEffect(() => {
    if (!needsProfile || profile) return undefined;
    let live = true;
    api.get("/producers/me").then((res) => {
      // The review compares with the raw row (locations, contact fields); a
      // shape the schema rejects is not shown at all.
      if (live && OwnerProfile.safeParse(res.data).success) setProfile(res.data);
    }).catch(() => { /* no profile: the cards compare with nothing; lib/api.js reported a 5xx */ });
    return () => { live = false; };
  }, [needsProfile, profile]);

  const send = async (/** @type {string} */ text, /** @type {string} */ source = "typed") => {
    const trimmed = text.trim();
    if (!trimmed || sendingRef.current) return;
    sendingRef.current = true;
    const gen = generation.current;
    trackEvent("owner_assistant_ask", { section, source });
    setError("");
    const history = [...messages, /** @type {OwnerMessage} */ ({ role: "user", content: trimmed })];
    setMessages(() => history);
    setInput("");
    setWaitLine({ key: "typing", count: 0 });
    setSending(true);
    try {
      const res = await api.post("/chat/owner", {
        messages: history.map(({ role, content }) => ({ role, content })),
        section,
        locale: languageOf(locale).closest,
      });
      const parsed = OwnerChatOut.safeParse(res.data);
      if (!parsed.success) throw new Error("shape");
      if (gen !== generation.current) return;
      const { reply, draft, products, action, unanswered, change } = parsed.data;
      if (draft || products?.length || action) {
        trackEvent("owner_assistant_card", { section, kind: draft ? "fields" : products?.length ? "products" : action });
      }
      if (unanswered) trackEvent("owner_assistant_unanswered", { section, topic: unanswered });
      if (change) trackEvent("owner_assistant_change", { section, tool: change.tool });
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: reply || t("fallback"),
        draft: draft || undefined,
        products: products?.length ? products : undefined,
        action: action || undefined,
        change: change || undefined,
        // MEH-2109: the chat this change belongs to, so her late answer to it
        // is dropped once a new chat has started.
        changeGen: change ? gen : undefined,
      }]);
    } catch (e) {
      if (gen === generation.current) setError(/** @type {any} */ (e)?.response?.status === 429 ? t("error_rate_limit") : t("error_generic"));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  // MEH-4013: photos from the camera button. Each is stored and named by the
  // server; the card opens with the rows, nothing is added until «הוספה».
  const attach = async (/** @type {FileList | null} */ list) => {
    const files = Array.from(list ?? []);
    if (photoRef.current) photoRef.current.value = "";
    if (files.length === 0 || sendingRef.current) return;
    sendingRef.current = true;
    const gen = generation.current;
    const count = Math.min(files.length, MAX_PHOTOS);
    trackEvent("owner_assistant_photo", { section, count });
    setError(files.length > MAX_PHOTOS ? t("photo.too_many", { max: MAX_PHOTOS }) : "");
    setMessages((prev) => [...prev, { role: "user", content: t("photo.sent", { count }) }]);
    setWaitLine({ key: "photo.reading", count });
    setSending(true);
    try {
      const stopped = () => gen !== generation.current;
      const reply = photoReply(await sendOwnerPhotos(files, languageOf(locale).closest, stopped));
      if (stopped()) return;
      if (reply.rows.length || reply.action) trackEvent("owner_assistant_card", { section, kind: reply.rows.length ? "photos" : reply.action });
      const extra = [
        reply.notUploaded ? t("photo.not_uploaded", { count: reply.notUploaded }) : "",
        reply.menuToo ? t("photo.menu") : "",
      ];
      setMessages((prev) => [...prev, {
        role: "assistant",
        content: [t(`photo.${reply.line}`, { count: reply.count }), ...extra].filter(Boolean).join(" "),
        photos: reply.rows.length ? reply.rows : undefined,
        action: reply.action,
      }]);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  // A question asked from outside the panel (the dashboard-home nudge).
  const asked = useRef(false);
  useEffect(() => {
    if (!ask || asked.current) return;
    asked.current = true;
    send(t(`prompts.${ask}`), ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, [ask]);

  const markDone = (/** @type {number} */ index, /** @type {string} */ kind) => {
    trackEvent("owner_assistant_saved", { section, kind });
    announceOwnerPageUpdated();
    // Photos stay open: she may add another one.
    if (kind === "photos") return;
    setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, done: kind } : m)));
  };
  // MEH-2109: her answer to a change the assistant prepared, kept in its message.
  // `gen` is the chat the message was written in (`changeGen`), not the one
  // running when her answer arrives.
  const settleChange = (/** @type {number} */ index, /** @type {{ ok: boolean, line: string }} */ result, /** @type {number} */ gen) => {
    // A new chat started while her answer was on its way: that message is gone.
    if (gen !== generation.current) return;
    trackEvent("owner_assistant_change_answer", { section, applied: result.ok });
    if (result.ok) announceOwnerPageUpdated();
    setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, change: undefined, changeLine: result.line } : m)));
  };
  const patchProfile = (/** @type {object} */ patch) => setProfile((p) => (p ? { ...p, ...patch } : p));
  // MEH-4013: the photo card's rows live in its message (kept across close).
  const setPhotos = (/** @type {number} */ index, /** @type {any[]} */ rows, /** @type {number} */ addedNow) =>
    setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, photos: rows, photosAdded: (m.photosAdded ?? 0) + addedNow } : m)));

  // A question she already asked is not offered again (persona run 26/11:
  // «מה הצעד הבא שלי?» kept coming back under its own answer).
  const askedTexts = new Set(messages.filter((m) => m.role === "user").map((m) => m.content));
  const prompts = (PROMPTS_BY_SECTION[section || ""] || DEFAULT_PROMPTS).filter((id) => !askedTexts.has(t(`prompts.${id}`)));

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-modal="false"
      aria-label={t("title")}
      data-testid="owner-assistant-panel"
      data-clarity-mask="true"
      style={keyboard?.panel}
      className={`${PHONE_SHEET} print:hidden fixed z-chat inset-x-0 bottom-0 md:inset-x-auto md:end-6 md:bottom-6 md:w-[400px] max-h-[85vh] md:max-h-[min(640px,85vh)] flex flex-col md:bg-surface-floating md:border md:border-border md:shadow-lg md:rounded-md overflow-hidden`}
    >
      <SheetHandle drag={dragHandle} testId="owner-assistant-handle" className="pt-3 pb-3" />
      <div className="bg-primary text-white px-4 py-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkle size={20} aria-hidden="true" className="shrink-0" />
          <span className="font-bold text-base truncate">{t("title")}</span>
        </div>
        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <IconButton label={t("new_chat")} onClick={() => { generation.current += 1; setError(""); onNewChat(); }}
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-primary-dark focus-ring" data-testid="owner-assistant-new-chat">
              <ArrowCounterClockwise size={20} aria-hidden="true" />
            </IconButton>
          )}
          <IconButton label={t("close")} onClick={onClose} className="-me-3 flex h-11 w-11 items-center justify-center rounded-full hover:bg-primary-dark focus-ring">
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <div ref={logRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3" role="log" aria-live="polite" aria-label={t("log_label")}>
        <Bubble from="assistant"><OwnerAssistantText text={t("opening")} onNavigate={onClose} /></Bubble>
        {messages.map((m, i) => (
          <div key={i} className="space-y-2">
            <Bubble from={m.role}>
              {m.role === "assistant" ? <OwnerAssistantText text={m.content} onNavigate={onClose} /> : m.content}
            </Bubble>
            <OwnerAssistantCard message={m} profile={profile} onDone={(kind) => markDone(i, kind)} onProfile={patchProfile}
              onPhotos={(rows, addedNow) => setPhotos(i, rows, addedNow)} />
            {m.change && <OwnerAssistantChangeCard change={m.change} onDone={(result) => settleChange(i, result, m.changeGen)} />}
            {m.changeLine && (
              <p className="text-xs text-fg-muted" data-testid="owner-assistant-change-line">{m.changeLine}</p>
            )}
            {m.done && (
              <p className="text-xs text-fg-muted" data-testid="owner-assistant-saved">{t(`done.${m.done}`)}</p>
            )}
          </div>
        ))}
        {sending && <p className="text-sm text-fg-muted" data-testid="owner-assistant-typing">{t(waitLine.key, { count: waitLine.count })}</p>}
        {error && <InlineMessage size="xs" variant="box" className="rounded-md px-3 py-2">{error}</InlineMessage>}
        {!sending && prompts.length > 0 && (
          <div className="flex flex-col gap-2 pt-1" data-testid="owner-assistant-prompts">
            {prompts.map((id) => (
              <Button key={id} variant="outlined" size="sm" className="justify-start text-start" onClick={() => send(t(`prompts.${id}`), id)}>
                {t(`prompts.${id}`)}
              </Button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); send(input); }}
        className="border-t border-border bg-surface px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pb-2 flex items-center gap-2"
      >
        <input ref={photoRef} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1}
          aria-hidden="true" data-testid="owner-assistant-photo-input" onChange={(e) => attach(e.target.files)} />
        <IconButton
          label={t("photo.attach")}
          onClick={() => photoRef.current?.click()}
          busy={sending}
          className="p-2 rounded-full text-primary hover:bg-primary/10 disabled:opacity-50 focus-ring"
          data-testid="owner-assistant-attach"
        >
          <Camera size={20} aria-hidden="true" />
        </IconButton>
        <div className="flex-1 min-w-0">
          <Input
            inline
            size="sm"
            aria-label={t("input_label")}
            placeholder={t("input_placeholder")}
            value={input}
            maxLength={CHAT_INPUT_MAX}
            disabled={sending}
            autoComplete="off"
            onChange={(e) => setInput(e.target.value)}
            data-testid="owner-assistant-input"
            className="w-full"
          />
        </div>
        <IconButton
          type="submit"
          label={t("send")}
          busy={sending} disabled={!input.trim()}
          className="bg-primary text-white p-2 rounded-full hover:bg-primary-dark disabled:opacity-50 focus-ring"
        >
          <PaperPlaneTilt size={16} weight="fill" aria-hidden="true" className="-scale-x-100" />
        </IconButton>
      </form>
      <CollectionNotice
        message={tNotice("owner_chat")}
        linkLabel={tPrivacyLink("privacy_link")}
        testId="owner-assistant-collection-notice"
        className="bg-surface px-3 pb-2"
      />
    </div>
  );
}

/** @param {{ from: "user" | "assistant", children: import("react").ReactNode }} props */
function Bubble({ from, children }) {
  return (
    <div className={`flex ${from === "user" ? "justify-start" : "justify-end"}`}>
      <div
        className={`max-w-[88%] px-3 py-2 rounded-md text-sm leading-relaxed whitespace-pre-line ${
          from === "user" ? "bg-primary text-white" : "bg-surface text-text border border-border"
        }`}
      >
        {children}
      </div>
    </div>
  );
}
