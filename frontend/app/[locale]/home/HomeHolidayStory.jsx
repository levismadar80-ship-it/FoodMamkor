// @ts-check
/**
 * Module:   HomeHolidayStory
 * Purpose:  The home page's story card (MEH-3994): while a holiday is up and a
 *           published story is tied to it, one editorial card — cover, eyebrow,
 *           serif heading, one-line preview, «לסיפור המלא» — linking to
 *           /stories/<slug>. No story for the holiday → nothing renders.
 * Touches:  GET /holiday-mode (through useActiveHoliday).
 * Does NOT: list stories (there is no index page yet) or read the business —
 *           the story page does that.
 * Related:  lib/stories.js (storyForHoliday), lib/use-active-holiday.js,
 *           home/HomeCategoryGrid.jsx:65 (the eyebrow + rule pattern).
 * History:  MEH-3994 (creation) · MEH-3993, 05/12 (the server's holiday, so the
 *           card is in the first HTML instead of inserted after hydration).
 */
"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import SectionHeading from "@/components/ui/SectionHeading";
import useActiveHoliday from "@/lib/use-active-holiday";
import useInBrowser from "@/lib/use-in-browser";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { storyForHoliday, storyPath, STORIES } from "@/lib/stories";
import { israelToday } from "@/lib/israel-date";

const CARD_IMAGE_WIDTH = 900;

/**
 * @param {{ stories?: import("@/lib/stories").Story[], initialSeed?: import("@/lib/holiday-shelf-ssr").HolidaySeed | null }} props
 *   `stories` is for tests; the page passes nothing and reads the registry.
 *   `initialSeed` (MEH-3993, 05/12): the holiday the server decided for this page.
 */
export default function HomeHolidayStory({ stories = STORIES, initialSeed = null }) {
  const clientHoliday = useActiveHoliday();
  // MEH-3994: the holiday comes from the clock, and the server's clock (and
  // Israel day) can differ from the visitor's — render in the browser only,
  // so the server HTML and the hydration render agree (no React 418).
  // MEH-3993, 05/12: with the server's holiday both renders already agree, so the
  // card is drawn in the first HTML and never pushes the page after load.
  const inBrowser = useInBrowser();
  // After hydration a seed from an earlier Israel day (a cached page past
  // midnight) gives way to the browser's own holiday.
  const seedHolds = !!initialSeed && (!inBrowser || initialSeed.day === israelToday());
  const holiday = seedHolds ? initialSeed.holiday : clientHoliday;
  const story = storyForHoliday(holiday?.key, stories);
  if ((!initialSeed && !inBrowser) || !story) return null;
  return <StoryCard story={story} />;
}

/** @param {{ story: import("@/lib/stories").Story }} props */
function StoryCard({ story }) {
  // A literal namespace, so the client-messages scan sees it (MEH-2233); the
  // story's own keys sit under `stories.items.<key>`.
  const tStories = useTranslations("stories");
  const base = story.namespace.slice("stories.".length);
  /** @param {string} key */
  const t = (key) => tStories(`${base}.${key}`);
  return (
    <section className="max-w-7xl mx-auto px-4 pb-10" data-testid="home-holiday-story">
      <Link
        href={storyPath(story)}
        className="group grid gap-4 lg:grid-cols-2 lg:gap-8 lg:items-center text-text"
      >
        <div className="relative w-full h-[220px] lg:h-[320px] overflow-hidden rounded-xl">
          <Image
            src={optimizeCloudinary(story.coverImage, { width: CARD_IMAGE_WIDTH })}
            alt={t("cover_alt")}
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
        <div>
          <span className="flex items-center gap-3 font-medium text-2xs text-accent mb-1">
            {t("eyebrow")}
            <span className="inline-block w-8 h-px bg-accent" aria-hidden="true" />
          </span>
          <SectionHeading className="mb-2">{t("title")}</SectionHeading>
          <p className="text-fg-muted text-sm mb-2 max-w-prose">{t("preview")}</p>
          <span className="inline-flex items-center gap-1.5 min-h-touch font-semibold text-sm text-primary group-hover:underline">
            {tStories("read_more")}
            <ArrowLeft size={16} weight="bold" className="rtl:rotate-0 ltr:rotate-180" aria-hidden="true" />
          </span>
        </div>
      </Link>
    </section>
  );
}
