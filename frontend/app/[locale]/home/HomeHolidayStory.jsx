// @ts-check
/**
 * Module:   HomeHolidayStory
 * Purpose:  The holiday's story on the home page, as ONE line inside the
 *           seasonal section (MEH-3080, 11/12): the story's eyebrow and its
 *           title, linking to /stories/<slug>. No story → nothing renders.
 * Touches:  nothing. The section (HomeHolidayShelf.jsx) picks the story for
 *           the holiday (lib/stories.js storyForHoliday, through
 *           lib/use-active-holiday.js, so the server draws it too: MEH-4300).
 * Does NOT: list stories (there is no index page yet) or read the business —
 *           the story page does that.
 * History:  MEH-3994 (a card of its own: cover, heading, preview, about 450px
 *           tall on a phone) · MEH-4300 (drawn by the server too) · MEH-3080
 *           (11/12: one line in the one seasonal section; the cover and the
 *           preview stay on the story page).
 */
"use client";

import { useTranslations } from "next-intl";
import { ArrowLeft, BookOpenText } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { storyPath } from "@/lib/stories";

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
    <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm" data-testid="home-holiday-story">
      <BookOpenText size={18} className="text-accent shrink-0" aria-hidden="true" />
      <span className="font-medium text-accent">{t("eyebrow")}</span>
      <Link
        href={storyPath(story)}
        className="inline-flex items-center gap-1 min-h-touch font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {t("title")}
        <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
      </Link>
    </p>
  );
}
