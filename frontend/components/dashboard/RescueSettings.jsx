// @ts-check
"use client";
/**
 * Module:   RescueSettings
 * Purpose:  The rows at the end of the surprise bags screen: what is usually
 *           in the bag, the weekly schedule, the printable till card and the
 *           guide. Things a business sets once, after today's work.
 * Does NOT: hold the labels of the schedule tool and the guide: the page reads
 *           them where they already live (business_features, join).
 * Related:  components/dashboard/RescueTab.jsx · app/[locale]/producer/dashboard/rescue/page.js
 * History:  MEH-4480 (creation; the till card link, MEH-2733, and the guide
 *           link, MEH-4316, came from the top of the page).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { BagAllergensField, BagItemsField, PickupNotePointer } from "@/components/dashboard/RescueBagContents";
import RescueDisclosure from "@/components/dashboard/RescueDisclosure";
import RescueNotice from "@/components/dashboard/RescueNotice";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import SmallTitle from "@/components/ui/SmallTitle";
import { Link as LocaleLink } from "@/i18n/navigation";
import { RESCUE_GUIDE_PATH } from "@/lib/tool-guides";
import RowList from "@/components/ui/RowList";

/** @param {{ href: string, title: string, sub?: string, testId: string, onLeave: () => void }} props */
function LinkRow({ href, title, sub, testId, onLeave }) {
  return (
    <li>
      <LocaleLink href={href} onClick={onLeave} data-testid={testId} className="flex min-h-[52px] items-center justify-between gap-3 px-4 py-2 focus-ring rounded-sm">
        <span className="min-w-0">
          <SmallTitle as="span" className="block">{title}</SmallTitle>
          {sub && <span className="block text-sm text-fg-muted">{sub}</span>}
        </span>
        <CaretLeft size={18} aria-hidden="true" className="shrink-0 text-primary ltr:rotate-180" />
      </LocaleLink>
    </li>
  );
}

/**
 * @param {{
 *   contents: import("./RescueBagContents").BagContents | null,
 *   savedItems: string,
 *   onSave: () => Promise<void>,
 *   onLeave: () => void,
 *   schedules: any[] | null,
 *   scheduleLabel: string,
 *   guideLabel: string,
 *   notice: import("./RescueNotice").Notice,
 * }} props contents: null hides the first row (the publish form shows it, or it was not read); savedItems: what buyers read now; onLeave: a link here leaves the screen
 */
export default function RescueSettings({ contents, savedItems, onSave, onLeave, schedules, scheduleLabel, guideLabel, notice }) {
  const t = useTranslations("rescue.dashboard");
  const tShared = useTranslations();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  };
  const withRoutine = (schedules ?? []).filter((r) => r.schedule).length;
  const scheduleSub = schedules === null ? undefined : withRoutine > 0 ? t("schedule_count", { count: withRoutine }) : t("schedule_none");
  return (
    <section data-testid="rescue-settings">
      <Heading level={2} size={3} className="mb-2">{tShared("account.menu.settings")}</Heading>
      <RowList edge="box">
        {contents && (
          <li>
            <RescueDisclosure title={t("items_title")} sub={savedItems || undefined} open={open} onToggle={() => setOpen((v) => !v)} testId="rescue-items-toggle" className="px-4 py-2">
              <div className="px-4 pb-4 pt-1 space-y-4" data-notice-scope="items">
                <BagItemsField contents={contents} />
                <BagAllergensField contents={contents} />
                <PickupNotePointer />
                <Button variant="outlined" busy={saving} onClick={save} data-testid="rescue-items-save">{t("items_save")}</Button>
                <RescueNotice notice={notice} at="items" />
              </div>
            </RescueDisclosure>
          </li>
        )}
        <LinkRow href="/producer/dashboard/rescue/schedule" title={scheduleLabel} sub={scheduleSub} testId="rescue-schedule-edit-link" onLeave={onLeave} />
        <LinkRow href="/producer/dashboard/rescue/counter-card" title={t("counter_card_link")} testId="rescue-counter-card-link" onLeave={onLeave} />
        <LinkRow href={RESCUE_GUIDE_PATH} title={guideLabel} testId="rescue-guide-link" onLeave={onLeave} />
      </RowList>
    </section>
  );
}
