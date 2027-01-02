"use client";
// @ts-check

/**
 * Module:   components/dashboard/edit/cards/ImagesCard
 * Purpose:  Owner-facing gallery images editor (upload, remove, the gallery cap of GALLERY_MAX,
 *           and which photo is the main one).
 * Does NOT: enforce the image cap: the schema's MAX_GALLERY_IMAGES on save does.
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below.
 *           MEH-4818 — choose the main (first) photo; a suggestion above the grid.
 *           MEH-4827 — reorder the gallery (GalleryOrder.jsx); the event
 *           `main_photo_changed`.
 *           MEH-4826 — what to photograph, by business type (PhotoIdeas.jsx).
 */

import { useState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Warning, X } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { sendImages } from "@/lib/image-upload";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import { ViewOnPageLink } from "@/components/dashboard/edit/cards/ViewOnPageLink";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";
import ToolGuideLink from "@/components/join/ToolGuideLink";
import { PHOTO_GUIDE_PATH } from "@/lib/owner-guides";
import { GALLERY_MAX } from "@/lib/business-text-limits";
import { useSeen } from "@/lib/use-seen";
import { checkPhotos } from "@/lib/photo-coach-browser";
import PhotoCoachDialog from "@/components/dashboard/PhotoCoachDialog";
import GalleryOrder from "@/components/dashboard/GalleryOrder";
import PhotoIdeas from "@/components/dashboard/PhotoIdeas";
import CoverSuggestion, { MainPhotoMark } from "@/components/dashboard/CoverSuggestion";
import { showToast, dismissToast } from "@/lib/toast";
import { UNDO_MS } from "@/lib/use-undo-delete";
import { trackEvent } from "@/lib/analytics";
import { uiNames } from "@/components/ui/UiNames";

// ============================================================
// Edit-tab chunk B: producer-facing gallery images editor.
// Mirrors ContactChannelsCard (card/save/dirty pattern) + the admin
// ProducerForm image grid (upload loop + remove + hover-grid, producer-self
// version). Multi-file upload via POST /upload/image; saves images[] via PUT
// /producers/me (backend runs Cloudinary cleanup for removed URLs). Upload
// errors are surfaced inline via detailToMessage (lib/errors.js).
// REUSES: components/admin/ProducerForm.jsx:219-243,630-662.
// ============================================================

// MEH-1352: the gallery cap surfaced in the UI. MEH-4229: one cap for every
// plan and for the admin (GALLERY_MAX = MAX_GALLERY_IMAGES, 20; the free-plan
// cap of 3 is gone). The server enforces it; length-cap-sync-guard.sh pins it.

// MEH-2911: statuses whose gallery may not be emptied. Mirrors
// `LAST_PHOTO_GUARDED_STATUSES` in backend/app/routers/producer_me.py, and
// tests/test_meh2911_last_photo_guard.py reads this declaration out of this
// file to red on drift — so keep the members a one-line list of double-quoted
// string literals, whatever container holds them.
const LAST_PHOTO_GUARDED_STATUSES = new Set(["approved", "inactive"]);

// MEH-4818: the «התמונה הראשית הוחלפה» toast, closed by any later change.
const MOVED_TOAST = "cover-moved";

// MEH-4827: with two photos «הפיכה לתמונה ראשית» is the whole job.
const REORDER_FROM = 3;

/**
 * MEH-4827: how often the main photo changes, and by which way. No business id.
 * @typedef {{ how: "suggestion" | "tap" | "reorder" | "undo" | "save", before: string[] }} PhotoMove
 * @param {PhotoMove | null} move null when the save was not about the order
 * @param {string[]} after
 */
function reportMainPhoto(move, after) {
  if (!move?.before.length || move.before[0] === after[0]) return;
  const { how, before } = move;
  trackEvent("main_photo_changed", { how, from_index: before.indexOf(after[0]), photo_count: after.length });
}

/** @param {string[]} one @param {string[]} two */
const sameOrder = (one, two) => one.length === two.length && one.every((url, i) => url === two[i]);

