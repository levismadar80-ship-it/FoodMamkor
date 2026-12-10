// @ts-check
"use client";
/**
 * Module:   ReviewPhotoPicker
 * Purpose:  Up to 3 photos on the review form (MEH-3034, placement option ב):
 *           the chosen photos as 64px tiles, then a dashed «+ תמונה» tile in
 *           the same row, so the row keeps one height and the publish button
 *           never moves. The tile goes away at 3.
 * Does NOT: check or clean the file (POST /upload/review-photo does: magic
 *           bytes, metadata out, the AI check), or save the review
 *           (ReviewsSection sends `photo_urls` with it).
 * Related:  components/public/CustomRequestPhoto.jsx (the same upload shape),
 *           backend/app/services/review_photos.py
 * History:  MEH-3034 (creation).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "@phosphor-icons/react";

import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import ImageWithFallback from "@/components/ImageWithFallback";
import InlineMessage from "@/components/ui/InlineMessage";
import IconButton from "@/components/ui/IconButton";
import ButtonSpinner from "@/components/ButtonSpinner";

import serverConstants from "@/lib/server-constants.json";

// The server's cap (backend services/review_photos.py), read, never copied.
const MAX_REVIEW_PHOTOS = serverConstants.max_review_photos;
const TILE_PX = 64;

/**
 * @param {{ value: string[], onChange: (next: string[] | ((prev: string[]) => string[])) => void, onBusy?: (busy: boolean) => void }} props
 *   onChange: a state setter. An upload that ends adds to the list as it is
 *   THEN (an updater), so a photo removed while it uploaded stays removed.
 *   onBusy: the form holds «פרסום» while a photo is still uploading.
 */
export default function ReviewPhotoPicker({ value, onChange, onBusy }) {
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
    e.target.value = "";
    if (!file || value.length >= MAX_REVIEW_PHOTOS) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.post("/upload/review-photo", fd);
      if (!mounted.current) return;
      onChange((prev) => [...prev, res.data.url].slice(0, MAX_REVIEW_PHOTOS));
    } catch (err) {
      if (!mounted.current) return;
      // The server's own words for «too large», «only images» and the AI
      // refusal; anything else is the generic «didn't upload».
      setError(
        detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) ||
          tReq("photo_failed"),
      );
    } finally {
      if (mounted.current) setUploading(false);
      else onBusy?.(false);
    }
  };

  return (
    <div data-testid="review-photo-picker">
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
              className="absolute -top-2 -start-2 h-6 w-6 min-h-0 min-w-0 rounded-full bg-background text-text ring-1 ring-border shadow-sm"
              data-testid="review-photo-remove"
            >
              <X size={12} weight="bold" aria-hidden="true" />
            </IconButton>
          </div>
        ))}
        {value.length < MAX_REVIEW_PHOTOS && (
          <label
            className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border-[1.5px] border-dashed border-primary text-xs text-primary focus-within:ring-2 focus-within:ring-primary"
            aria-busy={busy || undefined}
            data-testid="review-photo-add"
          >
            {/* REUSES: components/public/CustomRequestPhoto.jsx — sr-only input inside a label, ring on focus-within. */}
            {busy ? <ButtonSpinner /> : <Plus size={20} aria-hidden="true" />}
            <span>{busy ? tImg("image_uploading") : t("photo_add")}</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={upload}
              disabled={busy}
              data-testid="review-photo-input"
            />
          </label>
        )}
      </div>
      <p className="mt-1 text-xs text-fg-muted">{t("photo_hint")}</p>
      {error && (
        <InlineMessage tone="error" className="mt-2">
          {error}
        </InlineMessage>
      )}
    </div>
  );
}
