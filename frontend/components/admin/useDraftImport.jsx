// @ts-check
"use client";
/**
 * Module:   useDraftImport
 * Purpose:  On a draft's admin edit page: tells the «הוסף למהמקור» extension
 *           which draft is open, and when the extension sent details here
 *           (#import), fills only the draft's empty fields and offers its
 *           photos for the gallery (MEH-4141).
 * Touches:  window.postMessage to the extension's admin-bridge.js.
 *           A live business with no logo gets only the profile picture, as
 *           the logo (MEH-3611): its other fields are never filled.
 * Does NOT: save anything (the form's «שמרו שינויים» does); replace a stored
 *           value (lib/extension-import.js toDraftFill); fill a business that
 *           is not a draft (only its empty logo, else a notice that nothing
 *           was added).
 * Related:  components/admin/useExtensionImport.js (the fragment and photos,
 *           shared with the new page); components/admin/ExtensionPhotoPicker.jsx.
 * History:  MEH-4141 (creation). MEH-3611 (the logo of a live business).
 */
import { useEffect, useMemo, useState } from "react";
import InlineMessage from "@/components/ui/InlineMessage";
import ExtensionPhotoPicker from "@/components/admin/ExtensionPhotoPicker";
import { announceDraft, toDraftFill } from "@/lib/extension-import";
import useExtensionImport, { SOURCE_KEY, importNotes } from "@/components/admin/useExtensionImport";

/**
 * @param {{ producer: Record<string, any> | null, ready: boolean, formKey?: unknown,
 *   categories: unknown, t: (key: string, values?: Record<string, any>) => string }} args
 *   ready — the viewer is a known admin.
 *   formKey — the edit form's React key. The values go to the form that was
 *   open when they arrived, once: a remount (a «ספרו לנו» save) gets nothing,
 *   so the note is not appended twice and a just-saved field is not put back.
 */
export default function useDraftImport({ producer, ready, categories, t, formKey = 0 }) {
  const isDraft = producer?.status === "draft";
  const id = producer?.id;
  const name = producer?.name;
  const instagram = producer?.instagram;
  // MEH-3611: a live business with no logo can still take the profile picture.
  const logoOnly = !!producer && !isDraft && !producer.logo_url;
  // Once the picture arrived for a business with no logo, keep saying so after
  // the save sets logo_url (otherwise the notice turns into «nothing was added»).
  const [logoOnlyAtImport, setLogoOnlyAtImport] = useState(false);
  useEffect(() => {
    if (!ready || !(isDraft || logoOnly) || !id) return;
    return announceDraft(window, { id: String(id), name, instagram, live: logoOnly });
  }, [ready, isDraft, logoOnly, id, name, instagram]);

  const { imported, photos, logo } = useExtensionImport(ready && !!producer, isDraft || logoOnly);
  // React's «adjust state while rendering» pattern: one extra render, once.
  if (logoOnly && imported && logo && !logoOnlyAtImport) setLogoOnlyAtImport(true);
  // The form reports when it took the values (onApplied); a form with
  // another key — a remount — gets nothing after that.
  const [appliedKey, setAppliedKey] = useState(/** @type {unknown} */ (undefined));
  const values = useMemo(() => {
    if (!imported || !producer || !isDraft) return null;
    const list = Array.isArray(categories) ? categories : [];
    return toDraftFill(imported, producer, { categories: list, notes: importNotes(t, imported.source, "notes_header_update") });
  }, [imported, producer, isDraft, categories, t]);
  const prefill = appliedKey === undefined || appliedKey === formKey ? values : null;
  const onApplied = () => setAppliedKey((k) => (k === undefined ? formKey : k));

  // MEH-3611: the profile picture, offered as the logo; AdminLogoField takes
  // it only while the business has none.
  const logoCandidate = (isDraft || logoOnly) && logo ? logo : null;
  if (!imported || !producer || (isDraft && !prefill)) return { notice: null, prefill: null, galleryExtra: null, onApplied, logoCandidate };
  const source = t(SOURCE_KEY[imported.source]);
  const notice = (
    <InlineMessage tone="info" variant="box" className="mb-6 rounded-md p-4" data-testid="extension-draft-banner">
      {isDraft
        ? t("producers.edit.import.banner", { source })
        : t((logoOnly && logo) || logoOnlyAtImport ? "producers.edit.import.logo_only" : "producers.edit.import.not_draft")}
    </InlineMessage>
  );
  /** @type {((upload: (files: File[]) => Promise<void>, busy: boolean) => any) | null} */
  const galleryExtra =
    isDraft && photos !== undefined
      ? (upload, busy) => (
          <ExtensionPhotoPicker photos={photos} source={source} upload={upload} busy={busy} hint={t("producers.edit.import.photos_hint")} />
        )
      : null;
  return { notice, prefill, galleryExtra, onApplied, logoCandidate };
}
