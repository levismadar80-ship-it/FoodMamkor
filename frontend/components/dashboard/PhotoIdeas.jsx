"use client";
// @ts-check
/**
 * Module:   PhotoIdeas
 * Purpose:  The three short lines under the upload button in the owner's
 *           «תמונות» card: what to photograph for her kind of business while
 *           the gallery is thin, the general photo tips once it is not.
 * Does NOT: say a photo is missing (nothing here sees what is in a photo), or
 *           ask for a photo of the place: many businesses work from home.
 * Related:  lib/photo-ideas.js; components/dashboard/edit/cards/ImagesCard.jsx.
 * History:  MEH-4826 (creation, 25/12/2026; the tips list moved here as it was).
 */
import { useTranslations } from "next-intl";
import { PHOTO_IDEAS_UNTIL, photoIdeasGroup } from "@/lib/photo-ideas";
import Heading from "@/components/ui/Heading";
import { surfaceLook } from "@/components/ui/surface-look";

const IDEAS = ["first", "second", "third"];
// MEH-1099: photography tips — wording from Brand Hub 05-photography-style
// (imagery SoT, MEH-788) + the approved product-photography guide.
// DO NOT reword here — brand-book-precedes-code.
const TIPS = ["light", "real", "no_stock"];

/**
 * @param {{
 *   profile: Parameters<typeof photoIdeasGroup>[0],
 *   count: number,
 * }} props
 */
export default function PhotoIdeas({ profile, count }) {
  const t = useTranslations("dashboard.producer.images");
  const thin = count < PHOTO_IDEAS_UNTIL;
  const lines = thin
    ? IDEAS.map((key) => t(`ideas.${photoIdeasGroup(profile)}.${key}`))
    : TIPS.map((key) => t(`tips.${key}`));
  return (
    <div className="mt-3" data-testid={thin ? "photo-ideas" : "photo-tips"}>
      {thin && (
        <Heading level={3} size={5} id="photo-ideas-title" className="mb-1 text-fg">
          {t("ideas.title")}
        </Heading>
      )}
      <ul aria-labelledby={thin ? "photo-ideas-title" : undefined} className="space-y-1 text-xs text-fg-muted">
        {lines.map((line) => (
          <li key={line} className="flex items-start gap-1.5">
            <span aria-hidden="true" className={`${surfaceLook("solid", "round")} mt-[5px] w-1 h-1 shrink-0`} />
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}