/** @param {string[]} one @param {string[]} two */
const samePhotos = (one, two) => [...one].sort().join("\n") === [...two].sort().join("\n");

/**
 * MEH-4827: «סידור התמונות», open or closed. Every move already sits in
 * `images`, so leaving the page warns like any unsaved change. «סיום» saves
 * only a new order of the photos that are stored; with an unsaved removal in
 * the list it just closes, and «שמירת תמונות» stays the one place that
 * deletes a photo. «ביטול» puts back the order the list opened with.
 *
 * @param {{ stored: string[], images: string[], dirty: boolean, setImages: (list: string[]) => void, saveImages: (list: string[], move: PhotoMove) => Promise<boolean> }} card
 */
function useGalleryOrder({ stored, images, dirty, setImages, saveImages }) {
  const [opened, setOpened] = useState(/** @type {string[] | null} */ (null));
  const entryRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const close = () => {
    setOpened(null);
    requestAnimationFrame(() => entryRef.current?.focus());
  };
  const finish = async () => {
    if (dirty && samePhotos(stored, images)) {
      if (!(await saveImages(images, { how: "reorder", before: stored }))) return;
    }
    close();
  };
  const cancel = () => {
    setImages(opened ?? images);
    close();
  };
  return { ordering: opened !== null, start: () => setOpened(images), finish, cancel, entryRef };
}

/** @param {{ count: number, buttonRef: import("react").Ref<HTMLButtonElement>, disabled: boolean, onOpen: () => void }} props */
function OrderEntry({ count, buttonRef, disabled, onOpen }) {
  const t = useTranslations("dashboard.producer.images.reorder");
  if (count < REORDER_FROM) return null;
  return (
    <Pressable
      ref={buttonRef}
      tapArea
      disabled={disabled}
      onClick={onOpen}
      className="mt-4 block text-sm font-semibold text-primary hover:underline focus-ring"
    >
      {t("open_cta")}
    </Pressable>
  );
}

/** @param {{ saved?: boolean, error: string | null }} props */
function SaveStatus({ saved = false, error }) {
  const t = useTranslations("dashboard.producer.images");
  // MEH-1099: text-error (ADR-026) — the drag-drop path made this error
  // display newly reachable; sibling text-red-600 sites in the other
  // cards stay for the MEH-1086 follow-up sweep.
  if (error) {
    return (
      <InlineMessage ref={revealOnMount} size="xs" className="mt-3 flex items-center gap-1.5">
        <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0" />
        {uiNames(error)}
      </InlineMessage>
    );
  }
  return saved ? (
    <InlineMessage tone="success" size="xs" className="mt-3" data-testid="images-saved">
      {t("saved")}
    </InlineMessage>
  ) : null;
}

/** @param {{ atCap: boolean, checking: boolean, uploading: boolean, several: boolean, dragOver: boolean }} zone */
function zoneKey({ atCap, checking, uploading, several, dragOver }) {
  if (atCap) return "zone_full";
  if (checking) return "coach.checking";
  if (uploading) return several ? "uploading_of" : "uploading";
  return dragOver ? "drop_here" : "add_cta";
}

/** @param {{ show: boolean }} props */
function LastPhotoNote({ show }) {
  const t = useTranslations("dashboard.producer.images");
  return show ? (
    <InlineMessage size="xs" className="mt-2 leading-snug" data-testid="images-last-photo-note">
      {t("last_photo")}
    </InlineMessage>
  ) : null;
}

