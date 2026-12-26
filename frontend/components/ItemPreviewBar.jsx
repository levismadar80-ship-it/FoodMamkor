// @ts-check
"use client";

/**
 * Module:   ItemPreviewBar
 * Purpose:  What the owner sees above her own event / workshop page in
 *           preview: the way back to her list, and the preview strip.
 * Does NOT: decide that this is a preview (lib/item-preview.js).
 * Related:  components/ui/PreviewBanner.jsx, components/dashboard/ItemPreviewLink.jsx
 * History:  MEH-4316 (creation, 26/12/2026).
 */

import { useTranslations } from "next-intl";
import BackLink from "@/components/ui/BackLink";
import PreviewBanner from "@/components/ui/PreviewBanner";

/** @param {{ kind: "events" | "experiences" }} props */
export default function ItemPreviewBar({ kind }) {
  const t = useTranslations("registration.preview");
  return (
    <div className="max-w-[1100px] mx-auto px-4 pt-4 pb-4">
      <BackLink href={`/producer/dashboard/${kind}`} label={t(`back_${kind}`)} />
      <PreviewBanner className="mt-2" data-testid="item-preview-banner">
        {t("banner")}
      </PreviewBanner>
    </div>
  );
}
