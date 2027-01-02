// @ts-check
/**
 * Module:   tile-look
 * Purpose:  A small button, an icon over one or two words: the phone's account
 *           sheet and the language and appearance card in the settings.
 * Used by:  components/AccountSheet.jsx, components/DisplaySettingsCard.jsx
 * History:  MEH-4821 (creation)
 */
export const TILE =
  "flex min-h-touch min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-border px-1 py-3 text-center text-sm font-medium text-text hover:bg-background aria-expanded:border-primary [&>svg]:text-primary transition-colors duration-fast ease-quart motion-reduce:transition-none focus-ring";

/** The grid they sit in: as many in a row as fit, and what one opens takes its full width under them. */
export const TILE_GRID = "grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2";
