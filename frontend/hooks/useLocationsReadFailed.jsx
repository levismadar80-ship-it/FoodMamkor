// @ts-check
/**
 * Module:   useLocationsReadFailed
 * Purpose:  The list of places could not be read (MEH-4467): the line that says
 *           so with its retry, and the word of it to the page, whose hours card
 *           waits for the same list.
 * Related:  app/[locale]/producer/dashboard/edit/LocationsEditor.jsx (its only caller),
 *           HoursCard.jsx beside it.
 */

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {boolean} failed the last read failed
 * @param {() => void} reload
 * @param {((failed: boolean) => void) | undefined} onReadFailed
 */
export default function useLocationsReadFailed(failed, reload, onReadFailed) {
  const t = useTranslations("settings.locations");
  useEffect(() => {
    onReadFailed?.(failed);
  }, [failed, onReadFailed]);
  if (!failed) return null;
  return (
    <div className="text-sm text-fg-muted">
      {t("load_failed")}{" "}
      <Pressable type="button" onClick={reload} className="text-primary underline">
        {t("load_retry_cta")}
      </Pressable>
    </div>
  );
}
