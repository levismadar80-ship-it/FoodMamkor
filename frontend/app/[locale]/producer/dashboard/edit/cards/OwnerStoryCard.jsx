"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/OwnerStoryCard
 * Purpose:  Owner story editor: bio text and owner photo.
 * Does NOT: apply the gallery freemium gate (owner photo has none).
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below.
 *           MEH-4467 — «הצעת ניסוח» under the bio (WritingHelp.jsx).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { OrganicHint } from "@/components/dashboard/ListingHints";
import { useState, useEffect, useId } from "react";
import { useTranslations } from "next-intl";
import { Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import { detailToMessage } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { MIN_ESTABLISHED_YEAR, currentIsraelYear } from "@/lib/established-year";
import Input from "@/components/ui/Input";
import CardSaveButton from "./CardSaveButton";
import InlineMessage from "@/components/ui/InlineMessage";
import Textarea from "@/components/ui/Textarea";
import WritingHelp from "@/components/dashboard/WritingHelp";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import SHARED from "@/lib/server-constants.json";
// The server's owner_bio cap (limits.py), generated: no copy to keep in sync.
import { OWNER_BIO_MAX } from "@/lib/business-text-limits";
import { useSeen } from "@/lib/use-seen";
import { uiNames } from "@/components/ui/UiNames";

// ============================================================
// MEH-1335 chunk 3: owner-story editor — the data source for the public
// owner card (OwnerCard, MEH-1334; bio/photo variants wake up on their own
// once these fields hold data). Bio persists via PUT /producers/me
// (owner_bio is in _PRODUCER_WRITABLE_FIELDS); the photo goes through the
// dedicated POST /upload/owner-photo which persists owner_photo_url
// atomically server-side (no follow-up PUT — and deliberately NO freemium
// gate, unlike the /upload/image gallery cap).
// REUSES: edit/cards.jsx DescriptionCard (save/dirty/counter contract) +
// ImagesCard uploadFiles (upload error surface via detailToMessage).
// ============================================================

// Exported for isolation tests (EditTabOwnerStoryCard.test.jsx) — see CategoriesCard.
export function OwnerStoryCard({ profile, onSave, reportDirty = () => {} }) {
  const t = useTranslations("dashboard.producer.owner_story");
  const seen = useSeen(profile); // MEH-3625
  const bioId = useId(); // MEH-3351: ties the visible label to its textarea
  const [bio, setBio] = useState(profile.owner_bio || "");
  const [savedBio, setSavedBio] = useState(profile.owner_bio || "");
  // MEH-1385 addendum (MEH-1392 F2): contact_name was public-read on OwnerCard
  // but admin-write only. Same OwnerCard surface → folded into this card. The
  // field is already in _PRODUCER_WRITABLE_FIELDS (producer_me.py), so it rides
  // the same explicit PUT as the bio.
  const [contactName, setContactName] = useState(profile.contact_name || "");
  const [savedContactName, setSavedContactName] = useState(profile.contact_name || "");
  // MEH-1541: self-reported founding year → the quiet "מאז {שנה}" masthead line.
  // Kept as a string in state (the native number input's value) and coerced to
  // int|null on save. Empty string clears the value.
  const [year, setYear] = useState(profile.established_year ?? "");
  const [savedYear, setSavedYear] = useState(profile.established_year ?? "");
  const [photoUrl, setPhotoUrl] = useState(profile.owner_photo_url || "");
  const [choosing, setChoosing] = useState(false); // a suggestion waits for a choice
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // Back to «שמירה» after 3 seconds, as on the other cards.
  useEffect(() => {
    if (!saved) return undefined;
    const id = setTimeout(() => setSaved(false), 3000);
    return () => clearTimeout(id);
  }, [saved]);
  const [error, setError] = useState("");

  const dirty =
    bio !== savedBio ||
    contactName !== savedContactName ||
    String(year) !== String(savedYear);
  useEffect(() => {
    reportDirty("ownerStory", dirty);
    return () => reportDirty("ownerStory", false);
  }, [dirty, reportDirty]);

  // The endpoint saves owner_photo_url itself (atomic, MEH-375 fixed-slot
  // overwrite) — success here needs no explicit Save click, mirroring the
  // ImagesCard MEH-1236 "upload≠save trap" fix.
  const { uploading, pick } = useImageUpload({ to: "ownerPhoto", words: { failed: t("upload_error") }, onError: (m) => setError(m ?? "") });
  const uploadPhoto = (e) =>
    pick(e, (url) => {
      setPhotoUrl(url);
      onSave({ owner_photo_url: url });
    });

  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    setError("");
    const owner_bio = bio.trim() || null;
    const contact_name = contactName.trim() || null;
    // MEH-1541: "" clears the year; otherwise send the integer. Range
    // (1800..current year) is enforced server-side (422 → surfaced below).
    const established_year =
      String(year).trim() === "" ? null : Number(year);
    try {
      const payload = { owner_bio, contact_name, established_year };
      seen.saved(payload, await api.put("/producers/me", seen.add(payload)));
      onSave({ owner_bio, contact_name, established_year });
      // Track (and show) the normalized value that was actually persisted —
      // storing the raw textarea value would leave a phantom-dirty gap when
      // the input carried trailing whitespace (PR review nit).
      // MEH-4467: a field she typed in while the save was on its way keeps
      // her text (and shows as unsaved).
      setBio((now) => (now === bio ? owner_bio ?? "" : now));
      setSavedBio(owner_bio ?? "");
      setContactName((now) => (now === contactName ? contact_name ?? "" : now));
      setSavedContactName(contact_name ?? "");
      setYear((now) => (now === year ? established_year ?? "" : now));
      setSavedYear(established_year ?? "");
      setSaved(true);
    } catch (err) {
      // MEH-1541: surface the Hebrew validation detail (e.g. "שנת ההקמה לא
      // תקינה") instead of the generic fallback.
      setError(detailToMessage(err?.response?.data?.detail) || t("error_save"));
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4">
      {/* Card chrome + heading live in the EditAccordionCard header (MEH-1116). */}
      <p className="text-xs text-fg-muted">{uiNames(t("intro"))}</p>

      {/* MEH-1385 addendum: contact person name — public on OwnerCard, was
          admin-only until now (MEH-1392 F2). Saved with the bio on one PUT. */}
      <Input
        type="text"
        label={t("contact_label")}
        value={contactName}
        {...serverTextLimit(SHARED.person_name_max)}
        onChange={(e) => {
          setContactName(e.target.value);
          setSaved(false);
        }}
        placeholder={t("contact_placeholder")}
        data-testid="owner-contact-name-input"
      />

      {/* MEH-1541: founding year (optional) → the quiet "מאז {שנה}" masthead
          line. Numeric field, dir="ltr" so the digits read in LTR order.
          MEH-1581: bounds derive from the shared helper (Israel-tz year),
          parity with the server validator (1800..israel_today().year). */}
      <Input
        type="number"
        label={t("year_label")}
        value={year}
        onChange={(e) => {
          setYear(e.target.value);
          setSaved(false);
        }}
        min={MIN_ESTABLISHED_YEAR}
        max={currentIsraelYear()}
        dir="ltr"
        inputMode="numeric"
        data-testid="owner-established-year-input"
      />

      {/* Photo — locked spec label (photo_label). Square face-gravity crop is
          server-side; the round preview mirrors the public OwnerCard avatar. */}
      <div className="space-y-1.5">
        <span className="text-sm font-medium block">{t("photo_label")}</span>
        <div className="flex items-center gap-3">
          {photoUrl ? (
            /* raw img: owner-uploaded photo preview; `photoUrl` may be the
               local /placeholder-image.png fallback (upload.py:115), not a
               Cloudinary URL. Authenticated dashboard chrome, 64px. */
            /* eslint-disable-next-line @next/next/no-img-element -- an owner's photo preview Cloudinary already sized; next/image would resize it a second time */
            <img
              src={optimizeCloudinary(photoUrl, { width: 320 })}
              alt={t("photo_label")}
              className="w-16 h-16 rounded-full object-cover border border-border"
            />
          ) : (
            <span className="w-16 h-16 rounded-full bg-primary/10 border border-border" aria-hidden="true" />
          )}
          <label className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:text-primary-dark cursor-pointer transition">
            <input
              type="file"
              accept={PERSON_PHOTO_ACCEPT}
              className="sr-only"
              onChange={uploadPhoto}
              disabled={uploading}
              data-testid="owner-photo-input"
            />
            <span aria-live="polite">
              {uploading ? t("uploading") : photoUrl ? t("photo_replace_cta") : t("photo_cta")}
            </span>
          </label>
        </div>
      </div>

      {/* Bio — locked spec label (bio_label) + 300 counter. */}
      <div className="space-y-1.5">
        <div className="flex items-baseline gap-2">
          <label htmlFor={bioId} className="text-sm font-medium">{t("bio_label")}</label>
          <span className="text-xs text-fg-muted">{t("bio_where")}</span>
        </div>
        <Textarea
          tone="tinted"
          value={bio}
          onChange={(e) => { setBio(e.target.value.slice(0, OWNER_BIO_MAX)); setSaved(false); }}
          id={bioId}
          placeholder={t("bio_placeholder")}
          className="resize-none h-24"
          dir={bio ? "auto" : undefined}
          maxLength={OWNER_BIO_MAX}
          data-testid="owner-bio-input"
        />
        <OrganicHint texts={[bio]} className="mt-1" />
        <div className="flex items-center justify-end">
          <span className="text-xs text-fg-muted tabular-nums" dir="ltr">
            {bio.length}/{OWNER_BIO_MAX}
          </span>
        </div>
        <WritingHelp
          kind="story"
          text={bio}
          fieldId={bioId}
          maxLength={OWNER_BIO_MAX}
          onOpenChange={setChoosing}
          onUse={(text) => {
            setBio(text);
            setSaved(false);
          }}
        />
      </div>

      {/* ONE explicit save for the bio (the photo self-persists on upload). */}
      <CardSaveButton t={t} saving={saving} saved={saved && !dirty} onClick={save} disabled={!dirty || choosing} />

      {error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {uiNames(error)}
        </InlineMessage>
      )}
    </div>
  );
}
