// @ts-check
"use client";

import { useTranslations } from "next-intl";
import FeedPostCanvas from "@/components/producer/FeedPostCanvas";
import StoryDesignPicker from "@/components/producer/StoryDesignPicker";
import Card from "@/components/ui/Card";

/**
 * Module:   ShareKitSection
 * Purpose:  MEH-1428 "ערכת שיתוף" — the owner's ready posts: the 4:5 feed
 *           post (FeedPostCanvas) and her 1080×1920 story card
 *           in a design of its choice (StoryDesignPicker: StoryCardCanvas in
 *           `owner` mode, no Cloudinary upload). Since MEH-4467 it is the body of the
 *           «פוסטים מוכנים» tab on «שיתוף», so the tab is its title and the
 *           section carries only the one-line intro.
 * Data:     `profile` (GET /producers/me → ProducerOwnerOut), NOT the
 *           dashboard payload (GET /producers/me/dashboard), which returns
 *           only id/name/status/plan/availability — no `images`,
 *           `categories` or `slug`. The cards need all three.
 * Gate:     the caller renders it for an approved business only (the story
 *           card announces a live listing) and never for an organizer.
 * Does NOT: the review card or «הלינק בכל מקום» — since MEH-4467 they are on
 *           their own tabs of the share page («ביקורות», «קישור ו־QR»).
 * History:  MEH-3331 (LinkEverywhere, added here); MEH-3330 (the 4:5 feed
 *           post); MEH-1428 (creation, inside dashboard/page.js); MEH-2880 /
 *           MEH-2882 (moved to «כלים» → «שיתוף»); MEH-4467 (split into tabs).
 */
export default function ShareKitSection({ profile }) {
  const t = useTranslations("story.canvas.owner");

  return (
    <Card as="section" padding="lg"
      data-testid="share-kit-section"
      aria-label={t("section_title")}
    >
      <p className="text-sm text-fg-muted">{t("section_subtitle")}</p>
      {/* MEH-3330: the 4:5 feed post first — the format a feed shows largest. */}
      <FeedPostCanvas producer={profile} />
      <StoryDesignPicker producer={profile} />
    </Card>
  );
}
