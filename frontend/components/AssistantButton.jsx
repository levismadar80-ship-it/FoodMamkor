// @ts-check
"use client";
/**
 * Module:   AssistantButton
 * Purpose:  The one door to the AI assistant on a phone (MEH-4821, Sapir
 *           25/12): a round button beside the search, in the same place on
 *           every page, and a row with words for the search screen. The map
 *           and the favourites show the button on a computer too. On a
 *           business page it opens the assistant about that business.
 * Does NOT: draw the chat or call the API (ChatWidget.jsx); show on the owner
 *           dashboard or the admin (the dashboard has its own assistant in its
 *           tab row, components/owner-assistant/).
 * Related:  components/Header.jsx and app/[locale]/home/HomeHero.jsx (the
 *           button), components/HeroSearch.jsx (the row),
 *           components/AccountSheet.jsx (its own row markup).
 */

import { Sparkle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { openSiteChat } from "@/lib/business-chat";
import FloatingShadow, { FLOATING_ICON, FLOATING_PRESS } from "@/components/ui/FloatingShadow";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{ askBusiness?: (from: "header") => void, className?: string }} props
 * askBusiness: set on a business page, opens the chat about that business.
 */
export default function AssistantButton({ askBusiness, className = "" }) {
  const t = useTranslations("chat");
  const label = askBusiness ? t("business.find_ask") : t("launcher_open_label");
  return (
    <Pressable type="button" aria-haspopup="dialog" aria-label={label} title={label}
      data-replay-tap="" // a tap before React runs is kept (MEH-4467)
      // iOS does not focus a tapped button; the chat returns focus here on close.
      onClick={(event) => {
        event.currentTarget.focus();
        if (askBusiness) askBusiness("header");
        else openSiteChat("header");
      }}
      className={`group ${FLOATING_PRESS} relative grid size-touch shrink-0 place-items-center rounded-full border border-border bg-surface text-primary focus-ring max-md:border-0 max-md:text-fg-muted ${className}`}
      data-testid={askBusiness ? "header-business-assistant" : "header-assistant"}>
      <FloatingShadow />
      <Sparkle size={20} aria-hidden="true" className={FLOATING_ICON} />
    </Pressable>
  );
}

/**
 * The row with words, at every width: on a computer the search opens over the
 * page and its corner button, so the row is the way in from there (Sapir 26/12).
 * @param {{ onClick: () => void }} props
 */
export function AssistantRow({ onClick }) {
  const t = useTranslations("chat");
  return (
    <Pressable type="button" aria-haspopup="dialog" onClick={onClick} data-testid="search-ask-assistant"
      className="mt-4 flex w-full min-h-touch items-center gap-3 rounded-md border border-border bg-surface px-3 py-3 text-start focus-ring md:mx-3 md:mb-3 md:mt-3 md:w-[calc(100%-1.5rem)] md:hover:bg-background">
      <Sparkle size={20} aria-hidden="true" className="shrink-0 text-primary" />
      <span className="min-w-0">
        <span className="block text-base font-medium text-primary">{t("launcher_open_label")}</span>
        <span className="block text-sm text-fg-muted">{t("ask_row_hint")}</span>
      </span>
    </Pressable>
  );
}
