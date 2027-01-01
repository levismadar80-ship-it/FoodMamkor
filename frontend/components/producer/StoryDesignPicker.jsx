// @ts-check
"use client";

/**
 * Module:   StoryDesignPicker
 * Purpose:  The owner's story on «שיתוף» → «פוסטים מוכנים» (MEH-4467, Sapir
 *           29/12: the business picks among the designs of our own story): a
 *           row of small pictures, and under it its story in the picked design,
 *           to share or download. A business with no photo keeps the first card.
 * Does NOT: draw (admin/tagged-story-draw.js; the first card, drawCard) or hold
 *           the buttons and the caption (StoryCardCanvas.jsx).
 * Related:  public/story-designs/ (the small pictures: a sample bakery's, so
 *           the row costs no drawing); ShareKitSection.jsx (its only user).
 */

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import StoryCardCanvas, { drawCard, storyPhotoSrc } from "@/components/StoryCardCanvas";
import { hasDoodles } from "@/components/admin/story-print/scene";
import PillChoice from "@/components/ui/PillChoice";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";
import { instagramHandle } from "@/lib/social-links";

/** In the order shown; the first is drawn when the screen opens. Keys of
 * STORY_DESIGN_AT (admin/tagged-story-draw.js). */
export const OWNER_DESIGNS = ["stripes", "sketch", "food", "gouache", "stamp", "landscape"];
const THUMB = { width: 72, height: 128 };

/** The name printed on the sign: the business's own, or ours when it has none.
 * @param {string | null | undefined} stored */
function printedHandle(stored) {
  const own = instagramHandle(stored);
  return /^[\w.]{1,30}$/.test(own) ? own : INSTAGRAM_HANDLE.slice(1);
}

/** The rule of the admin's story (_is_vegan, routers/admin_social_posts.py).
 * @param {any} producer */
function isVegan({ vegan_scope: scope, name, short_description: about }) {
  return scope === "all" || (scope === "unknown" && `${name} ${about || ""}`.includes("טבעונ"));
}

/** The names of its categories. @param {any} producer @returns {string[]} */
const foods = ({ categories }) => (categories || []).map((/** @type {{ name: string }} */ category) => category.name);

/** @param {{ producer: any }} props */
export default function StoryDesignPicker({ producer }) {
  const t = useTranslations("story.canvas.owner");
  const [picked, setPicked] = useState(OWNER_DESIGNS[0]);
  const photo = producer.images?.[0];
  const draw = useCallback(
    /** @param {HTMLCanvasElement} canvas @param {any} business */
    async (canvas, business) => {
      // On its own story the business speaks: not «בית עסק חדש», which is our line about it.
      const kicker = t("story_kicker");
      if (!photo) return drawCard(canvas, business, { kicker });
      // Loaded only when drawn: it brings its fonts with it.
      const { drawTaggedStory, STORY_DESIGN_AT } = await import("@/components/admin/tagged-story-draw");
      const story = {
        photoUrl: storyPhotoSrc(photo),
        name: business.name,
        city: business.city,
        categories: foods(business),
        vegan: isVegan(business),
        handle: printedHandle(business.instagram),
        kicker,
      };
      return drawTaggedStory(canvas, story, STORY_DESIGN_AT[picked]);
    },
    [picked, photo, t],
  );

  const doodles = hasDoodles({ categories: foods(producer), vegan: isVegan(producer) });
  const designs = OWNER_DESIGNS.filter((id) => id !== "sketch" || doodles);
  // Every design is built round a photo.
  const picker = photo && (
    <PillChoice
      label={t("designs_label")}
      layout="pictures"
      value={picked}
      onChange={setPicked}
      testId="story-designs"
      options={designs.map((id, i) => ({
        value: id,
        label: t("design_option", { number: i + 1 }),
        // eslint-disable-next-line @next/next/no-img-element -- a small static picture, already at its shown size
        icon: <img src={`/story-designs/${id}.webp`} alt="" {...THUMB} loading="lazy" className="block rounded-sm" />,
      }))}
    />
  );
  return <StoryCardCanvas producer={producer} mode="owner" draw={draw} picker={picker} />;
}
