// @ts-check
"use client";

/**
 * Module:   WhatsNewRow
 * Purpose:  The fixed «מה חדש במהמקור» row above «צריכים עזרה?» on the
 *           dashboard home — the permanent way into the release archive, with
 *           a dot while the newest release is unseen (MEH-3200, placement ג׳).
 * Does NOT: show release text (WhatsNewCard.jsx) or mark anything seen — the
 *           archive page does that when it opens; or draw a card: it is a
 *           row of the home's one closing list (MEH-4467).
 * History:  MEH-3200 (creation); MEH-3676 (logo before the title).
 */

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useUnseenRelease } from "@/hooks/useWhatsNew";
import { visibleReleases } from "@/lib/whats-new";
import { WHATS_NEW_HREF } from "./WhatsNewCard";
import SeedMark from "@/components/brand/SeedMark";
import SmallTitle from "@/components/ui/SmallTitle";

// UI scale 16 = inline with body text (DESIGN.md Icons).
const ROW_MARK_PX = 16;

export default function WhatsNewRow() {
  const t = useTranslations("dashboard.producer.whats_new");
  const { release } = useUnseenRelease();
  // Zero releases with anything to show → nothing to read, no row.
  if (visibleReleases().length === 0) return null;
  return (
    <div
      data-testid="whats-new-row"
      className="py-3 flex flex-wrap items-center gap-3"
    >
      <div className="flex-1 min-w-[min(9rem,100%)]">
        <SmallTitle id="whats-new-row-title" className="flex items-center gap-2">
          {/* MEH-3676: the logo leads the one row that speaks for מהמקור (Sapir 22/11, option ג׳). */}
          <SeedMark size={ROW_MARK_PX} className="shrink-0" />
          {t("row_title")}
          {release && (
            <span data-testid="whats-new-dot" className="w-2 h-2 rounded-full bg-primary inline-block shrink-0">
              <span className="sr-only">{" "}{t("row_unread")}</span>
            </span>
          )}
        </SmallTitle>
        <p className="text-sm text-fg-muted">{t("row_body")}</p>
      </div>
      <Link
        href={WHATS_NEW_HREF}
        data-testid="whats-new-row-cta"
        aria-describedby="whats-new-row-title"
        className="min-h-touch inline-flex items-center text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current shrink-0"
      >
        {t("row_cta")}
      </Link>
      {/* The ⋮ column of the row above (CommunityRow), kept empty so the links line up. */}
      <span className="hidden w-11 shrink-0 group-has-[[data-row-menu]]/more:block" aria-hidden="true" />
    </div>
  );
}
