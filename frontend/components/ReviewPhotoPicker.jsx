// @ts-check
"use client";
/**
 * Module:   ReviewPhotoPicker
 * Purpose:  Up to 3 photos on a form, as a row of tiles. The review form
 *           (MEH-3034, placement option ב) and the «הכינו לי אתר» request
 *           (MEH-4399, `kind` + `max` + `hint`), and a custom request's one photo:
 *           the chosen photos as 64px tiles, then a dashed «+ תמונה» tile in
 *           the same row, so the row keeps one height and the publish button
 *           never moves. The tile goes away at 3.
 * Does NOT: check or clean the file (POST /upload/review-photo does: magic
 *           bytes, metadata out, the AI check), or save the review
 *           (ReviewsSection sends `photo_urls` with it).
 * Related:  components/public/CustomRequestPhoto.jsx (uses it, kind "order"),
 *           backend/app/services/review_photos.py
 * History:  MEH-3034 (creation); MEH-4399 (kind, max and hint props, for
 *           the sample-page request — one picker, not a second copy);
 *           MEH-4837 (a review photo is never a HEIC);
 *           MEH-4821 (kind "order": the custom request had a copy of its own).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "@phosphor-icons/react";

import { humanCheck } from "@/lib/human-check";
import { sendImage, uploadErrorMessage } from "@/lib/image-upload";
import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import ImageWithFallback from "@/components/ImageWithFallback";
import InlineMessage from "@/components/ui/InlineMessage";
import IconButton from "@/components/ui/IconButton";
import ButtonSpinner from "@/components/ui/ButtonSpinner";

import serverConstants from "@/lib/server-constants.json";
import { uiNames } from "@/components/ui/UiNames";

// The server's cap (backend services/review_photos.py), read, never copied.
const MAX_REVIEW_PHOTOS = serverConstants.max_review_photos;
const TILE_PX = 64;
// MEH-4399: the places this picker sends to (routes: lib/image-upload.js).
const UPLOADERS = {
  review: (/** @type {File} */ file) => sendImage(file, "reviewPhoto"),
  order: (/** @type {File} */ file) => sendImage(file, "orderPhoto"),
  // MEH-4467: the sender has no account here, so the robot check stands in.
  request: async (/** @type {File} */ file, /** @type {Element | null} */ host) =>
    sendImage(file, "requestPhoto", ...(await humanCheck("request_photo", host))),
};

/**
 * @param {{ value: string[], onChange: (next: string[] | ((prev: string[]) => string[])) => void, onBusy?: (busy: boolean) => void, kind?: "review" | "order" | "request", max?: number, hint?: string, labelledBy?: string }} props
 *   kind / max: where it uploads (a review photo, a custom request's, or a sample-page request
 *   photo, POST /upload/request-photo) and that route's server cap.
 *   hint: the line under the tiles (default: the review form's; "" for none).
 *   labelledBy: id of the visible label the caller puts above the tiles.
 *   onChange: a state setter. An upload that ends adds to the list as it is
 *   THEN (an updater), so a photo removed while it uploaded stays removed.
 *   onBusy: the form holds «פרסום» while a photo is still uploading.
 */
export default function ReviewPhotoPicker({
  value,
  onChange,
  onBusy,
  kind = "review",
  max = MAX_REVIEW_PHOTOS,
  hint,
  labelledBy,
}) {
  const t = useTranslations("reviews");
  // Shared words already on the site (one key each, messages-hygiene).
  const tImg = useTranslations("sweep_tail.event_new");
  const tReq = useTranslations("producer.detail.custom_request");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  // The form can close (cancel) while a photo uploads; its URL is then dropped.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const setUploading = (/** @type {boolean} */ on) => {
    setBusy(on);
    onBusy?.(on);
  };

  const upload = async (/** @type {any} */ e) => {
    const file = e.target.files?.[0];
    const host = e.target.closest("[data-testid='review-photo-picker']");
    e.target.value = "";
    if (!file || value.length >= max) return;
    setUploading(true);
    setError(null);
    try {
      const url = await UPLOADERS[kind](file, host);
      if (!mounted.current) return;
      onChange((prev) => [...prev, url].slice(0, max));
    } catch (err) {
      if (!mounted.current) return;
      // The server's own words for «too large», «only images» and the AI
      // refusal; anything else is the generic «didn't upload».
      setError(uploadErrorMessage(err, { failed: tReq("photo_failed") }));
    } finally {
      if (mounted.current) setUploading(false);
      else onBusy?.(false);
    }
  };

  return (
    <div data-testid="review-photo-picker" role={labelledBy ? "group" : undefined} aria-labelledby={labelledBy}>
      <div className="flex flex-wrap gap-2">
        {value.map((url) => (
          <div key={url} className="relative" style={{ width: TILE_PX, height: TILE_PX }}>
            <ImageWithFallback
              src={url}
              alt=""
              width={TILE_PX}
              height={TILE_PX}
              optimizeWidth={TILE_PX * 2}
              className="h-16 w-16 rounded-lg object-cover"
            />
            <IconButton
              label={tImg("image_remove_aria")}
              onClick={() => onChange(value.filter((u) => u !== url))}
              className="absolute top-1 start-1 flex items-center justify-center h-6 w-6 min-h-0 min-w-0 rounded-full bg-background text-text ring-1 ring-border shadow-sm"
              data-testid="review-photo-remove"
            >
              <X size={12} weight="bold" aria-hidden="true" />
            </IconButton>
          </div>
        ))}
        {value.length < max && (
          <label
            className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border-[1.5px] border-dashed border-primary text-xs text-primary focus-within:ring-2 focus-within:ring-primary"
            aria-busy={busy || undefined}
            data-testid="review-photo-add"
          >
            {/* sr-only input inside a label, ring on focus-within. */}
            {busy ? <ButtonSpinner /> : <Plus size={20} aria-hidden="true" />}
            <span>{busy ? tImg("image_uploading") : t("photo_add")}</span>
            <input
              type="file"
              accept={kind === "request" ? "image/*" : PERSON_PHOTO_ACCEPT}
              className="sr-only"
              onChange={upload}
              disabled={busy}
              data-testid="review-photo-input"
            />
          </label>
        )}
      </div>
      {hint !== "" && <p className="mt-1 text-xs text-fg-muted">{hint ?? t("photo_hint")}</p>}
      {error && (
        <InlineMessage tone="error" className="mt-2">
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}
