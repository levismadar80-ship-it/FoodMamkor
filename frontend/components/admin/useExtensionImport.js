// @ts-check
/**
 * Module:   useExtensionImport
 * Purpose:  Reads the «הוסף למהמקור» extension's #import fragment once, clears
 *           it from the address bar, and fetches the photos the extension
 *           stashed. Shared by the admin new page (MEH-4049) and a draft's
 *           edit page (MEH-4141).
 * Touches:  window.history (the fragment is removed); window.postMessage to
 *           the extension's admin-bridge.js for the photos.
 * Does NOT: turn the record into form values (lib/extension-import.js
 *           toFormPrefill / toDraftFill); save anything.
 * History:  MEH-4141 (moved out of admin/producers/new/page.js).
 */
import { useEffect, useRef, useState } from "react";
import { askForPhotos, readImportHash } from "@/lib/extension-import";

/**
 * @param {boolean} ready  true once the viewer is a known admin (and, on edit,
 *   the draft is loaded): a lapsed session goes to /login, and a fragment
 *   cleared before that would lose the import.
 * @param {boolean} [wantPhotos=true]  false when the page will not use them
 *   (a business that is no longer a draft); the extension then keeps them
 *   until they expire.
 */
export default function useExtensionImport(ready, wantPhotos = true) {
  const [imported, setImported] = useState(/** @type {import("@/lib/extension-import").ImportedBusiness | null} */ (null));
  // undefined = no photos coming · null = waiting for the extension · [] = none.
  const [photos, setPhotos] = useState(/** @type {string[] | null | undefined} */ (undefined));
  // MEH-3611: the profile picture the extension brought, offered as the logo.
  const [logo, setLogo] = useState("");
  // A ref, not only state: the fragment is gone after the first read, and
  // React may run this effect twice (Strict Mode).
  const importRef = useRef(/** @type {import("@/lib/extension-import").ImportedBusiness | null} */ (null));
  useEffect(() => {
    if (!ready) return;
    importRef.current ??= readImportHash(window.location.hash);
    const found = importRef.current;
    if (!found) return;
    setImported(found);
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (!found.photos_key || !wantPhotos) return;
    setPhotos(null);
    return askForPhotos(window, found.photos_key, (got, profile) => {
      setPhotos(got);
      setLogo(profile);
    });
  }, [ready, wantPhotos]);
  return { imported, photos, logo };
}

/** MEH-4049: the extension's source → the admin message key that names it. */
export const SOURCE_KEY = {
  instagram: "producers.form.fields.instagram",
  google_maps: "producers.new.import.source_google_maps",
};

/**
 * The note lines' labels, in the admin namespace's words.
 * @param {(key: string, values?: Record<string, any>) => string} t  useTranslations("admin")
 * @param {string} source  imported.source
 * @param {"notes_header" | "notes_header_update"} headerKey
 */
export function importNotes(t, source, headerKey) {
  return {
    header: t(`producers.new.import.${headerKey}`, { source: t(SOURCE_KEY[source]) }),
    source: t("producers.new.import.notes_source"),
    address: t("producers.new.import.notes_address"),
    externalCategory: t("producers.new.import.notes_category"),
    hours: t("producers.new.import.notes_hours"),
    photos: t("producers.new.import.notes_photos"),
  };
}
