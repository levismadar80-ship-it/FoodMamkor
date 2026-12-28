// @ts-check
/**
 * Module:   ui/PhotoCount
 * Purpose:  «2/5» over a photo: which one is shown, out of how many.
 * Used by:  ImageGallery, Lightbox, public/ProductSheet (they move in the next
 *           phase).
 * Does NOT: change the photo or keep the index. The words of `label` are the
 *           caller's.
 * History:  MEH-4467 (28/12/2026)
 */

/**
 * @param {{
 *   current: number,
 *   total: number,
 *   label?: string,
 *   live?: boolean,
 *   testId?: string,
 *   className?: string,
 * }} props `current` counts from 1. `label` is the full sentence a screen
 * reader hears instead of the fraction. `live` announces each change.
 * `className` places the chip over the photo (absolute, offsets, z).
 */
export default function PhotoCount({ current, total, label, live = false, testId, className = "" }) {
  if (total < 2) return null;
  // A bare <div> may not carry a name, so a named one gets a role.
  const named = label ? { role: live ? "status" : "img", "aria-label": label } : {};
  return (
    <div
      {...named}
      aria-live={live ? "polite" : undefined}
      data-testid={testId}
      className={`pointer-events-none w-fit rounded-full bg-black/55 px-2.5 py-1 text-compact font-label-md text-white numeric ${className}`.trim()}
    >
      {/* Without its own direction an RTL paragraph can draw «5/2». */}
      <span dir="ltr">{`${current}/${total}`}</span>
    </div>
  );
}
