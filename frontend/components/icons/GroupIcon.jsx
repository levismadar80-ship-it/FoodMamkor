// @ts-check
/**
 * Module:   GroupIcon
 * Purpose:  One product-group icon (MEH-3055), drawn from the static file
 *           public/icons/product-groups.svg. Decoration: the group's name is
 *           always beside it, so it is hidden from screen readers.
 * Does NOT: choose the icon (lib/product-group-icons.js).
 */

/** @param {{ id: string, size?: number, className?: string }} props */
export default function GroupIcon({ id, size = 20, className = "" }) {
  return (
    <svg width={size} height={size} className={`shrink-0 ${className}`} aria-hidden="true" data-testid="group-icon" data-icon={id}>
      <use href={`/icons/product-groups.svg#${id}`} />
    </svg>
  );
}
