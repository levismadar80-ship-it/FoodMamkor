// @ts-check
/**
 * Module:   FoodGlyphs
 * Purpose:  Vendored line glyphs shared by the category icon set and the badge
 *           icons (MEH-4356): the Tabler line shell, the «שמנים» olive-oil
 *           bottle and the «דבש» hive, so «בעונה» shows the same oil / honey
 *           glyph as the category.
 * Touches:  nothing (pure presentational SVG; no hooks, no I/O).
 * Does NOT: import @phosphor-icons/react, on purpose: lib/chip-icons.js imports
 *           this file, and ~24 tests mock Phosphor with a short list.
 *           Licences: frontend/lib/icons/LICENSES.md.
 */

/* ---------- vendored line shell (Tabler MIT, viewBox 24, normalized) ----------
 * Reads size/color/className; ignores Phosphor's `weight` prop (the vendored
 * glyphs are single-weight line art). `weight` is left in props and never
 * spread onto the <svg>, so it can't leak to the DOM. */
export function TablerGlyph({ size = 24, color = "currentColor", className, children }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// דבש · Material Symbols `hive` (Apache-2.0). Filled honeycomb (no stroke);
// viewBox is Material's -960 baseline. `color` fills; `weight`/`size` ignored
// beyond dimensions so it slots into the same render contract as the others.
export function Hive({ size = 24, color = "currentColor", className }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 -960 960 960"
      fill={color}
      className={className}
      aria-hidden="true"
    >
      <path d="m394-80-70-123H189l-87-154 69-123-69-123 87-154h135l70-123h172l70 123h135l87 154-69 123 69 123-87 154H636L566-80H394Zm243-429h100l54-94-54-94H637l-54 94 54 94ZM430-388h100l54-92-54-92H430l-54 92 54 92Zm0-244h100l54-94-54-94H430l-54 94 54 94ZM224-509h100l54-94-54-94H224l-54 94 54 94Zm0 246h100l54-94-55-94H223l-54 94 55 94Zm206 123h100l54-94-54-94H430l-54 94 54 94Zm207-123h100l54-94-54-94H637l-51 94 51 94Z" />
    </svg>
  );
}

// שמנים · SVG Repo #201507 "olive-oil" (CC0, public domain) — Sapir's pick.
// Reproduced as line paths on the shared 24 grid (bottle + capped neck + a
// vertical almond "olive" label) so it sits flush with the Tabler family (V4:
// strokeWidth 1.5 = Phosphor 6.25%). svgrepo.com can't reach the CC sandbox
// (MEH-397 WebFetch allowlist + proxy 403), so the CC0 original was redrawn
// from its rendered form rather than byte-copied — CC0 permits reproduction.
// Provenance: frontend/lib/icons/LICENSES.md.
export function OliveOil(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M10.5 4L10.5 6.2L7.2 9.2Q6.5 10 6.5 11.2L6.5 19.8Q6.5 22 8.7 22L15.3 22Q17.5 22 17.5 19.8L17.5 11.2Q17.5 10 16.8 9.2L13.5 6.2L13.5 4Z" />
      <path d="M10.5 4L10.5 2L13.5 2L13.5 4" />
      <path d="M12 10.6C14 10.6 15 13 15 15C15 17 14 19.4 12 19.4C10 19.4 9 17 9 15C9 13 10 10.6 12 10.6Z" />
    </TablerGlyph>
  );
}

// פירות · Tabler `apple` (MIT).
export function Apple(props) {
  return (
    <TablerGlyph {...props}>
      <path d="M4 11.319c0 3.102 .444 5.319 2.222 7.978c1.351 1.797 3.156 2.247 5.08 .988c.426 -.268 .97 -.268 1.397 0c1.923 1.26 3.728 .809 5.079 -.988c1.778 -2.66 2.222 -4.876 2.222 -7.977c0 -2.661 -1.99 -5.32 -4.444 -5.32c-1.267 0 -2.41 .693 -3.22 1.44a.5 .5 0 0 1 -.672 0c-.809 -.746 -1.953 -1.44 -3.22 -1.44c-2.454 0 -4.444 2.66 -4.444 5.319" />
      <path d="M7 12c0 -1.47 .454 -2.34 1.5 -3" />
      <path d="M12 7c0 -1.2 .867 -4 3 -4" />
    </TablerGlyph>
  );
}
