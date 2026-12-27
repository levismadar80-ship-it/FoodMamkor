// @ts-check
/**
 * Module:   AdminEmpty
 * Purpose:  The one «nothing here» box of an admin list: a sentence in a card.
 *           Ten screens each wrote it by hand, with two corner sizes.
 * Does NOT: say that a read failed (AdminLoadError), or fill a table's own
 *           empty row, or a visitor's screen (ui/EmptyState: icon and action).
 * Related:  components/admin/AdminLoadError.jsx, components/ui/EmptyState.jsx.
 */

/** @param {{ children: import("react").ReactNode, testId?: string }} props */
export default function AdminEmpty({ children, testId }) {
  return (
    <div
      data-testid={testId}
      className="bg-surface border border-border rounded-lg p-8 text-center text-fg-muted"
    >
      {children}
    </div>
  );
}
