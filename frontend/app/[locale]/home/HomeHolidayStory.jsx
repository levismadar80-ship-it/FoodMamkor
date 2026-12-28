// @ts-check
/**
 * Module:   HomeHolidayStory
 * Purpose:  The holiday's story on the home page, inside the seasonal section,
 *           after the holiday's businesses: a small cover photo, the eyebrow,
 *           the title and «לסיפור המלא», one link to /stories/<slug>
 *           (Sapir 13/12). No story → nothing renders.
 * Touches:  nothing. The section (HomeHolidayShelf.jsx) picks the story for
 *           the holiday (lib/stories.js storyForHoliday, through
 *           lib/use-active-holiday.js, so the server draws it too: MEH-4300).
 * Does NOT: list stories (there is no index page yet) or read the business —
 *           the story page does that.
 * History:  MEH-3994 (a card of its own: cover, heading, preview, about 450px
 *           tall on a phone) · MEH-4300 (drawn by the server too) · MEH-3080
 *           (11/12: one bare line) · Sapir 13/12 (a small photo and «לסיפור
 *           המלא» back, after the businesses, 96px tall instead of 450).
 */
"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { storyPath } from "@/lib/stories";

const THUMB_PX = 160;

/** @param {{ story?: import("@/lib/stories").Story | null }} props */
export default function HomeHolidayStory({ story = null }) {
  // A literal namespace, so the client-messages scan sees it (MEH-2233); the
  // story's own keys sit under `stories.items.<key>`.
  const tStories = useTranslations("stories");
  if (!story) return null;
  const base = story.namespace.slice("stories.".length);
  /** @param {string} key */
  const t = (key) => tStories(`${base}.${key}`);
  return (
    <Link
      href={storyPath(story)}
      data-testid="home-holiday-story"
      className="group mt-6 flex items-center gap-4 rounded-xl text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span className="relative block size-20 md:size-24 shrink-0 overflow-hidden rounded-lg">
        <Image
          src={optimizeCloudinary(story.coverImage, { width: THUMB_PX })}
          alt={t("cover_alt")}
          fill
          sizes="96px"
          className="object-cover"
        />
      </span>
      <span className="min-w-0">
        <span className="block font-medium text-xs text-accent">{t("eyebrow")}</span>
        <span className="block font-semibold text-body-md leading-snug">{t("title")}</span>
        <span className="mt-1 inline-flex items-center gap-1 min-h-touch font-semibold text-sm text-primary underline-offset-4 group-hover:text-primary-dark group-hover:underline group-focus-visible:underline">
          {tStories("read_more")}
          <ArrowLeft size={16} weight="bold" className="ltr:rotate-180" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
