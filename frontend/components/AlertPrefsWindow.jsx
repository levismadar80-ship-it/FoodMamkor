// @ts-check
"use client";
/**
 * Module:   AlertPrefsWindow
 * Purpose:  «הודיעו לי כש…» opened from a bell: on a phone the site's one
 *           bottom sheet (ui/Dialog), from `from` pixels up a panel under the
 *           bell, which a press beside it or Escape closes.
 * Used by:  the business page (ProducerHeader.jsx) and /favorites.
 * Does NOT: draw the panel that opens in the page itself (FavoriteButton.jsx),
 *           nor read or save the choices (AlertPrefsPanel.jsx).
 * History:  MEH-4821 (creation: the two bells each drew a sheet of their own,
 *           one dimmed the page and one did not).
 */
import { wideFrom } from "@/lib/screen-widths";
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import AlertPrefsPanel from "@/components/AlertPrefsPanel";
import Dialog from "@/components/ui/Dialog";
import WindowHead from "@/components/ui/WindowHead";
import { currentOpener } from "@/lib/opener";
import { useMediaQuery } from "@/lib/use-client-store";
import { useDismiss } from "@/lib/use-dismiss";

/**
 * @param {{ producerId: any, producerName: string, onClose: () => void, from: number, place: string,
 *   bell?: { current: HTMLElement | null }, testId?: string }} props
 *   `place`: the classes that put the panel under its bell from `from` up.
 *   `bell`: a press on it is its own, so the panel does not close and open again.
 */
export default function AlertPrefsWindow({ producerId, producerName, onClose, from, place, bell, testId }) {
  const t = useTranslations("sweep_tail.alert_prefs");
  const wide = useMediaQuery(wideFrom(from)) === true;
  const panelRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const opener = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    opener.current = currentOpener();
  }, []);
  useDismiss(wide, bell ? [panelRef, bell] : [panelRef], (why) => {
    onClose();
    if (why === "escape") opener.current?.focus?.();
  });

  if (wide) {
    return (
      <div ref={panelRef} data-testid={testId} className={`enter-popover absolute z-alerts-sheet ${place}`}>
        <AlertPrefsPanel producerId={producerId} producerName={producerName} onClose={onClose} />
      </div>
    );
  }
  return (
    <Dialog mobileSheet onClose={onClose} labelledBy="alert-prefs-title" testId={testId}>
      <WindowHead id="alert-prefs-title" title={t("window_heading")} onClose={onClose} closeLabel={t("close_aria")} className="mb-3">
        <span className="own-direction">{producerName}</span>
      </WindowHead>
      <AlertPrefsPanel inWindow producerId={producerId} producerName={producerName} onClose={onClose} />
    </Dialog>
  );
}
