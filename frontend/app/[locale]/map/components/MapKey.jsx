// @ts-check
"use client";

import { useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Question, X } from "@phosphor-icons/react";

import { FLOATING_PANEL } from "@/components/ui/floating-panel";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import IconButton from "@/components/ui/IconButton";
import Heading from "@/components/ui/Heading";

/**
 * MapKey — "מה רואים במפה?" (MEH-2424).
 *
 * The map draws these marks (photo pin, glyph pin, verified badge,
 * cluster count, same-business cluster, pickup pin, approximate halo/dashed
 * ring, faded pins while one business is selected, the "you are here" dot —
 * the last three added in MEH-3119; a further row, the
 * pickup-layer control, left with that control on 13/11) and on a phone
 * explained none of them; the desktop legend lists
 * categories only. Big maps keep marks few and explain them on tap; when a
 * map does carry several encodings it offers one small "what's on the map"
 * panel. This is that panel, reachable on every viewport.
 *
 * Each row's sample is drawn by the map's own code (lib/map-marks.js, through
 * MapKeySample), so the key cannot teach a mark the map doesn't draw.
 *
 * Positioning belongs to the caller (MapPane renders one per shell): `buttonClassName` / `buttonStyle` place the ? control,
 * `panelClassName` places the panel inside the pane.
 */

// Same token set as NearMePill.jsx (MapPane's shared constant left with the
// pickup-layer toggle, 13/11).
const CONTROL_CLASS =
  "group w-11 h-11 md:shadow-lg items-center justify-center md:transition-colors z-map-controls focus-visible:ring-2 focus-visible:ring-primary";
const CONTROL_OFF = "text-primary max-md:text-fg-muted md:bg-surface-floating md:border md:border-border md:hover:bg-green-50";
const CONTROL_ON = "max-md:!bg-primary text-white md:bg-primary md:border md:border-primary";

// The samples come when the key opens, in a slot that already has their height.
const MapKeySample = dynamic(() => import("./MapKeySample"), { ssr: false });

const MARKS = ["photo", "verified", "cluster", "same_business", "pickup", "approximate", "dimmed", "my_location"];

/**
 * @param {{ buttonClassName?: string, buttonStyle?: import("react").CSSProperties, panelClassName?: string, testIdSuffix?: string }} props
 */
export default function MapKey({ buttonClassName = "", buttonStyle, panelClassName = "", testIdSuffix = "" }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef(null);
  const closeRef = useRef(null);
  const panelId = useId();

  const close = () => {
    setOpen(false);
    toggleRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <FloatingShape as={IconButton} position="absolute"
        ref={toggleRef}
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={panelId}
        label={t("map.pane.key.title")}
        data-testid={`map-key-toggle${testIdSuffix}`}
        data-replay-tap="" // a tap before React runs is kept (MEH-4467)
        style={buttonStyle}
        className={`${buttonClassName} ${CONTROL_CLASS} ${open ? CONTROL_ON : CONTROL_OFF}`}
      >
        <Question size={20} weight={open ? "bold" : "regular"} aria-hidden="true" className={FLOATING_ICON} />
      </FloatingShape>
      {open && (
        <section
          id={panelId}
          aria-labelledby={`${panelId}-title`}
          data-testid="map-key-panel"
          // MEH-4622: NearMePill hides while this is in the mobile shell
          // (group-has on group/mapshell) — it floated over the rows.
          data-map-key-panel=""
          className={`absolute z-map-controls ${FLOATING_PANEL} p-4 ${panelClassName}`}
        >
          <div className="flex items-start justify-between gap-3 mb-2">
            <Heading level={2} size={4} id={`${panelId}-title`}>
              {t("map.pane.key.title")}
            </Heading>
            <IconButton
              ref={closeRef}
              onClick={close}
              label={t("common.aria.close")}
              className="-m-2 inline-flex w-11 h-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:text-primary focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X size={16} weight="bold" aria-hidden="true" />
            </IconButton>
          </div>
          <ul className="space-y-2.5">
            {MARKS.map((mark) => (
              <li key={mark} className="flex items-center gap-3">
                {/* MEH-3119: a fixed-width slot so a two-mark sample keeps every label aligned */}
                <span className="shrink-0 w-16 h-8 flex items-center justify-center">
                  <MapKeySample mark={mark} />
                </span>
                <span data-testid="map-key-row" className="text-sm text-text leading-snug">
                  {t(`map.pane.key.${mark}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
