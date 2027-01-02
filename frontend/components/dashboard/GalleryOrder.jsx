"use client";
// @ts-check
/**
 * Module:   GalleryOrder
 * Purpose:  «סידור התמונות» in the owner's «תמונות» card: the gallery as a
 *           one-column list she reorders by dragging the handle or with the
 *           up / down arrows, until «סיום».
 * Does NOT: save (ImagesCard.finishOrder does), upload or remove a photo.
 * Related:  components/ProductOrganizer.jsx (the same handle and arrows, for
 *           products); components/dashboard/edit/cards/ImagesCard.jsx.
 * Why a list: framer-motion's Reorder, already used for products, orders along
 *           one axis and not in a wrapping grid. The arrows do the same job
 *           with one tap or a key (WCAG 2.5.7).
 * History:  MEH-4827 (creation, 25/12/2026).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Reorder, useDragControls } from "framer-motion";
import { ArrowDown, ArrowUp, DotsSixVertical } from "@phosphor-icons/react";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import ActionRow from "@/components/ui/ActionRow";
import { surfaceLook } from "@/components/ui/surface-look";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

const ICON_BTN =
  "inline-flex items-center justify-center size-touch rounded-sm text-fg-muted hover:text-text hover:bg-black/5 disabled:opacity-50 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-primary";

/**
 * The same photo can be in a gallery twice, and a list needs unique keys.
 * @param {string[]} images
 */
function withKeys(images) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  return images.map((url) => {
    const nth = seen.get(url) ?? 0;
    seen.set(url, nth + 1);
    return `${nth}|${url}`;
  });
}
/** @param {string} key */
const urlOf = (key) => key.slice(key.indexOf("|") + 1);

/**
 * @param {{
 *   images: string[],
 *   onChange: (next: string[]) => void,
 *   onDone: () => void,
 *   onCancel: () => void,
 *   busy?: boolean,
 * }} props
 */
export default function GalleryOrder({ images, onChange, onDone, onCancel, busy = false }) {
  const t = useTranslations("dashboard.producer.images");
  const list = useRef(/** @type {HTMLElement | null} */ (null));
  const moved = useRef(/** @type {{ to: number, step: number } | null} */ (null));
  const [announced, setAnnounced] = useState("");
  const keys = withKeys(images);

  // The link that opened the list is gone, so focus goes to the list.
  useEffect(() => list.current?.focus(), []);

  // Focus follows the photo she moved; at an edge, to its other arrow.
  useEffect(() => {
    if (!moved.current) return;
    const { to, step } = moved.current;
    moved.current = null;
    const arrows = list.current?.querySelectorAll("li")[to]?.querySelectorAll("[data-arrow]");
    const [up, down] = /** @type {HTMLButtonElement[]} */ ([...(arrows ?? [])]);
    const wanted = step < 0 ? up : down;
    (wanted?.disabled ? (step < 0 ? down : up) : wanted)?.focus();
  }, [images]);

  /** @param {number} from @param {number} step */
  const move = (from, step) => {
    const to = from + step;
    const next = [...images];
    next.splice(to, 0, ...next.splice(from, 1));
    moved.current = { to, step };
    setAnnounced(t("reorder.moved_live", { number: from + 1, position: to + 1, total: images.length }));
    onChange(next);
  };

  return (
    <div className="mt-4" data-testid="gallery-order">
      <Reorder.Group
        ref={list}
        axis="y"
        values={keys}
        onReorder={(next) => onChange(next.map(urlOf))}
        tabIndex={-1}
        aria-label={t("reorder.list_aria")}
        className="focus:outline-none max-w-md divide-y divide-border border-y border-border"
      >
        {keys.map((key, index) => (
          <GalleryOrderRow key={key} id={key} index={index} last={keys.length - 1} onMove={move} busy={busy} />
        ))}
      </Reorder.Group>
      <p role="status" className="sr-only">
        {announced}
      </p>
      <ActionRow className="mt-4">
        <Button size="sm" disabled={busy} onClick={onDone}>
          {busy ? t("saving") : t("reorder.done_cta")}
        </Button>
        <Button size="sm" variant="outlined" busy={busy} onClick={onCancel}>
          {t("cover.undo")}
        </Button>
      </ActionRow>
    </div>
  );
}

/** @param {{ id: string, index: number, last: number, onMove: (from: number, step: number) => void, busy: boolean }} props */
function GalleryOrderRow({ id, index, last, onMove, busy }) {
  const t = useTranslations("dashboard.producer.images");
  const controls = useDragControls();
  const number = index + 1;
  return (
    <Reorder.Item
      value={id}
      dragListener={false}
      dragControls={controls}
      className="flex items-center gap-3 bg-surface-card py-2"
      data-testid="gallery-order-row"
    >
      <IconButton
        label={t("reorder.drag_aria", { number })}
        busy={busy}
        tabIndex={-1} // a pointer's handle; keys use the arrows
        onPointerDown={(e) => controls.start(e)}
        className={`${ICON_BTN} shrink-0 cursor-grab touch-none`}
      >
        <DotsSixVertical size={20} aria-hidden="true" />
      </IconButton>
      {/* eslint-disable-next-line @next/next/no-img-element -- drag thumbnails Cloudinary already sized; next/image would resize them a second time */}
      <img
        src={optimizeCloudinary(urlOf(id), { aspectRatio: IMAGE_RATIOS.card, width: 320 })}
        alt=""
        draggable={false}
        className={`${surfaceLook("line", "field")} h-16 w-[5.25rem] shrink-0 object-cover`}
      />
      <span className={`min-w-0 flex-1 text-sm ${index === 0 ? "font-semibold text-primary" : "text-fg"}`}>
        {index === 0 ? t("cover.main_label") : t("coach.photo_n", { number })}
      </span>
      <span className="flex shrink-0 items-center">
        <IconButton
          data-arrow=""
          label={t("reorder.move_up_aria", { number })}
          busy={busy}
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          className={ICON_BTN}
        >
          <ArrowUp size={18} aria-hidden="true" />
        </IconButton>
        <IconButton
          data-arrow=""
          label={t("reorder.move_down_aria", { number })}
          busy={busy}
          disabled={index === last}
          onClick={() => onMove(index, 1)}
          className={ICON_BTN}
        >
          <ArrowDown size={18} aria-hidden="true" />
        </IconButton>
      </span>
    </Reorder.Item>
  );
}
