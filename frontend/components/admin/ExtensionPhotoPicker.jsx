// @ts-check
"use client";
/**
 * Module:   ExtensionPhotoPicker
 * Purpose:  On the admin «בית עסק חדש» form opened by the «הוסף למהמקור»
 *           extension: the photos it brought from Instagram / Maps, to tick
 *           and send to the gallery (at most 3, Sapir's gallery rule).
 * Touches:  POST /upload/image, through the form's own gallery uploader.
 * Does NOT: fetch the photos (extensions/add-to-mehamakor/background.js does,
 *           lib/extension-import.js askForPhotos receives them); save the
 *           business (the form's «צור עסק» does); put a product photo on a
 *           product (that is the edit page, after the business exists).
 * Related:  components/admin/ProducerForm.jsx (`galleryExtra`),
 *           components/admin/useGalleryUpload.js.
 * History:  MEH-4049 (creation).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import Checkbox from "@/components/ui/Checkbox";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { photoFile } from "@/lib/extension-import";

const MAX_PICK = 3;

/**
 * @param {{ photos: string[] | null, source: string,
 *   upload: (files: File[]) => Promise<void>, busy: boolean }} props
 *   photos — null while the extension has not answered; [] for none.
 */
export default function ExtensionPhotoPicker({ photos, source, upload, busy }) {
  const t = useTranslations("admin.producers.new.import");
  const [picked, setPicked] = useState(/** @type {number[]} */ ([]));
  const [added, setAdded] = useState(/** @type {number[]} */ ([]));
  const [broken, setBroken] = useState(false);

  if (photos === null) {
    return <InlineMessage tone="info" className="mt-3">{t("photos_waiting")}</InlineMessage>;
  }
  if (!photos.length) return null;

  /** @param {number} i */
  const toggle = (i) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  const add = async () => {
    const order = [...picked];
    /** @type {File[]} */
    let files;
    try {
      files = order.map((i) => photoFile(photos[i], `extension-${i + 1}.jpg`));
    } catch {
      setBroken(true);
      return;
    }
    await upload(files);
    setAdded((a) => [...a, ...order]);
    setPicked([]);
  };
  const room = MAX_PICK - added.length;

  return (
    <div className="mt-4 rounded-md border border-border p-4" data-testid="extension-photo-picker">
      <p className="text-sm font-medium">{t("photos_title", { source })}</p>
      <p className="text-xs text-muted mt-1">{t("photos_hint")}</p>
      <div className="grid grid-cols-3 md:grid-cols-5 gap-3 mt-3">
        {photos.map((src, i) => (
          <Checkbox
            key={i}
            className="flex flex-col items-stretch gap-1"
            checked={picked.includes(i) || added.includes(i)}
            disabled={busy || added.includes(i) || (!picked.includes(i) && picked.length >= room)}
            onChange={() => toggle(i)}
            aria-label={t("photos_pick", { n: i + 1 })}
          >
            {/* data: URL from the extension; next/image does not take one. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" className="w-full aspect-square object-cover rounded-sm border border-border" />
          </Checkbox>
        ))}
      </div>
      <Button type="button" variant="outlined" className="mt-3" disabled={!picked.length || busy} onClick={add}>
        {t("photos_add", { count: picked.length })}
      </Button>
      {broken && <InlineMessage className="mt-2">{t("photos_broken")}</InlineMessage>}
    </div>
  );
}
