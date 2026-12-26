// @ts-check
"use client";

import { createContext, useContext, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { PaperPlaneTilt, Sparkle } from "@phosphor-icons/react";
import { CHAT_INPUT_MAX, openBusinessChat } from "@/lib/business-chat";
import { businessChatPrompts } from "@/lib/business-chat-prompts";
import { businessChatHandoff } from "@/lib/business-chat-handoff";
import { usePreviewMode } from "@/lib/preview-mode";
import IconButton from "@/components/ui/IconButton";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";

const BusinessChatDraftContext = createContext(
  /** @type {[string, (draft: string) => void] | null} */ (null),
);

/** @param {{ producerId: string, children: import("react").ReactNode }} props */
export function BusinessChatDraftProvider({ producerId, children }) {
  const [scope, setScope] = useState({ producerId, draft: "" });
  // One draft for both responsive placements, never carried to another business.
  if (scope.producerId !== producerId) setScope({ producerId, draft: "" });
  const draft = scope.producerId === producerId ? scope.draft : "";
  return (
    <BusinessChatDraftContext.Provider value={[draft, (next) => setScope({ producerId, draft: next })]}>
      {children}
    </BusinessChatDraftContext.Provider>
  );
}

/**
 * BusinessChatPrompt — the business page's way into the site chat (MEH-3489).
 *
 * Placement: right after «מוצרים» (Sapir 20/11), under «שאלות נפוצות» since
 * 07/12 (MEH-4410, BusinessQuestions). Amazon Rufus
 * (product page), Yelp Assistant (business page) and Google Maps «Ask about
 * this place» put the entry INSIDE the page, never as a second floating
 * button. The floating chat button stays off this page (MEH-1168: it covered
 * the contact card at 375), and the button is outlined so the page keeps one
 * green primary action, the contact button.
 *
 * Does NOT: hold chat state or call the API — it asks the ChatWidget that
 * ChatWidgetLazy mounts here (lib/business-chat.js) to open for this business.
 *
 * Shown only on a live, approved page: a preview (draft link, dashboard) or
 * a not-yet-approved page mounts no chat to open, and the server adds no
 * facts for a business that is not public (routers/chat.py).
 *
 * MEH-3505: the panel's suggested questions come from this page's data
 * (lib/business-chat-prompts.js), so they differ per business.
 *
 * Rendered by BusinessQuestions, right under «שאלות נפוצות» (MEH-4410), below
 * lg; at lg+ by ContactSidebar, under the contact card (Sapir 16/12, card:
 * on desktop the box sat 1.6 screens down next to an empty side column).
 *
 * @param {{ producer: any, signatureProduct?: any, className?: string }} props
 */
export default function BusinessChatPrompt({ producer, signatureProduct = null, className = "mt-8" }) {
  const t = useTranslations("chat.business");
  const preview = usePreviewMode();
  const { prompts, open } = useBusinessChatEntry(producer, signatureProduct);
  const sharedDraft = useContext(BusinessChatDraftContext);
  const localDraft = useState("");
  const [draft, setDraft] = sharedDraft ?? localDraft;
  // The box renders twice on the page (main column below lg, side column at
  // lg+, one hidden at each width), so its title id must differ per copy.
  const titleId = useId();
  if (!producer?.id || preview || producer.status !== "approved") return null;
  const name = producer.name || "";
  return (
    <Card
      as="section"
      data-testid="business-chat-prompt"
      aria-labelledby={titleId}
      className={`${className} print:hidden`}
    >
      {/* Sapir 20/11 «האם יבינו שזה עוזרת»: the sparkle is the AI mark people
          learned from Google (Gemini), Amazon (Rufus) and most design systems,
          and the title says in words that it is an AI (EU AI Act art. 50
          asks the same). MEH-4301 (Sapir 04/12 «כתוב פעמיים את אותו דבר»):
          that used to be a second line under the title, which repeated
          «עוזרת»; one line now, like «Ask Yelp Assistant». */}
      <div className="flex items-start gap-3">
        <span className="grid size-9 flex-shrink-0 place-items-center rounded-full bg-green-50 text-primary" aria-hidden="true">
          <Sparkle size={18} weight="fill" />
        </span>
        <Heading level={3} size={4} id={titleId} className="min-w-0 self-center">
          {t("page_title", { name })}
        </Heading>
      </div>
      {/* MEH-3505: the business's own questions on the page, like Google Maps'
          «Ask about this place» and Amazon's Rufus chips — a tap opens the
          panel with that question already sent. No generic lead line. */}
      {prompts.length > 0 && (
        <ul // Sapir 23/12: one sideways row on a phone (it took four lines there),
          // running to the box's edge so the next question peeks in. py-1: the
          // scroll box would cut the focus ring.
          className="relative mt-2 -mb-1 -mx-4 flex gap-2 overflow-x-auto px-4 py-1 scrollbar-hide lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0"
          data-testid="business-chat-questions">
          {prompts.map((p) => {
            const label = t(`prompts.${p.id}`, p.values);
            return (
              <li key={p.id} className="shrink-0 lg:shrink">
                <Pressable
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => open(label)}
                  className="inline-flex min-h-touch items-center whitespace-nowrap rounded-full border border-border bg-green-50 px-3.5 text-start text-sm lg:whitespace-normal text-primary transition focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {label}
                </Pressable>
              </li>
            );
          })}
        </ul>
      )}
      {/* MEH-3584 (Sapir 21/11 «נראה כאילו אני אמורה להקליד כאן וזה נפתח
          לצ'אט»): a field that LOOKS typeable must BE typeable. Like the
          «Ask Rufus» box on an Amazon product page: type here, send, and the
          panel opens with the question already sent. An empty send opens the
          panel, as the old button did. */}
      <form
        data-testid="business-chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          const question = draft.trim();
          setDraft("");
          open(question || undefined);
        }}
        className="mt-3 flex min-h-touch items-center gap-1 rounded-full border border-control bg-surface-card ps-4 transition focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
      >
        <input
          type="text"
          data-testid="business-chat-input"
          aria-label={t("page_other")}
          placeholder={t("page_other")}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={CHAT_INPUT_MAX}
          enterKeyHint="send"
          className="min-w-0 flex-1 -my-0.5 bg-transparent py-2.5 md:my-0 md:py-2 text-base text-text placeholder:text-muted focus:outline-none"
        />
        <IconButton
          type="submit"
          data-testid="business-chat-open"
          aria-haspopup="dialog"
          label={t("page_title", { name })}
          className="grid size-11 flex-shrink-0 place-items-center rounded-full text-primary focus-visible:ring-2 focus-visible:ring-primary"
        >
          <PaperPlaneTilt size={18} weight="fill" className="rtl:-scale-x-100" aria-hidden="true" />
        </IconButton>
      </form>
    </Card>
  );
}


// The header shortcut and the search fallback open the same scoped assistant.
export function useBusinessChatEntry(producer, signatureProduct) {
  const tWa = useTranslations("whatsapp.question_chips");
  const name = producer.name || "";
  const prompts = businessChatPrompts(producer, signatureProduct);
  const handoff = businessChatHandoff(producer, {
    greeting: (q) => tWa("greeting_template", { name, q }),
    sourceLine: tWa("source_line"),
  });
  return {
    prompts,
    open: (/** @type {string | undefined} */ ask = undefined, /** @type {"page" | "header" | "search"} */ from = "page") => openBusinessChat({ id: producer.id, name, prompts, ask, handoff }, from),
  };
}
