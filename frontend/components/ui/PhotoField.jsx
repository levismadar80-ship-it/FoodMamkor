// @ts-check
"use client";
/**
 * Module:   ui/PhotoField
 * Purpose:  One photo in a form: a dashed box across the field to choose it,
 *           then the photo with «הסרת תמונה» beside it. One look for every form
 *           that takes a single photo (Sapir 28/12/2026, MEH-4467: the recipe
 *           form had a small box and an underlined link, the event form a wide
 *           box and an × link).
 * Does NOT: upload (lib/image-upload.js), hold the value, or draw the label.
 *           Several photos with an order: edit/cards/ImagesCard.jsx.
 * Related:  components/EventForm.jsx, components/RecipeForm.jsx.
 *
 * `label` is the photo's alt too: nothing announces a finished upload, so the
 * photo that appears is the success message (MEH-2031, MEH-2033).
 */
import { X } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import { optimizeCloudinary } from "@/lib/cloudinary";

/**
 * @param {{ src?: string | null, label?: string, hint: import("react").ReactNode, uploadingText: import("react").ReactNode, removeText?: import("react").ReactNode, uploading?: boolean, onPick: import("react").ChangeEventHandler<HTMLInputElement>, onRemove?: () => void, inputProps?: import("react").InputHTMLAttributes<HTMLInputElement> & { [data: `data-${string}`]: string | undefined }, removeTestId?: string }} props
 */
export default function PhotoField({ src, label, hint, uploadingText, removeText, uploading = false, onPick, onRemove, inputProps, removeTestId }) {
  if (src) {
    return (
      <div className="flex items-center gap-3">
        {/* A Cloudinary address, or the local placeholder when the upload service is off (upload.py). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={optimizeCloudinary(src, { width: 320 })} alt={label} className="h-24 w-24 rounded-sm border border-border object-cover" />
        <Pressable
          type="button"
          onClick={onRemove}
          data-testid={removeTestId}
          className="inline-flex min-h-touch items-center gap-1 text-sm text-danger-600 hover:underline md:min-h-8"
        >
          <X size={14} weight="bold" aria-hidden="true" />
          {removeText}
        </Pressable>
      </div>
    );
  }
  // sr-only, never hidden: a hidden input leaves the tab order (WCAG 2.1.1).
  return (
    <label className="flex cursor-pointer flex-col items-center justify-center rounded-sm border border-dashed border-border px-4 py-6 text-center text-sm text-fg-muted transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary hover:bg-green-50">
      <input type="file" accept="image/*" className="sr-only" disabled={uploading} onChange={onPick} {...inputProps} />
      <span>{uploading ? uploadingText : hint}</span>
    </label>
  );
}
