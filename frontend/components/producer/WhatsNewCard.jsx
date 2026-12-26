// @ts-check
"use client";

/**
 * Module:   WhatsNewCard
 * Purpose:  «חדש במהמקור» — the top-of-home card with the three newest updates,
 *           shown from a new release until the owner closes it or opens the
 *           archive (MEH-3200, placement א׳ chosen by Sapir 14/11).
 * Does NOT: decide what is unseen (hooks/useWhatsNew.js) or list old releases
 *           (dashboard/whats-new/page.js). The fixed row is WhatsNewRow.jsx.
 * History:  MEH-3200 (creation); 23/12/2026 (three updates with a title,
 *           the archive's top three; 1.5.49 filled the home with thirteen lines).
 */

import { useTranslations } from "next-intl";
import { X } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { useUnseenRelease } from "@/hooks/useWhatsNew";
import { TOP_UPDATES, updatesOf, visibleReleases } from "@/lib/whats-new";
import { UpdateBody } from "./WhatsNewUpdates";
import IconButton from "@/components/ui/IconButton";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

export const WHATS_NEW_HREF = "/producer/dashboard/whats-new";

export default function WhatsNewCard() {
  const t = useTranslations("dashboard.producer.whats_new");
  const { release, dismiss } = useUnseenRelease();
  if (!release) return null;
  return (
    <Card as="section" tone="highlight"
      data-testid="whats-new-card"
      aria-labelledby="whats-new-card-heading"
      className="mb-6"
    >
      <div className="flex items-start justify-between gap-3">
        <Heading level={2} size={4} id="whats-new-card-heading" className="pt-2">
          {t("card_title")}
        </Heading>
        <IconButton
          onClick={dismiss}
          label={t("card_close")}
          data-testid="whats-new-close"
          className="w-11 h-11 -me-2 -mt-1 inline-flex items-center justify-center rounded-full text-fg-muted hover:text-text focus-ring shrink-0"
        >
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      <ul className="mt-1 space-y-3">
        {updatesOf(visibleReleases()).slice(0, TOP_UPDATES).map((u) => (
          <li key={u.id}><UpdateBody id={u.id} level={3} /></li>
        ))}
      </ul>
      <Link
        href={WHATS_NEW_HREF}
        onClick={dismiss}
        data-testid="whats-new-all"
        className="min-h-touch inline-flex items-center mt-1 text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
      >
        {t("card_all")}
      </Link>
    </Card>
  );
}
