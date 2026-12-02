// @ts-check
"use client";
/**
 * Module:   useDraftImport
 * Purpose:  On a draft's admin edit page: tells the «הוסף למהמקור» extension
 *           which draft is open, and when the extension sent details here
 *           (#import), fills only the draft's empty fields and offers its
 *           photos for the gallery (MEH-4141).
 * Touches:  window.postMessage to the extension's admin-bridge.js.
 * Does NOT: save anything (the form's «שמרו שינויים» does); replace a stored
 *           value (lib/extension-import.js toDraftFill); touch a business that
 *           is not a draft (only a notice that nothing was added).
 * Related:  components/admin/useExtensionImport.js (the fragment and photos,
 *           shared with the new page); components/admin/ExtensionPhotoPicker.jsx.
 * History:  MEH-4141 (creation).
 */
import { useEffect, useMemo } from "react";
import InlineMessage from "@/components/ui/InlineMessage";
import ExtensionPhotoPicker from "@/components/admin/ExtensionPhotoPicker";
import { announceDraft, toDraftFill } from "@/lib/extension-import";
import useExtensionImport, { SOURCE_KEY, importNotes } from "@/components/admin/useExtensionImport";

/**
 * @param {{ producer: Record<string, any> | null, ready: boolean,
 *   categories: unknown, t: (key: string, values?: Record<string, any>) => string }} args
 *   ready — the viewer is a known admin.
 */
export default function useDraftImport({ producer, ready, categories, t }) {
  const isDraft = producer?.status === "draft";
  const id = producer?.id;
  const name = producer?.name;
  const instagram = producer?.instagram;
  useEffect(() => {
    if (!ready || !isDraft || !id) return;
    return announceDraft(window, { id: String(id), name, instagram });
  }, [ready, isDraft, id, name, instagram]);

  const { imported, photos } = useExtensionImport(ready && !!producer, isDraft);
  const prefill = useMemo(() => {
    if (!imported || !producer || !isDraft) return null;
    const list = Array.isArray(categories) ? categories : [];
    return toDraftFill(imported, producer, { categories: list, notes: importNotes(t, imported.source, "notes_header_update") });
  }, [imported, producer, isDraft, categories, t]);

  if (!imported || !producer) return { notice: null, prefill: null, galleryExtra: null };
  const source = t(SOURCE_KEY[imported.source]);
  const notice = (
    <InlineMessage tone="info" variant="box" className="mb-6 rounded-md p-4" data-testid="extension-draft-banner">
      {isDraft ? t("producers.edit.import.banner", { source }) : t("producers.edit.import.not_draft")}
    </InlineMessage>
  );
  /** @type {((upload: (files: File[]) => Promise<void>, busy: boolean) => any) | null} */
  const galleryExtra =
    isDraft && photos !== undefined
      ? (upload, busy) => (
          <ExtensionPhotoPicker photos={photos} source={source} upload={upload} busy={busy} hint={t("producers.edit.import.photos_hint")} />
        )
      : null;
  return { notice, prefill, galleryExtra };
}
