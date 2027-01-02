// @ts-check
"use client";
/**
 * Module:   DisplaySettingsCard
 * Purpose:  Language and appearance in the settings. On a phone they left the
 *           signed-in account sheet for here (Sapir 02/01/2027); a guest, who
 *           has no settings page, still has them in the sheet.
 * Used by:  app/[locale]/settings/page.jsx (the profile tab, under the details)
 * Related:  components/LanguageToggle.jsx, components/ThemePicker.jsx
 * History:  MEH-4821 (creation)
 */
import { useTranslations } from "next-intl";
import LanguageToggle from "@/components/LanguageToggle";
import ThemePicker, { ThemeIcon } from "@/components/ThemePicker";
import Card from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";
import { TILE, TILE_GRID } from "@/components/ui/tile-look";

export default function DisplaySettingsCard() {
  const t = useTranslations("settings.common");
  return (
    <Card as="section" padding="xl" data-testid="display-settings">
      <SectionHeading size="tool">{t("display_heading")}</SectionHeading>
      <div className={`${TILE_GRID} mt-4`}>
        <LanguageToggle variant="tile" className={TILE} />
        <ThemePicker tile toggleClassName={TILE} icon={<ThemeIcon />} />
      </div>
    </Card>
  );
}
