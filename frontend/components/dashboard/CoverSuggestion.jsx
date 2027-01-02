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
 * Related:  components/dashboard/edit/cards/ImagesCard.jsx;
 *           lib/photo-rank-browser.js.
 * History:  MEH-4818 (creation, 25/12/2026; placement and copy decided by a
 *           Fable reviewer on Sapir's word «מאשרת מה שתחליט»). Review: ranks
 *           only once the box's place is on screen (the edit page keeps closed
 *           cards mounted), stops when the gallery changes, and sits under the
 *           grid so its late arrival never moves a thumbnail under a finger.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { rankGallery } from "@/lib/photo-rank-browser";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import { useStoredValue, notifyClientStore } from "@/lib/use-client-store";
import ActionRow from "@/components/ui/ActionRow";
import { surfaceLook } from "@/components/ui/surface-look";
import Box from "@/components/ui/Box";
import Heading from "@/components/ui/Heading";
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
 *   paused?: boolean,
 *   rank?: (urls: string[], signal?: AbortSignal) => Promise<{ suggest: number, flaw: string } | null>,
 * }} props
 */
export default function CoverSuggestion({ images, onMove, paused = false, rank = rankGallery }) {
  const t = useTranslations("dashboard.producer.images.cover");
  const tPhoto = useTranslations("dashboard.producer.images.coach");
  const spot = useRef(/** @type {HTMLDivElement | null} */ (null));
  // A browser with no IntersectionObserver ranks at once, as before.
  const [seen, setSeen] = useState(() => typeof window !== "undefined" && !("IntersectionObserver" in window));

  useEffect(() => {
    const el = spot.current;
    if (seen || !el) return undefined;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      setSeen(true);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  const key = images.join("\n");
  const [result, setResult] = useState(/** @type {{ key: string, suggest: number, flaw: string } | null} */ (null));
  const [closed, setClosed] = useState(/** @type {string | null} */ (null));
  const dismissedRaw = useStoredValue(readDismissed, "[]");

  useEffect(() => {
    if (!seen || images.length < 2) return undefined;
    const stop = new AbortController();
    rank(images, stop.signal).then(
      (found) => !stop.signal.aborted && found && setResult({ key, ...found }),
      () => {},
    );
    return () => stop.abort();
    // `key` stands for `images`: a new array with the same photos is not a new gallery.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for images, a new array with the same photos
  }, [seen, key, rank]);

  const pair = result && result.key === key ? `${images[0]}>${images[result.suggest]}` : null;
  const dismiss = () => {
    if (!pair) return;
    setClosed(pair);
    rememberDismissed(pair);
  };

  const hide =
    paused || !pair || !result || pair === closed || !FLAWS.has(result.flaw) || dismissedRaw.includes(JSON.stringify(pair));
  if (hide || !result) return <div ref={spot} aria-hidden="true" />;

  return (
    <Box as="section" tone="white"
      ref={spot}
      data-testid="cover-suggestion"
      aria-labelledby="cover-suggestion-title"
      className="mt-4 flex gap-3 p-3"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a suggestion thumbnail Cloudinary already sized; next/image would resize it a second time */}
      <img
        src={optimizeCloudinary(images[result.suggest], { aspectRatio: IMAGE_RATIOS.card, width: 320 })}
        alt={tPhoto("photo_n", { number: result.suggest + 1 })}
        className={`${surfaceLook("line", "field")} h-20 w-[6.5rem] shrink-0 object-cover`}
      />
      <div className="min-w-0">
        <Heading level={3} size={5} id="cover-suggestion-title" className="text-fg">
          {t("title")}
        </Heading>
        <p className="mt-1 text-sm text-fg-muted">
          {t(`reason.${result.flaw}`)} {t("ending")}
        </p>
        <ActionRow className="mt-2">
          <Button size="sm" onClick={() => onMove(result.suggest)}>
            {t("accept")}
          </Button>
          <Button size="sm" variant="outlined" onClick={dismiss}>
            {t("keep")}
          </Button>
        </ActionRow>
      </div>
    </Box>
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
      aria-label={`${t("make_main")} ${index + 1}`}
      className="mt-1 block text-start text-xs text-fg-muted text-link hover:text-fg focus-ring"
    >
      {t("make_main")}
    </Pressable>
  );
}
