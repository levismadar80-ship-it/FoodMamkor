// @ts-check
/**
 * Module:   choice-row-look
 * Purpose:  The bordered row of a choice in a window: icon at the start, text
 *           beside it, so the icons stand in one column (ui/Button centres its
 *           content, and each row's icon landed elsewhere).
 * Does NOT: set width or text alignment. A button or Pressable adds
 *           `w-full text-start`; a link needs neither.
 * Related:  components/SupportContactSheet.jsx, components/HandoverChooser.jsx.
 */
export const choiceRowLook =
  "flex min-h-16 items-center gap-3 rounded-lg border border-border px-4 py-3 hover:bg-green-50 transition";
