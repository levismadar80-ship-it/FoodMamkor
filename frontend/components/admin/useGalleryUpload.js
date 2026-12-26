// @ts-check
"use client";
/**
 * Module:   useGalleryUpload
 * Purpose:  Uploads the admin's picked gallery photos one by one and keeps
 *           every photo that made it, even when a later one fails; a failure
 *           stays on screen (how many, and why) until the next upload.
 * Touches:  POST /upload/image (Cloudinary, through the API).
 * Does NOT: save the business — the photos join the form, and «שמרו שינויים»
 *           (ProducerForm) writes them. Does not own the upload limit
 *           (backend/app/routers/upload.py, MEH-3906).
 * Related:  components/admin/ProducerForm.jsx (the images section).
 * History:  MEH-3915 (creation: a 429 mid-batch dropped the photos that had
 *           already uploaded, and the only sign was a passing toast).
 */
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { errorMessage } from "@/lib/errors";
import { sendImages } from "@/lib/image-upload";

/**
 * @param {(url: string) => void} addImage  appends one uploaded URL to the form
 */
export default function useGalleryUpload(addImage) {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(/** @type {string | null} */ (null));
  // A synchronous lock: a second pick before the re-render must not start a
  // second loop over the same form.
  const running = useRef(false);

  /** @param {File[]} files */
  const upload = async (files) => {
    if (!files.length || running.current) return;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      // Added one by one, not after the loop: a later failure keeps these.
      const { failed, error } = await sendImages(files, addImage);
      const reason = error ? errorMessage(error, tError) : null;
      if (failed) {
        setFailure(
          t("producers.form.errors.images_failed", {
            failed,
            total: files.length,
            reason: reason ?? t("producers.form.errors.image_upload"),
          }),
        );
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { upload, busy, failure };
}