// Exported for isolation tests (EditTabImagesCard.test.jsx) — see CategoriesCard.
export function ImagesCard({ profile, onSave, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.images");
  const seen = useSeen(profile); // MEH-3625
  const seed = profile?.images || [];
  const [images, setImages] = useState(seed);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState({ n: 0, total: 0 }); // which photo is on its way (MEH-4316)
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const pickerRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [dragOver, setDragOver] = useState(false);
  // MEH-4817: the picked photos, while she compares before and after.
  const [checking, setChecking] = useState(false);
  const [review, setReview] = useState(/** @type {import("@/lib/photo-coach-browser").CheckedPhoto[] | null} */ (null));
  // MEH-2911: whether the last-photo removal was refused. A boolean, not
  // an index: the note renders once, immediately after the thumbnail grid,
  // so it can only ever belong to the single remaining thumbnail — an index
  // would be dead data implying a per-cell placement the render does not do.
  // (An earlier revision stored the index and said so in a comment that a
  // reviewer read as a promise the code did not keep.)
  const [lastPhotoBlocked, setLastPhotoBlocked] = useState(false);

  // MEH-2911: a business that is live — or one click away from live — has a
  // public page that would go photoless, so it may not drop to zero photos.
  // A draft, pending or rejected business may still empty its gallery: the
  // submit gate and the approve gate are where that is caught for those.
  //
  // `inactive` is in the set because `toggle_producer_status` (admin.py)
  // moves a row back to `approved` without re-running the approval gates, so
  // pause → empty → un-pause would otherwise publish a photoless business.
  // Measured by MEH-2911's reviewer; the toggle's missing gate is MEH-2945.
  //
  // MUST match `LAST_PHOTO_GUARDED_STATUSES` in producer_me.py — two owners
  // for one fact, which is the smell workflow.md names, and neither can be
  // deleted (the pre-check has to run before any request; the backend has to
  // answer a client that skipped it). So it is enforced instead:
  // tests/test_meh2911_last_photo_guard.py reads this array out of this file
  // and reds if the two drift.
  const isGalleryLocked = LAST_PHOTO_GUARDED_STATUSES.has(profile?.status);

  // MEH-4229: the same cap on every plan. atCap disables the picker; the
  // server's 422 stays as the safety net.
  const atCap = images.length >= GALLERY_MAX;

  // Dirty when the list differs from the seeded set (order-sensitive). A new
  // main photo (MEH-4818) on a clean card saves at once; on a dirty card it
  // waits for «שמירה» with the rest.
  const dirty = !sameOrder(seed, images);
  // MEH-1100: lift to the page-level unsaved-changes aggregate.
  useEffect(() => {
    reportDirty("images", dirty);
    return () => reportDirty("images", false);
  }, [dirty, reportDirty]);

  // MEH-1099: shared upload path — the file input's onChange and the
  // dropzone's onDrop both feed here, so drag-drop reuses the exact
  // POST /upload/image + Cloudinary flow (no parallel mechanism).
  const uploadFiles = async (picked) => {
    // MEH-4229: a multi-pick past the cap uploads only what fits, so no photo
    // reaches Cloudinary just to be refused on save.
    const files = picked.slice(0, Math.max(0, GALLERY_MAX - images.length));
    if (!files.length) return;
    dismissToast(MOVED_TOAST); // MEH-4818: its «ביטול» would drop this upload
    setSaved(false);
    setErrorMsg(null);
    setUploading(true);
    // MEH-4817: a photo with something to fix or say opens the before/after
    // window; when no photo has, they go up as before, with no extra step.
    setChecking(true);
    const checked = await checkPhotos(files);
    setChecking(false);
    if (checked.some((p) => p.issues.length)) {
      setUploading(false);
      setReview(checked);
      return;
    }
    await sendFiles(files);
  };

  const sendFiles = async (/** @type {File[]} */ files) => {
    setReview(null);
    setUploading(true);
    try {
      // MEH-4467: one photo that fails keeps the ones that went up before and
      // after it (the same loop as the admin gallery).
      /** @type {string[]} */
      const uploaded = [];
      const { failed, error } = await sendImages(files, (url) => uploaded.push(url), (n) => setSending({ n, total: files.length }));
      const uploadMsg = failed ? detailToMessage(error?.response?.data?.detail) || t("upload_error") : null;
      if (!uploaded.length) {
        setErrorMsg(uploadMsg);
        return;
      }
      // The same file gets the same address back (MEH-4225): shown once.
      const next = [...images, ...uploaded.filter((u, i) => !images.includes(u) && uploaded.indexOf(u) === i)];
      // MEH-2911: the note told her to add a photo first; she has.
      setLastPhotoBlocked(false);
      setImages(next);
      // MEH-1236: kill the upload≠save trap. Uploading a photo used to feel like
      // saving, but images[] only persisted on an explicit Save click — so the
      // overview checklist ("חסרה תמונה") never updated and the photo looked
      // lost. Auto-persist the new list right after a successful upload (single
      // PUT) so the checklist reflects it with no manual save. Removals keep the
      // explicit Save intent below (a mis-click shouldn't wipe a photo silently).
      try {
        const payload = { images: next };
        seen.saved(payload, await api.put("/producers/me", seen.add(payload)));
        onSave({ images: next });
        // MEH-2926: no timeout here. The upload saved on its own, so the
        // button below is disabled (nothing dirty) and a 3 s «נשמר» inside a
        // grey button was missed. The line under the grid stays until the
        // next change.
        setSaved(!uploadMsg);
        setErrorMsg(uploadMsg);
      } catch (err) {
        // Uploaded to Cloudinary but the profile save failed — the photos stay
        // in the local list (now dirty), so the explicit Save button lets her
        // retry. Never silent: surface the save error.
        setErrorMsg(detailToMessage(err?.response?.data?.detail) || t("save_error"));
      }
    } catch (err) {
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || t("upload_error"));
    } finally {
      setUploading(false);
      setSending({ n: 0, total: 0 });
    }
  };

  const handleUpload = async (e) => {
    await uploadFiles(Array.from(e.target.files || []));
    e.target.value = "";
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (uploading) return;
    // Only image files — a dropped PDF/zip silently filters out, matching
    // the input's accept="image/*" gate on the click path.
    uploadFiles(
      Array.from(e.dataTransfer?.files || []).filter((f) =>
        f.type.startsWith("image/")
      )
    );
  };

  // Remove by index (not by URL value): if images[] ever holds a duplicate
  // URL (backend drift / bad prior save), a value-filter would drop every
  // copy at once. Index-based removal deletes exactly the clicked thumbnail.
  const removeImage = (index) => {
    // MEH-2911: refuse here as well as in the backend, so the owner is told
    // at the moment she clicks instead of after a save round-trip. The
    // backend 422 (producer_me.py::LAST_PHOTO_REMOVAL_MESSAGE) stays the
    // authority — a client that ignores this still cannot empty the gallery.
    if (isGalleryLocked && images.length === 1) {
      setSaved(false);
      setErrorMsg(null);
      setLastPhotoBlocked(true);
      return;
    }
    setSaved(false);
    setErrorMsg(null);
    setLastPhotoBlocked(false);
    dismissToast(MOVED_TOAST); // MEH-4818: its «ביטול» would restore this photo
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  // MEH-4818: `list` is what to store. handleSave passes the card's state;
  // makeMain passes the new order at once, as setImages has not landed yet.
  // Resolves true when the server took it.
  const saveImages = async (list, /** @type {PhotoMove | null} */ move = null) => {
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      const payload = { images: list };
      seen.saved(payload, await api.put("/producers/me", seen.add(payload)));
      onSave({ images: list });
      reportMainPhoto(move, list);
      setSaved(true); // MEH-2926: shown under the grid until the next change
      return true;
    } catch (err) {
      const raw = err?.response?.data?.detail;
      // MEH-2911: reachable when the business was approved in another tab
      // after this card loaded, so the client pre-check above did not know
      // to fire. Same message, same place — not the card-level error, which
      // is what Sapir ruled against.
      //
      // Matched on the CODE. Two earlier bugs here, both found by review:
      // the condition read `images.length === 1`, which is unsatisfiable
      // (the backend only refuses an EMPTY list, and this sends the same
      // `images` it then inspects — so the branch was dead and the refusal
      // fell through to the card-foot error); and it compared a Hebrew
      // sentence, which never matches on /en and would have shown an
      // English-locale owner the raw Hebrew.
      if (raw?.code === "last_photo_required") {
        setLastPhotoBlocked(true);
      } else {
        setErrorMsg(detailToMessage(raw) || t("save_error"));
      }
      return false;
    } finally {
      setSaving(false);
    }
  };
  const handleSave = () => {
    dismissToast(MOVED_TOAST);
    return saveImages(images, { how: "save", before: seed });
  };

  // MEH-4818: the first photo is the card photo and opens the gallery. On a
  // clean card, moving one there saves at once (no second «שמירה» for one
  // tap) and the toast offers the old order back, the way Google Photos and
  // Airbnb do. On a card with an unsaved removal it only reorders: saving
  // now would also save the removal, and the server deletes a removed photo
  // for good (review of PR #7784). The toast closes on any other change, so
  // its «ביטול» never writes back a list that is no longer the one on screen.
  const busy = saving || uploading;
  const gridRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const makeMain = async (index, /** @type {"tap" | "suggestion"} */ how = "tap") => {
    if (index <= 0 || index >= images.length || busy) return;
    const before = images;
    const next = [images[index], ...images.filter((_, i) => i !== index)];
    setImages(next);
    gridRef.current?.focus();
    if (dirty) return;
    if (!(await saveImages(next, { how, before }))) {
      setImages(before);
      return;
    }
    showToast.success(t("cover.moved"), {
      id: MOVED_TOAST,
      duration: UNDO_MS,
      action: {
        label: t("cover.undo"),
        onClick: () => {
          setImages(before);
          saveImages(before, { how: "undo", before: next });
        },
      },
    });
  };

  const { ordering, start, finish, cancel, entryRef } = useGalleryOrder({ stored: seed, images, dirty, setImages, saveImages });
  const openOrder = () => {
    dismissToast(MOVED_TOAST);
    setSaved(false);
    setErrorMsg(null);
    start();
  };
  const cancelOrder = () => {
    setErrorMsg(null);
    cancel();
  };

  if (ordering) {
    return (
      <div>
        <GalleryOrder images={images} onChange={setImages} onDone={finish} onCancel={cancelOrder} busy={busy} />
        <SaveStatus error={errorMsg} />
      </div>
    );
  }

  return (
    <div>
      {review && <PhotoCoachDialog photos={review} onUpload={sendFiles} onClose={() => setReview(null)} fallbackFocus={() => pickerRef.current} />}
      {/* MEH-1116: card chrome + heading moved to the EditAccordionCard header. */}
      <p className="text-xs text-fg-muted mb-4">{t("subtitle")}</p>
      {/* MEH-1306: back-link to the public gallery section. */}
      <ViewOnPageLink producerId={profile?.id} status={profile?.status} kind={profile?.kind} slug={profile?.slug} anchor="section-images" />

      {/* MEH-1352: show X/cap upfront; numeric span is dir="ltr" so the bidi
          algorithm can't flip "1/20" in the RTL sentence. */}
      <p className="text-xs text-fg-muted mb-2" data-testid="images-cap-counter">
        {t.rich("counter", {
          num: () => (
            <span dir="ltr" className="numeric">{`${images.length}/${GALLERY_MAX}`}</span>
          ),
        })}
      </p>

      <label
        data-testid="images-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          // Ignore leave events from moving over child nodes — only clear
          // the drop state when the cursor truly exits the zone.
          if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false);
        }}
        onDrop={atCap ? (e) => e.preventDefault() : handleDrop}
        className={`inline-flex items-center text-sm border border-dashed rounded-md px-4 py-3 transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary ${
          atCap
            ? "border-border text-fg-muted cursor-not-allowed"
            : dragOver
              ? "border-primary bg-green-50 cursor-pointer"
              : "border-border hover:bg-green-50 cursor-pointer"
        }`}
      >
        <input
          type="file"
          accept="image/*"
          multiple
          ref={pickerRef}
          className="sr-only"
          disabled={uploading || atCap}
          onChange={handleUpload}
        />
        {/* a screen reader hears which photo is on its way */}
        <span aria-live="polite">{t(zoneKey({ atCap, checking, uploading, several: sending.total > 1, dragOver }), sending)}</span>
      </label>

      {/* MEH-4826: ideas by business type below five photos, the photography
          tips (MEH-1099) from there on. */}
      <PhotoIdeas profile={profile} count={images.length} />
      {/* 29/11/2026: the tips end in the full guide — the tip at the point of
          upload, the guide one tap away (Wolt / DoorDash / Airbnb pattern;
          Sapir chose this placement). Refs MEH-3429. */}
      <ToolGuideLink href={PHOTO_GUIDE_PATH} label={t("guide_link")} testId="images-photo-guide-link" className="mt-1" />

      <OrderEntry count={images.length} buttonRef={entryRef} disabled={busy} onOpen={openOrder} />

      {images.length > 0 && (
        <div
          ref={gridRef}
          tabIndex={-1}
          aria-label={t("heading")}
          className="grid grid-cols-3 md:grid-cols-5 gap-3 mt-4 focus:outline-none"
        >
          {images.map((url, i) => (
            <div key={`${url}-${i}`} className="relative group">
              {/* raw img: producer/admin-submitted URLs reach this grid, and
                  optimizeCloudinary passes a non-Cloudinary URL through
                  unchanged (cloudinary.js:24). next/image THROWS on a src that
                  is neither absolute nor leading-slash (image-loader.ts:93) —
                  it does not degrade — so migrating here trades a broken
                  thumbnail for a crashed dashboard. Measured, see PR. */}
              {/* MEH-2033: the thumb appearing IS the upload success state
                  (no live region), so alt="" announced nothing. The section's
                  existing key is the plural heading — imperfect for one thumb,
                  but the card bans new i18n keys; the 1-based index suffix
                  distinguishes N thumbs without a new key (CI reviewer). */}
              {/* eslint-disable-next-line @next/next/no-img-element -- an owner's thumbnail Cloudinary already sized; next/image would resize it a second time */}
              <img
                src={optimizeCloudinary(url, { aspectRatio: IMAGE_RATIOS.card, width: 320 })}
                alt={`${t("heading")} ${i + 1}`}
                className="w-full h-24 object-cover rounded-sm border border-border"
              />
              <IconButton
                onClick={() => removeImage(i)}
                busy={uploading}
                className="absolute top-1 start-1 bg-error text-white rounded-full w-6 h-6 inline-flex items-center justify-center opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition"
                label={`${t("remove_aria")} ${i + 1}`}
              >
                <X size={14} weight="bold" aria-hidden="true" />
              </IconButton>
              <MainPhotoMark index={i} onMove={makeMain} disabled={busy} />
            </div>
          ))}
        </div>
      )}

      {/* MEH-2911: directly under the thumbnail whose remove was refused —
          not at the foot of the card next to `errorMsg` (Sapir's ruling).
          With one photo left the grid above is a single cell, so a sibling
          immediately after it reads as that cell's own message.

          OUTSIDE the `images.length > 0` gate on purpose. The save-path
          refusal (business approved in another tab after this card loaded)
          arrives with the local list already EMPTY, so a note nested in the
          grid would have rendered nowhere and the refusal would have fallen
          through to the card-foot error — the placement the ruling forbids.
          A reviewer found that; the earlier revision had it nested.

          Not `col-span-full`: no longer a grid child. At 375 this wraps to
          two lines, one at 1440 — read off the captures in qa-artifacts.

          No positional classes: it sits in flow, so it mirrors with the
          document and needs no logical property (rtl.md). */}
      <LastPhotoNote show={lastPhotoBlocked} />

      {/* MEH-4818: under the grid, so its late arrival never moves a thumbnail
          under a finger. Quiet while a save or an upload runs, and on a card
          with unsaved changes. */}
      <CoverSuggestion images={images} onMove={(index) => makeMain(index, "suggestion")} paused={busy || dirty} />

      <SaveStatus saved={saved} error={errorMsg} />

      <Button
        onClick={handleSave}
        disabled={saving || uploading || !dirty}
        variant="primary" size="sm" className="mt-4"
      >
        {/* MEH-2926: «נשמר» moved out of the (then disabled) button to the
            status line above, which announces itself (role="status"). */}
        {saving ? t("saving") : t("save_cta")}
      </Button>
    </div>
  );
}
