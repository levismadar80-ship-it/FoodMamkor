// @ts-check
"use client";
/**
 * Module:   AdminReviewPhotos
 * Purpose:  The photos of one review on /admin/reviews (MEH-3034), each with
 *           «הסתרת התמונה» / «החזרת התמונה». Hiding one photo leaves the
 *           review and its other photos up.
 * Does NOT: hide the whole review (the row's own button, page.jsx), or delete
 *           a photo (no route does; the author removes her own by editing).
 * Related:  backend/app/routers/reviews.py (PUT /admin/review-photos/{id}/hide|unhide)
 * History:  MEH-3034 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { showErrorToast } from "@/lib/errors";
import ImageWithFallback from "@/components/ImageWithFallback";
import Button from "@/components/ui/Button";

const THUMB_PX = 72;

/** @param {{ photos?: { id: string, url: string, is_hidden: boolean }[] }} props */
export default function AdminReviewPhotos({ photos }) {
  const t = useTranslations("admin.reviews");
  const tError = useTranslations("error");
  const [rows, setRows] = useState(photos || []);
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  if (rows.length === 0) return null;

  const toggle = async (/** @type {{ id: string, is_hidden: boolean }} */ photo) => {
    setBusy(photo.id);
    try {
      // Two literal paths, so a reader (and unwired-route-guard) sees both.
      if (photo.is_hidden) await api.put(`/admin/review-photos/${photo.id}/unhide`);
      else await api.put(`/admin/review-photos/${photo.id}/hide`);
      setRows((prev) => prev.map((p) => (p.id === photo.id ? { ...p, is_hidden: !p.is_hidden } : p)));
    } catch (err) {
      showErrorToast(err, tError);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap gap-3" data-testid="admin-review-photos">
      {rows.map((p) => (
        <div key={p.id} className="flex flex-col items-center gap-1">
          <ImageWithFallback
            src={p.url}
            alt=""
            width={THUMB_PX}
            height={THUMB_PX}
            optimizeWidth={THUMB_PX * 2}
            className={`h-[72px] w-[72px] rounded-lg object-cover ${p.is_hidden ? "opacity-40" : ""}`}
          />
          <Button
            type="button"
            variant="outlined"
            size="sm"
            disabled={busy === p.id}
            onClick={() => toggle(p)}
            data-testid={p.is_hidden ? "admin-review-photo-unhide" : "admin-review-photo-hide"}
          >
            {t(p.is_hidden ? "photo_unhide" : "photo_hide")}
          </Button>
        </div>
      ))}
    </div>
  );
}
