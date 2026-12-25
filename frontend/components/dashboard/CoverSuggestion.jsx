"use client";
// @ts-check
/**
 * Module:   CoverSuggestion
 * Purpose:  In the owner's «תמונות» card, suggests a gallery photo that will
 *           look better first (the card photo) than the one first today.
 * Touches:  localStorage (which suggestions she turned down), the R2 photo
 *           copies through rankGallery.
 * Does NOT: move a photo itself (ImagesCard.makeMain does, on her tap), score
 *           photos (lib/photo-rank.js) or show anything with fewer than two.
 * Related:  app/[locale]/producer/dashboard/edit/cards/ImagesCard.jsx;
 *           lib/photo-rank-browser.js.
 * History:  MEH-4818 (creation, 25/12/2026; placement and copy decided by a
 *           Fable reviewer on Sapir's word «מאשרת מה שתחליט»).
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { rankGallery } from "@/lib/photo-rank-browser";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { useStoredValue, notifyClientStore } from "@/lib/use-client-store";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";

const DISMISSED_KEY = "mehamakor:cover-suggest-dismissed";
// A turned-down pair stays turned down; the list is cut so it cannot grow forever.
const DISMISSED_MAX = 50;
const FLAWS = new Set(["small", "blurry", "dark", "bright", "bars", "graphic", "grey"]);

const readDismissed = () => window.localStorage.getItem(DISMISSED_KEY) || "[]";

/** @param {string} pair */
function rememberDismissed(pair) {
  try {
    const list = JSON.parse(readDismissed());
    const next = [pair, ...(Array.isArray(list) ? list : [])].slice(0, DISMISSED_MAX);
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
  } catch {
    /* storage off (private mode): the box still closes for this visit */
  }
  notifyClientStore();
}

/**
 * @param {{
 *   images: string[],
 *   onMove: (index: number) => void,
 *   rank?: (urls: string[]) => Promise<{ suggest: number, flaw: string } | null>,
 * }} props
 */
export default function CoverSuggestion({ images, onMove, rank = rankGallery }) {
  const t = useTranslations("dashboard.producer.images.cover");
  const key = images.join("\n");
  const [result, setResult] = useState(/** @type {{ key: string, suggest: number, flaw: string } | null} */ (null));
  const [closed, setClosed] = useState(/** @type {string | null} */ (null));
  const dismissedRaw = useStoredValue(readDismissed, "[]");

  useEffect(() => {
    if (images.length < 2) return undefined;
    let live = true;
    rank(images).then(
      (found) => live && found && setResult({ key, ...found }),
      () => {},
    );
    return () => {
      live = false;
    };
    // `key` stands for `images`: a new array with the same photos is not a new gallery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rank]);

  const pair = result && result.key === key ? `${images[0]}>${images[result.suggest]}` : null;
  const dismiss = useCallback(() => {
    if (!pair) return;
    setClosed(pair);
    rememberDismissed(pair);
  }, [pair]);

  if (!pair || !result || pair === closed || !FLAWS.has(result.flaw)) return null;
  if (dismissedRaw.includes(JSON.stringify(pair))) return null;

  return (
    <section
      data-testid="cover-suggestion"
      aria-labelledby="cover-suggestion-title"
      className="mt-4 flex gap-3 rounded-md border border-border bg-surface p-3"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={optimizeCloudinary(images[result.suggest], { aspectRatio: IMAGE_RATIOS.card, width: 320 })}
        alt=""
        className="h-20 w-[6.5rem] shrink-0 rounded-sm border border-border object-cover"
      />
      <div className="min-w-0">
        <h4 id="cover-suggestion-title" className="text-sm font-semibold text-fg">
          {t("title")}
        </h4>
        <p className="mt-1 text-sm text-fg-muted">
          {t(`reason.${result.flaw}`)} {t("ending")}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onMove(result.suggest)}>
            {t("accept")}
          </Button>
          <Button size="sm" variant="ghost" onClick={dismiss}>
            {t("keep")}
          </Button>
        </div>
      </div>
    </section>
  );
}

/**
 * Under each thumbnail of the owner's gallery: «תמונה ראשית» on the first,
 * a «הפיכה לתמונה ראשית» link on every other one (the admin grid's pattern,
 * components/admin/AdminPhotoGrid.jsx).
 *
 * @param {{ index: number, onMove: (index: number) => void, disabled?: boolean }} props
 */
export function MainPhotoMark({ index, onMove, disabled = false }) {
  const t = useTranslations("dashboard.producer.images.cover");
  if (index === 0) {
    return <span className="mt-1 block text-xs font-semibold text-primary">{t("main_label")}</span>;
  }
  return (
    <Pressable
      tapArea
      disabled={disabled}
      onClick={() => onMove(index)}
      className="mt-1 block text-start text-xs text-fg-muted underline underline-offset-2 hover:text-fg focus-ring"
    >
      {t("make_main")}
    </Pressable>
  );
}
