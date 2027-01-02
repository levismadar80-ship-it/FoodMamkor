// @ts-check
"use client";
/**
 * Module:   PhotoField
 * Purpose:  One photo on a form: a frame that shows where the photo will be,
 *           then the photo itself with "replace" and "remove" on it. Every
 *           owner and admin screen uses it, in the shape the photo has on the
 *           site: `cover` (a wide photo), `tile` (a square one, a document),
 *           `row` (a small square in a list of products),
 *           `round` (a face or a logo).
 * Does NOT: upload (lib/image-upload.js does, in the caller's `onPick`), hold
 *           the URL, show an error, or word anything: the caller passes its
 *           words, so a page sends only the messages it already sends.
 * Related:  components/ReviewPhotoPicker.jsx (a customer's row of photos);
 *           eslint-rules/design-system.mjs «no-html-file» stops a hand-written copy.
 * History:  MEH-4821 (creation: about 20 screens drew this by hand, in five
 *           looks, and four of them showed a keyboard user no focus ring).
 */
import { useId, useState } from "react";
import { Camera, ImageSquare, Trash } from "@phosphor-icons/react";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import { buttonLook } from "@/components/ui/button-look";
import IconButton from "@/components/ui/IconButton";
import Button from "@/components/ui/Button";
import { optimizeCloudinary } from "@/lib/cloudinary";

const RING = "focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2";

/** @typedef {(e: any) => void} OnPick the input's change event, or `{ target: { files } }` after a drop */

/** @param {{ onPick: OnPick, off: boolean, accept: string } & Record<string, any>} props */
function FileInput({ onPick, off, accept, ...input }) {
  return (
    // sr-only, not hidden: hidden takes the input out of the tab order (MEH-2033).
    // eslint-disable-next-line design-system/no-html-file -- the one owner of this field
    <input type="file" {...input} accept={accept} className="sr-only" onChange={onPick} disabled={off} />
  );
}

/**
 * The picker alone, for a place that adds a photo and shows it elsewhere.
 * @param {{ children: React.ReactNode, onPick: OnPick, busy?: boolean, disabled?: boolean,
 *   accept?: string, variant?: string, className?: string } & Record<string, any>} props
 *   accept: "image/*", or PERSON_PHOTO_ACCEPT where the server refuses a HEIC.
 *   The rest (id, data-testid, aria-*, multiple, required) goes on the input.
 */
export function PhotoPickButton({ children, onPick, busy = false, disabled = false, accept = "image/*", variant = "outlined", className = "", ...input }) {
  const off = busy || disabled;
  return (
    <label className={`${buttonLook(variant, "sm")} ${RING} ${off ? "opacity-60" : "cursor-pointer"} ${className}`}>
      <FileInput {...input} onPick={onPick} off={off} accept={accept} />
      {busy && <ButtonSpinner size={16} />}
      {/* a screen reader hears that the photo is on its way */}
      <span aria-live="polite">{children}</span>
    </label>
  );
}

const FRAME = {
  cover: "aspect-[16/9] w-full max-w-md rounded-lg",
  tile: "h-32 w-32 rounded-lg",
  row: "h-20 w-20 rounded-lg",
  round: "h-24 w-24 rounded-full",
};

/** @param {{ add: string, replace: string, busy: string }} words @param {boolean} busy @param {string | null | undefined} url */
function stateWords(words, busy, url) {
  if (busy) return words.busy;
  return url ? words.replace : words.add;
}

/** What an empty frame shows: a picture mark, or the spinner while it uploads.
 * @param {{ busy: boolean, cover: boolean }} props */
function EmptyFace({ busy, cover }) {
  if (busy) return <ButtonSpinner size={28} />;
  return (
    <span className={`grid place-items-center rounded-full bg-primary/10 ${cover ? "h-12 w-12" : "h-10 w-10"}`}>
      <ImageSquare size={cover ? 24 : 20} aria-hidden="true" />
    </span>
  );
}

