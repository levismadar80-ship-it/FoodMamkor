// @ts-check
"use client";

/**
 * Module:   PostStory
 * Purpose:  The Instagram story of one brand post on /admin/social-posts
 *           (MEH-4467, Sapir 29/12): drawn here, shown beside the approve
 *           button, and sent with the approval, so what goes up is what she saw.
 *           The design changes from one post day to the next, and «עיצוב אחר»
 *           draws the next one.
 * Does NOT: upload or publish (POST /admin/social-posts/{id}/approve stores
 *           it; services/social_publisher.py publishes it after the post), or
 *           draw a story with nobody to tag.
 * Related:  components/admin/tagged-story-draw.js (the drawing).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import AdminLoadError from "@/components/admin/AdminLoadError";
import Button from "@/components/ui/Button";
import ExternalLink from "@/components/ui/ExternalLink";
import { optimizeCloudinary } from "@/lib/cloudinary";

const JPEG_QUALITY = 0.92;
const PREVIEW = { width: 180, height: 320 };

const MS_PER_DAY = 86_400_000;

/** @typedef {{ status: "none" | "drawing" | "ready" | "failed", image: string | null, retry: () => void, next: () => void }} Story */

/** @param {any} row @returns {boolean} */
const canTag = (row) => Boolean(row.collaborator && row.producer_name);

/**
 * Draws the story of a post still waiting for approval.
 * none: there is no account to tag. failed: the photo or the drawing failed.
 * @param {any} row
 * @returns {Story}
 */
export function usePostStory(row) {
  const kicker = useTranslations("story")("canvas.kicker");
  const [done, setDone] = useState(/** @type {{ image: string | null } | null} */ (null));
  const [attempt, setAttempt] = useState(0);
  // The slot's day number, so two posts in a row get two designs.
  const [design, setDesign] = useState(() => Math.floor(Date.parse(row.scheduled_for) / MS_PER_DAY) || 0);
  const needed = canTag(row) && !row.approved_at;
  const categories = (row.producer_categories || []).join("\n");

  useEffect(() => {
    if (!needed) return undefined;
    let live = true;
    (async () => {
      let image = null;
      try {
        // Loaded only here: the drawing brings its fonts with it.
        const { drawTaggedStory } = await import("@/components/admin/tagged-story-draw");
        const canvas = document.createElement("canvas");
        const story = {
          photoUrl: row.image_url,
          name: row.producer_name,
          city: row.producer_city,
          categories: categories ? categories.split("\n") : [],
          vegan: row.producer_vegan,
          handle: row.collaborator,
          kicker,
        };
        const ok = await drawTaggedStory(canvas, story, design);
        if (ok) image = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
      } catch {
        // Shown as «failed», with a retry.
      }
      if (live) setDone({ image });
    })();
    return () => {
      live = false;
    };
  }, [needed, row.image_url, row.producer_name, row.producer_city, categories, row.producer_vegan, row.collaborator, kicker, attempt, design]);

  const retry = () => {
    setDone(null);
    setAttempt((n) => n + 1);
  };
  const next = () => {
    setDone(null);
    setDesign((n) => n + 1);
  };
  if (!needed) return { status: "none", image: null, retry, next };
  if (!done) return { status: "drawing", image: null, retry, next };
  return { status: done.image ? "ready" : "failed", image: done.image, retry, next };
}

/** @param {{ src: string, alt: string }} props */
function StoryImage({ src, alt }) {
  // eslint-disable-next-line @next/next/no-img-element -- admin preview of a picture drawn in this browser, or its saved copy
  return <img src={src} alt={alt} {...PREVIEW} className="rounded border border-border" data-testid="post-story-image" />;
}

/** The story of a queued post: the preview, or why there is none.
 * @param {{ row: any, story: Story }} props */
export default function PostStory({ row, story }) {
  const t = useTranslations("admin.social_posts.story");
  const alt = t("alt", { name: row.producer_name || "" });
  if (row.approved_at) {
    if (!row.story_image_url) return <p className="text-xs text-fg-muted">{t("approved_without")}</p>;
    return (
      <ExternalLink href={row.story_image_url} newTab className="inline-block">
        <StoryImage src={optimizeCloudinary(row.story_image_url, { width: 540 })} alt={alt} />
      </ExternalLink>
    );
  }
  if (story.status === "none") return <p className="text-xs text-fg-muted">{t("none")}</p>;
  if (story.status === "failed") {
    return <AdminLoadError testId="post-story-error" message={t("failed")} onRetry={story.retry} />;
  }
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs text-fg-muted">{t("title")}</figcaption>
      {story.image ? (
        <StoryImage src={story.image} alt={alt} />
      ) : (
        <div
          role="status"
          style={PREVIEW}
          className="flex items-center justify-center rounded border border-border bg-background text-xs text-fg-muted"
        >
          {t("drawing")}
        </div>
      )}
      <Button type="button" variant="outlined" size="sm" disabled={!story.image} onClick={story.next}>
        {t("other_design")}
      </Button>
    </figure>
  );
}
