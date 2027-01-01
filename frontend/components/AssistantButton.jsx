// @ts-check
"use client";
/**
 * Module:   AssistantButton
 * Purpose:  The one door to the AI assistant (MEH-4821, Sapir 25/12; at every
 *           width since 29/12): a round button beside the search, in the same
 *           place on every page, and a row with words for the search screen and the account menu. On
 *           a business page it opens the assistant about that business, and on
 *           a page that declared its subject (an event, a guide…) about that.
 * Does NOT: draw the chat or call the API (ChatWidget.jsx); show on the owner
 *           dashboard or the admin (the dashboard has its own assistant in its
 *           tab row, components/owner-assistant/).
 * Related:  components/Header.jsx and app/[locale]/home/HomeHero.jsx (the
 *           button), components/HeroSearch.jsx and
 *           components/AccountSheet.jsx (the row).
 */

import { CaretLeft, Sparkle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { usePageSubject } from "@/lib/assistant-subject";
import { openSiteChat, openSubjectChat } from "@/lib/business-chat";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{ askBusiness?: (from: "header") => void, className?: string }} props
 * askBusiness: set on a business page, opens the chat about that business.
 */
export default function AssistantButton({ askBusiness, className = "" }) {
  const t = useTranslations("chat");
  // The name is the word on the button, so «press עוזרת» works by voice (WCAG
  // 2.5.3); the longer sentence describes it.
  const subject = usePageSubject();
  let label = t("launcher_open_label");
  if (askBusiness) label = t("business.find_ask");
  else if (subject) label = t("subject.ask_about", { name: subject.name });
  return (
    <FloatingShape as={Pressable} type="button" aria-haspopup="dialog" aria-label={t("launcher_word")} title={label}
      data-replay-tap="" // a tap before React runs is kept (MEH-4467)
      // iOS does not focus a tapped button; the chat returns focus here on close.
      onClick={(event) => {
        event.currentTarget.focus();
        if (askBusiness) askBusiness("header");
        else if (subject) openSubjectChat(subject, "header");
        else openSiteChat("header");
      }}
      className={`group flex size-touch shrink-0 items-center justify-center gap-1.5 border border-border bg-surface text-primary focus-ring max-md:border-0 max-md:text-fg-muted xl:w-auto xl:px-3.5 ${className}`}
      data-testid={askBusiness ? "header-business-assistant" : "header-assistant"}>
      <Sparkle size={20} aria-hidden="true" className={`max-md:size-[24px] ${FLOATING_ICON}`} />
      {/* A word where there is room: people missed AI buttons that were small
          or had no label (NN/g, site AI chatbots, 20/3/2026). */}
      <span className="hidden text-sm font-medium xl:inline">{t("launcher_word")}</span>
    </FloatingShape>
  );
}

const SEARCH_ROW =
  "mt-4 flex w-full min-h-touch items-center gap-3 rounded-md border border-border bg-surface px-3 py-3 text-start focus-ring md:mx-3 md:mb-3 md:mt-3 md:w-[calc(100%-1.5rem)] md:hover:bg-background";

/**
 * The row with words, at every width: on a computer the search opens over the
 * page and its header, so the row is the way in from there (Sapir 26/12).
 * The account menu gives its own row look (`className`); the words, the sparkle
 * and the arrow are one.
 * @param {{ onClick: () => void, testId?: string, className?: string }} props
 */
export function AssistantRow({ onClick, testId = "search-ask-assistant", className = SEARCH_ROW }) {
  const t = useTranslations("chat");
  return (
    <Pressable type="button" aria-haspopup="dialog" onClick={onClick} data-testid={testId}
      className={className}>
      <Sparkle size={20} aria-hidden="true" className="shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium text-primary">{t("launcher_open_label")}</span>
        <span className="block text-sm text-fg-muted">{t("ask_row_hint")}</span>
      </span>
      <CaretLeft size={18} aria-hidden="true" className="shrink-0 text-primary ltr:rotate-180" />
    </Pressable>
  );
}