/**
 * @param {{ url?: string | null, alt: string, onPick: OnPick, onRemove?: () => void,
 *   busy?: boolean, disabled?: boolean, accept?: string, shape?: "cover" | "tile" | "row" | "round",
 *   words: { add: string, replace: string, busy: string, remove?: string },
 *   contain?: boolean, raw?: boolean, onImageError?: () => void, previewTestId?: string, removeTestId?: string } & Record<string, any>} props
 *   alt: never empty: the photo appearing is how a screen reader learns the upload worked.
 *   contain: show the whole picture (a logo, a certificate), never cropped.
 *   raw: the file as it was uploaded, never resized (what an admin approves).
 */
export default function PhotoField({ url, alt, onPick, onRemove, busy = false, disabled = false, accept = "image/*", shape = "cover", words, contain = false, raw = false, onImageError, previewTestId, removeTestId, ...input }) {
  const [over, setOver] = useState(false);
  const ownId = useId();
  const id = input.id ?? ownId;
  const off = busy || disabled;
  const round = shape === "round";
  // The words stand beside a small frame, on a wide one they are inside it.
  const beside = round || shape === "row" || (Boolean(url) && shape === "tile");
  const text = stateWords(words, busy, url);
  const drop = (/** @type {React.DragEvent} */ e) => {
    e.preventDefault();
    setOver(false);
    if (!off && e.dataTransfer.files.length > 0) onPick({ target: { files: e.dataTransfer.files, value: "" } });
  };
  const field = <FileInput {...input} id={id} onPick={onPick} off={off} accept={accept} />;

  const frame = (
    <label
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={`group relative flex shrink-0 flex-col items-center justify-center gap-2 text-center text-sm font-medium text-primary ${FRAME[shape]} ${RING} ${off ? "" : "cursor-pointer"} ${
        url ? "border border-border bg-surface" : `border-[1.5px] border-dashed ${over ? "border-primary bg-primary/15" : "border-button-edge bg-surface hover:border-primary"}`
      }`}
    >
      {field}
      {url && (
        /* eslint-disable-next-line @next/next/no-img-element -- a form preview that Cloudinary already sized, or the local placeholder */
        <img src={raw ? url : optimizeCloudinary(url, { width: shape === "cover" ? 900 : 320 })} alt={alt} data-testid={previewTestId} onError={onImageError}
          className={`absolute inset-0 h-full w-full ${round ? "rounded-full" : "rounded-lg"} ${contain ? "object-contain" : "object-cover"}`} />
      )}
      {!url && <EmptyFace busy={busy} cover={shape === "cover"} />}
      {url && busy && <span className={`absolute inset-0 grid place-items-center bg-background/80 ${round ? "rounded-full" : "rounded-lg"}`}><ButtonSpinner size={28} /></span>}
      {beside && (
        <span aria-hidden="true" className="absolute -bottom-0.5 -end-0.5 grid h-8 w-8 place-items-center rounded-full bg-primary text-white ring-2 ring-background group-hover:bg-primary-dark">
          <Camera size={16} weight="bold" />
        </span>
      )}
      {!beside && <span aria-live="polite" className={url ? "absolute bottom-3 start-3 rounded-full bg-background px-4 py-2 text-text shadow-sm" : "px-2"}>{text}</span>}
    </label>
  );

  if (shape === "cover") {
    return (
      <div className="relative w-full max-w-md">
        {frame}
        {url && onRemove && !busy && (
          <IconButton label={words.remove ?? ""} onClick={onRemove} disabled={disabled} data-testid={removeTestId}
            className="absolute top-3 end-3 grid h-11 w-11 place-items-center rounded-full bg-background text-text shadow-sm">
            <Trash size={18} aria-hidden="true" />
          </IconButton>
        )}
      </div>
    );
  }
  return (
    // Wraps: with the phone's large text the frame alone is most of the screen.
    <div className="flex flex-wrap items-center gap-4">
      {frame}
      {beside && (
        <div className="flex flex-col items-start gap-1 text-sm">
          <label htmlFor={id} aria-live="polite" className={`inline-flex min-h-touch items-center font-medium text-text ${off ? "" : "cursor-pointer"}`}>{text}</label>
          {url && onRemove && !busy && (
            <Button variant="text" size="sm" className="-ms-3" onClick={onRemove} disabled={disabled} data-testid={removeTestId}>{words.remove}</Button>
          )}
        </div>
      )}
    </div>
  );
}
