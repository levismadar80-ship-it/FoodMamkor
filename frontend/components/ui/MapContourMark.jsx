// @ts-check
/**
 * Module:   MapContourMark
 * Purpose:  The faint map-contour drawing in the top corner of a location
 *           screen (MEH-1430's LocationModal texture), shared by the two
 *           screens that ask where the visitor is.
 * Does NOT: take clicks or reach a screen reader (decorative only).
 * Related:  components/LocationModal.jsx, app/[locale]/home/HomeLocationSheet.jsx.
 * History:  MEH-1430 (drawn in LocationModal); Sapir 14/12 (moved here when
 *           the home location screen took it too).
 */

/** @param {{ className?: string }} props */
export default function MapContourMark({ className = "" }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 160 160"
      className={`pointer-events-none absolute top-0 end-0 w-40 h-40 text-primary opacity-[0.06] ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <path d="M160 18c-22 4-38 14-46 30s-4 34-20 44-38 6-52 18-18 32-14 50" />
      <path d="M160 40c-16 3-28 11-33 23s-2 27-15 36-30 6-42 15-14 24-11 46" />
      <path d="M160 62c-11 2-19 8-22 17s0 19-9 26-22 5-31 12-10 18-8 43" />
      <path d="M160 86c-7 1-12 5-13 11s1 12-5 17-14 4-20 9-6 12-5 37" />
      <circle cx="132" cy="112" r="6" />
    </svg>
  );
}
