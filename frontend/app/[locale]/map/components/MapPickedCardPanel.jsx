// @ts-check
/**
 * Module:   MapPickedCardPanel
 * Purpose:  Everything under the picked business's card on /map, the same on a
 *           phone and on a computer (Sapir 26/12): open now and live offers,
 *           the name of the tapped point (a branch, a pickup point, MEH-1412),
 *           ONE row of actions (contact first, Waze, Google Maps, the route,
 *           the heart last; Sapir 20/12 and 21/12), and today's bag. Also the X
 *           and Escape. The X sits in the card's corner, so the caller's frame
 *           around the card and this panel is `relative`.
 * Does NOT: draw the card itself or its frame (the caller does), or float:
 *           MobileSheetSelectedCard floats it over the phone's map, MapCardList
 *           opens it under the active row of the computer's list. A card
 *           floating over the computer's map was removed in MEH-1010 because it
 *           repeated the list.
 */
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { MapPin, X } from "@phosphor-icons/react";

import Pressable from "@/components/ui/Pressable";
import { surfaceLook } from "@/components/ui/surface-look";
import { pointNameParts } from "@/lib/pickup-point-name";
import { useCityLabel } from "@/lib/place-names-context";
import { useAssistantSubject } from "@/lib/assistant-subject";
import MapPickedCardExtras, { MapPickedCardActions } from "./MapPickedCardExtras";  // MEH-4622
import MapPickupPointPanel, { isPickupPoint } from "./MapPickupPointPanel";  // MEH-3756
import MapRescueRow from "./MapRescueRow";  // MEH-3824
import { VisitRouteTile } from "./VisitRoute";  // MEH-4784

/**
 * @param {{ producer: any, location?: any, onClose?: (() => void) | null }} props
 */
export default function MapPickedCardPanel({ producer, location = null, onClose = null }) {
  const t = useTranslations();
  // MEH-4467: the pickup days stand right below, in the panel, so the name leaves them out.
  const cityLabel = useCityLabel();
  // MEH-4821: the header's assistant answers about the business picked here.
  useAssistantSubject(producer?.id ? { kind: "business", id: String(producer.id), name: producer.name || "" } : null);
  const days = isPickupPoint(location) ? location.pickup_days : null;
  const locationLabel = location?.label ? cityLabel(pointNameParts(location, { days }).name) : null;

  // MEH-0000: Escape closes the card. It lives HERE because this
  // component owns `onClose` and is mounted exactly when a business is picked.
  //
  // Scoped deliberately: a key that went to a text field, a select or anything
  // inside a dialog belongs to that control (clearing a combobox, closing the
  // filter sheet — e2e/flows/manual/map-01.spec.ts:252 covers the latter).
  // `[role="dialog"]` rather than a list of component names, so a future modal
  // is covered without editing this.
  //
  // docs/ACCESSIBILITY.md:50-53 requires Escape for a BLOCKING modal; this card
  // is not one, so this is above that bar rather than a fix to reach it.
  useEffect(() => {
    if (!onClose) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  /** @param {{ currentTarget: Element }} event */
  const close = (event) => {
    // The X leaves with the panel. In the computer's list the card stays, so a
    // keyboard user continues from its link and not from the top of the page.
    /** @type {HTMLElement | null | undefined} */
    const link = event.currentTarget.closest('[id^="card-"]')?.querySelector('[data-testid="map-chevron"]');
    link?.focus({ preventScroll: true });
    onClose?.();
  };

  return (
    <>
      {/* A pickup pin says its name in the pickup summary's quiet line (Sapir 1/1/2027, option A). */}
      {locationLabel && !isPickupPoint(location) ? (
        <p className="flex items-center gap-1 px-3 pt-2 text-xs text-fg-muted">
          <MapPin size={14} weight="fill" className="shrink-0 text-primary" aria-hidden="true" />
          <span data-testid="map-selected-card-location" className="truncate">{locationLabel}</span>
        </p>
      ) : null}
      <MapPickedCardExtras producer={producer} location={location} />
      <MapPickupPointPanel
        producer={producer}
        location={location}
        placeName={locationLabel}
        lead={<MapPickedCardActions producer={producer} part="contact" />}
        actions={
          <>
            <VisitRouteTile producer={producer} location={location} />
            <MapPickedCardActions producer={producer} part="save" />
          </>
        }
      />
      <div className="empty:hidden px-2 pb-2">
        <MapRescueRow producer={producer} />
      </div>
      {onClose && (
        <Pressable
          type="button"
          onClick={close}
          aria-label={t("common.aria.close")}
          data-testid="map-selected-card-close"
          className="absolute top-0 end-0 size-touch rounded-full flex items-center justify-center text-text hover:text-primary focus-ring"
        >
          <span className={`${surfaceLook("cream", "round")} w-7 h-7 flex items-center justify-center`} aria-hidden="true">
            <X size={14} weight="bold" />
          </span>
        </Pressable>
      )}
    </>
  );
}
