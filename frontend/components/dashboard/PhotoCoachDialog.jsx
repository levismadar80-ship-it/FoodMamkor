// @ts-check
"use client";

/**
 * Module:   PhotoCoachDialog
 * Purpose:  Before the owner's photos go up: each photo we could improve, before
 *           and after, and she picks which one goes up (the better one is
 *           picked to start with); each photo we could not (small,
 *           blurred) with one line on what to do. One button uploads them all.
 * Does NOT: check or change a photo (lib/photo-coach*.js), upload (the caller),
 *           or list photos with nothing to say about them — they just go up.
 * Related:  components/dashboard/edit/cards/ImagesCard.jsx
 * History:  MEH-4817 (creation, 25/12/2026). Placement «inside the upload»
 *           chosen by Sapir; DoorDash and Wolt offer the same step.
 */

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Heading from "@/components/ui/Heading";
import Dialog from "@/components/ui/Dialog";
import DialogFooter from "@/components/ui/DialogFooter";

/** @typedef {import("@/lib/photo-coach-browser").CheckedPhoto} CheckedPhoto */

/** Object URL of a file, released when the file changes or the window closes. */
function useFileUrl(/** @type {File | null} */ file) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return undefined;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/** @param {{ file: File, alt: string, chosen?: boolean }} props */
function Photo({ file, alt, chosen = false }) {
  const url = useFileUrl(file);
  return (
    <span
      className={`${surfaceLook("cream", "row", "none")} block aspect-[4/3] overflow-hidden ${chosen ? "ring-2 ring-primary" : ""}`}
    >
      {/* A local blob: next/image has nothing to optimise. object-contain:
          the whole photo shows, so a cut bar is seen to be gone. */}
      {url && (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob URL, nothing for next/image to optimise
        <img src={url} alt={alt} loading="lazy" decoding="async" className="h-full w-full object-contain" />
      )}
    </span>
  );
}

/** A photo that is itself the radio button: tapping the picture picks it.
 *  @param {{ file: File, label: string, name: string, chosen: boolean, onPick: () => void }} props */
function PhotoChoice({ file, label, name, chosen, onPick }) {
  return (
    <label className="block min-w-0 flex-1 cursor-pointer">
      <Photo file={file} alt="" chosen={chosen} />
      <span className="mt-2 flex items-center gap-2 text-sm">
        <input type="radio" name={name} checked={chosen} onChange={onPick} className="accent-primary" />
        {label}
      </span>
    </label>
  );
}

/** @param {CheckedPhoto["issues"]} issues */
function fixKey(issues) {
  const bars = issues.includes("bars");
  if (bars && issues.includes("light")) return "fixed_both";
  return bars ? "fixed_bars" : "fixed_light";
}

/**
 * @param {{ photo: CheckedPhoto, number: number, useImproved: boolean,
 *   onPick: (improved: boolean) => void, onDrop?: () => void }} props
 */
function PhotoRow({ photo, number, useImproved, onPick, onDrop }) {
  const t = useTranslations("dashboard.producer.images.coach");
  const tImages = useTranslations("dashboard.producer.images");
  const name = useId();
  const { file, improved, issues } = photo;
  const tip = issues.includes("blurry") ? "tip_blurry" : issues.includes("small") ? "tip_small" : null;
  return (
    <li className="border-t border-border-subtle py-4 first:border-t-0 first:pt-0" data-testid="photo-coach-row">
      {/* Before the choice, not under it: neither version fixes this. */}
      {tip && <p className="mb-3 text-sm text-fg-muted">{t(tip)}</p>}
      {improved ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">
            <span className="sr-only">{t("photo_n", { number })} </span>
            {t(fixKey(issues))}
          </legend>
          <div className="flex gap-3">
            <PhotoChoice file={file} label={t("before")} name={name} chosen={!useImproved} onPick={() => onPick(false)} />
            <PhotoChoice file={improved} label={t("after")} name={name} chosen={useImproved} onPick={() => onPick(true)} />
          </div>
        </fieldset>
      ) : (
        <div className="w-1/2">
          <Photo file={file} alt={t("photo_n", { number })} />
        </div>
      )}
      {tip && onDrop && (
        <Button onClick={onDrop} variant="text" size="sm" className="-ms-3 mt-2">
          {tImages("remove_aria")} <span className="sr-only">{number}</span>
        </Button>
      )}
    </li>
  );
}

/**
 * @param {{
 *   photos: CheckedPhoto[],
 *   onUpload: (files: File[]) => void,
 *   onClose: () => void,
 *   fallbackFocus?: () => HTMLElement | null,
 * }} props `photos` is every photo she picked; the ones with no issue are not listed.
 *   `fallbackFocus` is the control that chose the photos.
 */
export default function PhotoCoachDialog({ photos, onUpload, onClose, fallbackFocus }) {
  const t = useTranslations("dashboard.producer.images.coach");
  const tDashboard = useTranslations("dashboard.producer");
  const titleId = useId();
  const [keepOriginal, setKeepOriginal] = useState(/** @type {Set<number>} */ (new Set()));

  const [dropped, setDropped] = useState(/** @type {Set<number>} */ (new Set()));
  const count = photos.length - dropped.size;
  const pick = (/** @type {number} */ index, /** @type {boolean} */ improved) =>
    setKeepOriginal((prev) => {
      const next = new Set(prev);
      if (improved) next.delete(index);
      else next.add(index);
      return next;
    });
  const others = photos.filter((p) => !p.issues.length).length;
  const upload = () => onUpload(
      photos.flatMap((p, i) => (dropped.has(i) ? [] : [p.improved && !keepOriginal.has(i) ? p.improved : p.file])),
    );

  return (
    <Dialog onClose={onClose} labelledBy={titleId} fallbackFocus={fallbackFocus} mobileSheet closeOnBackdrop={false} testId="photo-coach">
      <Heading level={2} size={3} id={titleId}>
        {t("title", { count })}
      </Heading>
      {photos.some((p, i) => p.improved && !dropped.has(i)) && <p className="mt-1 text-sm text-fg-muted">{t("subtitle")}</p>}
      <ul className="mt-4">
        {photos.map((photo, i) =>
          photo.issues.length && !dropped.has(i) ? (
            <PhotoRow
              key={i}
              photo={photo}
              number={i + 1}
              useImproved={!keepOriginal.has(i)}
              onPick={(improved) => pick(i, improved)}
              onDrop={count > 1 ? () => setDropped((prev) => new Set(prev).add(i)) : undefined}
            />
          ) : null,
        )}
      </ul>
      {others > 0 && <p className="border-t border-border-subtle py-4 text-sm text-fg-muted">{t("others", { count: others })}</p>}
      <DialogFooter>
        <div className="flex flex-wrap gap-3">
          {/* Focus starts here, not on the first radio: a focus ring round the
              original read as «this one is picked». */}
          <Button onClick={upload} variant="primary" size="md" className="flex-1" data-autofocus>
            {t("upload", { count })}
          </Button>
          <Button onClick={onClose} variant="outlined" size="md">
            {tDashboard("manage_events.action_cancel")}
          </Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
}
