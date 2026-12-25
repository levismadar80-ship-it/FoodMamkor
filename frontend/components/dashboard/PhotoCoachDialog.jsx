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
 * Related:  app/[locale]/producer/dashboard/edit/cards/ImagesCard.jsx
 * History:  MEH-4817 (creation, 25/12/2026). Placement «inside the upload»
 *           chosen by Sapir; DoorDash and Wolt offer the same step.
 */

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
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
      className={`block aspect-[4/3] overflow-hidden rounded-md bg-background ${chosen ? "ring-2 ring-primary" : ""}`}
    >
      {/* A local blob: next/image has nothing to optimise. object-contain:
          the whole photo shows, so a cut bar is seen to be gone. */}
      {url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={alt} className="h-full w-full object-contain" />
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
 * @param {{ photo: CheckedPhoto, number: number, useImproved: boolean, onPick: (improved: boolean) => void }} props
 */
function PhotoRow({ photo, number, useImproved, onPick }) {
  const t = useTranslations("dashboard.producer.images.coach");
  const name = useId();
  const { file, improved, issues } = photo;
  const tip = issues.includes("blurry") ? "tip_blurry" : issues.includes("small") ? "tip_small" : null;
  return (
    <li className="border-t border-border-subtle py-4 first:border-t-0 first:pt-0" data-testid="photo-coach-row">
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
      {tip && <p className="mt-2 text-sm text-fg-muted">{t(tip)}</p>}
    </li>
  );
}

/**
 * @param {{
 *   photos: CheckedPhoto[],
 *   onUpload: (files: File[]) => void,
 *   onClose: () => void,
 * }} props `photos` is every photo she picked; the ones with no issue are not listed.
 */
export default function PhotoCoachDialog({ photos, onUpload, onClose }) {
  const t = useTranslations("dashboard.producer.images.coach");
  const titleId = useId();
  const [keepOriginal, setKeepOriginal] = useState(/** @type {Set<number>} */ (new Set()));

  const pick = (/** @type {number} */ index, /** @type {boolean} */ improved) =>
    setKeepOriginal((prev) => {
      const next = new Set(prev);
      if (improved) next.delete(index);
      else next.add(index);
      return next;
    });
  const upload = () => onUpload(photos.map((p, i) => (p.improved && !keepOriginal.has(i) ? p.improved : p.file)));

  return (
    <Dialog onClose={onClose} labelledBy={titleId} mobileSheet closeOnBackdrop={false} testId="photo-coach">
      <h2 id={titleId} className="text-lg font-semibold">
        {t("title", { count: photos.length })}
      </h2>
      {photos.some((p) => p.improved) && <p className="mt-1 text-sm text-fg-muted">{t("subtitle")}</p>}
      <ul className="mt-4">
        {photos.map((photo, i) =>
          photo.issues.length ? (
            <PhotoRow
              key={i}
              photo={photo}
              number={i + 1}
              useImproved={!keepOriginal.has(i)}
              onPick={(improved) => pick(i, improved)}
            />
          ) : null,
        )}
      </ul>
      <DialogFooter>
        <div className="flex gap-3">
          {/* Focus starts here, not on the first radio: a focus ring round the
              original read as «this one is picked». */}
          <Button onClick={upload} variant="primary" size="md" className="flex-1" data-autofocus>
            {t("upload", { count: photos.length })}
          </Button>
          <Button onClick={onClose} variant="secondary" size="md">
            {t("cancel")}
          </Button>
        </div>
      </DialogFooter>
    </Dialog>
  );
}
