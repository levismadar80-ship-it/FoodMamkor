// @ts-check
"use client";
/**
 * Module:   image-upload
 * Purpose:  The one way the site uploads a photo. `sendImage` posts one file
 *           and gives back its URL; `useImageUpload` is that for a file input:
 *           busy while it goes up, one clear message when it fails, and the
 *           same photo can be picked again.
 * Touches:  POST /upload/* (Cloudinary, or our own bucket for people).
 * Does NOT: save the URL anywhere, or show the message: the caller holds the
 *           form and knows if it is a line under the field or a toast. Does not
 *           own the size cap (lib/upload-limits.js) or the shrinking of a big
 *           photo (lib/prepare-upload.js; lib/api.js runs it on every upload).
 * Related:  components/admin/useGalleryUpload.js and ImagesCard.jsx (several
 *           photos in one pick, `sendImages`), ReviewPhotoPicker.jsx (its form also waits),
 *           scripts/checks/one-owner-per-job.json (job `image-upload`).
 * History:  MEH-4467 (creation: 19 screens had their own copy).
 */
import { useState } from "react";
import api from "@/lib/api";
import { detailToMessage, formErrorMessage } from "@/lib/errors";
import { prepareUpload } from "@/lib/prepare-upload";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-limits";
import { useLatestRef } from "@/lib/use-latest-ref";

/** What the «wrong type» messages name. HEIC is refused here on purpose: most browsers can't show it back. */
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * Where a photo can go. Each path is written out, so the API contract check
 * and unwired-route-guard see the caller.
 */
const ROUTES = {
  image: (/** @type {FormData} */ fd) => api.post("/upload/image", fd),
  avatar: (/** @type {FormData} */ fd) => api.post("/upload/avatar", fd),
  kashrutCert: (/** @type {FormData} */ fd) => api.post("/upload/kashrut-cert", fd),
  ownerPhoto: (/** @type {FormData} */ fd) => api.post("/upload/owner-photo", fd),
  /** Admin: another business's owner photo. */
  ownerPhotoOf: (/** @type {FormData} */ fd, /** @type {any} */ producerId) => api.post(`/upload/owner-photo/${producerId}`, fd),
  productImage: (/** @type {FormData} */ fd, /** @type {any} */ productId) => api.post(`/upload/product-image/${productId}`, fd),
  reviewPhoto: (/** @type {FormData} */ fd) => api.post("/upload/review-photo", fd),
  /** Photos of people, kept in our own bucket (MEH-4839). */
  orderPhoto: (/** @type {FormData} */ fd) => api.post("/upload/person-photo/orders", fd),
  consentShot: (/** @type {FormData} */ fd) => api.post("/upload/person-photo/consent", fd),
  /** `config` is the robot check of lib/human-check.js: the sender has no account. */
  requestPhoto: (/** @type {FormData} */ fd, /** @type {any[]} */ ...config) => api.post("/upload/request-photo", fd, ...config),
};

/** @typedef {keyof typeof ROUTES} UploadTarget */

/**
 * One photo up; its URL back. Throws what the request threw, or an error when
 * the answer holds no URL, so a half answer never reaches a form.
 * @param {File} file @param {UploadTarget} [to] @param {any[]} args what the route needs besides the file
 * @returns {Promise<string>}
 */
export async function sendImage(file, to = "image", ...args) {
  const fd = new FormData();
  fd.append("file", file);
  const url = (await /** @type {any} */ (ROUTES[to])(fd, ...args))?.data?.url;
  if (typeof url !== "string" || !url) throw Object.assign(new Error("upload answered without a url"), { reason: "no-url" });
  return url;
}

/** Past this answer every remaining file would get the same one. */
const RATE_LIMITED = 429;

/**
 * Several photos up, one by one. Each URL is handed to `onEach` as soon as it
 * is up, so a later failure never takes back the photos that made it
 * (MEH-3915, MEH-4467).
 * @param {File[]} files @param {(url: string) => void} onEach
 * @param {(n: number) => void} [onStart] the number of the photo about to go up, from 1
 * @returns {Promise<{ failed: number, error: any }>} how many did not go up, and the first error that says why
 */
