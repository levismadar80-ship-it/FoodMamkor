// @ts-check
"use client";

/**
 * Module:   ImportEntry
 * Purpose:  The row at the top of business signup that opens the import
 *           opener (MEH-297): «כבר יש לכם אתר או תפריט?». The form stays where
 *           it is; a tap swaps in ImportOpener, «הרשמה רגילה» brings it back.
 * Does NOT: read anything (ImportOpener does).
 * History:  MEH-297 + MEH-3457 (21/12/2026).
 */

import { useTranslations } from "next-intl";
import { CaretLeft, Sparkle } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";

/** @param {{ onOpen: () => void }} props */
export default function ImportEntry({ onOpen }) {
  const t = useTranslations("auth.register.producer.import");
  return (
    <Pressable
      data-testid="import-entry"
      onClick={onOpen}
      className="mb-6 flex w-full items-center gap-3 rounded-md border border-primary/30 bg-green-50 px-4 py-3 text-start hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Sparkle size={24} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="flex-1">
        <span className="block font-medium text-text">{t("title")}</span>
        <span className="block text-sm text-fg-muted">{t("body")}</span>
      </span>
      {/* the caret points toward the end of the line: left in Hebrew, flipped in English */}
      <CaretLeft size={18} className="shrink-0 text-primary ltr:rotate-180" aria-hidden="true" />
    </Pressable>
  );
}
