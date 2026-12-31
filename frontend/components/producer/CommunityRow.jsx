// @ts-check
"use client";

/**
 * Module:   CommunityRow
 * Purpose:  The fixed «קבוצת העדכונים לבתי עסק» row on the dashboard home,
 *           right above «מה חדש במהמקור»: a permanent way into the WhatsApp
 *           community for an approved business (Sapir 27/11, placement א׳).
 * Does NOT: draw a card: it is a row of the home's one closing list
 *           (page.js «dashboard-more-list», MEH-4467), or know the invite link or who may see it — GET
 *           /producers/me/dashboard sends `community_invite_url` only to an
 *           approved, non-organizer business, and only when the server has
 *           the link (producer_me.py _community_invite_url). No link → no row.
 * Hides:    the ⋮ «כבר הצטרפתי» (Sapir 23/12). WhatsApp never says who joined,
 *           so the owner does; saved with the dismissed hints, on every device.
 * Related:  WhatsNewRow.jsx (the row it sits above, same shape);
 *           backend/app/services/admin_producer_emails.py (the approval
 *           email, until now the link's only door, MEH-2134).
 */

import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";
import Link from "@/components/ui/Link";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import InlineMessage from "@/components/ui/InlineMessage";
import SmallTitle from "@/components/ui/SmallTitle";
import useDismissedHints from "@/hooks/useDismissedHints";

// UI scale 16 = inline with body text (DESIGN.md Icons), as WhatsNewRow.
const ROW_ICON_PX = 16;

/** The key it is hidden under (backend services/dismissed_hints.py COMMUNITY_HINT). */
const JOINED = "community:joined";

/** @param {{ inviteUrl?: string | null, producer?: any }} props */
export default function CommunityRow({ inviteUrl, producer = null }) {
  const t = useTranslations("dashboard.producer.community_row");
  const tSave = useTranslations("settings.profile");
  const dh = useDismissedHints(producer);
  if (!inviteUrl) return null;
  if (dh.isDismissed(JOINED)) {
    // The «ביטול» line shows only right after the tap; next visit, no row.
    if (dh.lastHidden !== JOINED) return null;
    return (
      <div className="pb-3">
        <DismissHintNotice text={t("hidden")} onUndo={dh.undo} testId="community-row-hidden" />
        {dh.failed && <InlineMessage data-testid="community-row-error">{tSave("save_error_fallback")}</InlineMessage>}
      </div>
    );
  }
  return (
    <div
      data-testid="community-row"
      className="py-3 flex flex-wrap items-center gap-3"
    >
      <div className="flex-1 min-w-0">
        <SmallTitle id="community-row-title" className="flex items-center gap-2">
          <WhatsappLogo size={ROW_ICON_PX} weight="fill" className="shrink-0 text-whatsapp" aria-hidden="true" />
          {t("title")}
        </SmallTitle>
        <p className="text-sm text-fg-muted">{t("body")}</p>
      </div>
      <Link
        href={inviteUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-testid="community-row-cta"
        aria-describedby="community-row-title"
        className="min-h-touch inline-flex items-center text-sm font-medium shrink-0"
      >
        {t("cta")}
      </Link>
      {/* data-row-menu: the list's other rows keep this column empty (page.js). */}
      <div data-row-menu="" className="shrink-0">
        <DismissHintMenu item={t("title")} label={t("joined")} onDismiss={() => dh.hide(JOINED)} testId="community-row-menu" />
      </div>
      {dh.failed && (
        <InlineMessage className="basis-full" data-testid="community-row-error">{tSave("save_error_fallback")}</InlineMessage>
      )}
    </div>
  );
}