export async function sendImages(files, onEach, onStart = undefined) {
  let failed = 0;
  /** @type {any} */
  let error = null;
  for (let i = 0; i < files.length; i += 1) {
    onStart?.(i + 1);
    try {
      onEach(await sendImage(files[i]));
    } catch (err) {
      // An answer without a photo is not a reason to show: the general line.
      if (/** @type {any} */ (err)?.reason !== "no-url") error ??= err;
      if (/** @type {any} */ (err)?.response?.status === RATE_LIMITED) {
        failed += files.length - i;
        break;
      }
      failed += 1;
    }
  }
  return { failed, error };
}

/**
 * The same, for a form that has its own words for a wrong type or a photo that
 * is too large even after shrinking: those throw `{ reason }` before anything
 * is sent.
 * @param {File} picked @param {UploadTarget} [to] @param {any[]} args
 */
export async function sendCheckedImage(picked, to = "image", ...args) {
  const file = await prepareUpload(picked);
  if (!ALLOWED_TYPES.includes(file.type)) throw { reason: "type" };
  if (file.size > MAX_UPLOAD_BYTES) throw { reason: "size" };
  return sendImage(/** @type {File} */ (file), to, ...args);
}

/**
 * What to tell the person when an upload failed: our words for a photo we
 * refused, then the server's own, then the general line.
 * @param {any} err @param {{ failed: string, type?: string, size?: string, t?: (key: string, values?: any) => string }} words
 * @returns {string}
 */
export function uploadErrorMessage(err, words) {
  if (err?.reason === "type" && words.type) return words.type;
  if (err?.reason === "size" && words.size) return words.size;
  if (words.t) return formErrorMessage(err, words.t, words.failed); // also names a lost connection or a limit
  return detailToMessage(err?.response?.data?.detail) || words.failed;
}

/**
 * For a file input that takes one photo.
 *
 * @param {{
 *   to?: UploadTarget,
 *   arg?: any,
 *   words: { failed: string, type?: string, size?: string, t?: (key: string, values?: any) => string },
 *   onError: (message: string | null, stillOpen: () => boolean) => void,
 *   form?: unknown,
 * }} options
 *   words.type / words.size: given, the photo is checked before it is sent.
 *   onError: the message when it failed, and null when a new photo starts.
 *   form: which form the field belongs to now (a product's id), for a screen
 *   where the person can move to another form during an upload. The photo of
 *   the form that was left shows no wait in the new one, and onError's
 *   `stillOpen()` is false, so its error can be shown elsewhere.
 */
export default function useImageUpload({ to = "image", arg, words, onError, form }) {
  const [pending, setPending] = useState(/** @type {{ form: unknown }[]} */ ([]));
  const formNow = useLatestRef(form);

  /**
   * The input's onChange. `onUrl` gets the URL; the input stays busy until it
   * ends, so a form that saves at once shows one wait. A save that can fail
   * catches its own error, or it reads as a failed upload. `stillOpen()` says
   * if the form that sent the photo is the one on screen.
   * @param {{ target: any }} e @param {(url: string, stillOpen: () => boolean) => unknown} onUrl
   */
  const pick = async (e, onUrl) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same photo can be picked again
    if (!file) return;
    const mine = { form };
    const stillOpen = () => Object.is(formNow.current, form);
    onError(null, stillOpen);
    setPending((all) => [...all, mine]);
    try {
      await onUrl(await (words.type ? sendCheckedImage : sendImage)(file, to, ...(arg === undefined ? [] : [arg])), stillOpen);
    } catch (err) {
      onError(uploadErrorMessage(err, words), stillOpen);
    } finally {
      setPending((all) => all.filter((one) => one !== mine)); // another form's upload keeps its own wait
    }
  };

  return { uploading: pending.some((one) => Object.is(one.form, form)), pick };
}
