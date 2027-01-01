// @ts-check
"use client";

/**
 * Module:   GroupBuyMyNote
 * Purpose:  The note a member wrote to the business when she joined, back on
 *           the group's page, in the words of her order page. The business
 *           reads it beside the pickup code; here she sees that it was sent.
 * Does NOT: show it to anyone else — the server answers `user_commit.note`
 *           only to her.
 * Related:  GroupBuyMemberPanel.jsx (the only caller) ·
 *           app/[locale]/order/[id]/OrderMyDetails.jsx (the same line)
 * History:  MEH-4467 (creation). A file of its own: the route keeps one key of
 *           `order_status`, and RouteMessagesScope reads namespaces by file.
 */
import { useTranslations } from "next-intl";
import { isolate } from "@/lib/bidi";

/** @param {{ note: string }} props */
export default function GroupBuyMyNote({ note }) {
  const t = useTranslations("order_status");
  return (
    <p className="whitespace-pre-line text-center text-sm text-text [overflow-wrap:anywhere]" data-testid="group-buy-my-note">
      {t("my_note", { note: isolate(note) })}
    </p>
  );
}
