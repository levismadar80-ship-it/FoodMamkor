// @ts-check
/**
 * Module:   CountDot
 * Purpose:  The small number on a tab, a menu row or an icon: how many wait.
 *           Nothing at zero, «99+» from a hundred.
 * Used by:  the admin and dashboard menus, the cart, the map key.
 * Does NOT: say what is counted: the control's own name does, so this is
 *           hidden from a screen reader unless `label` is given.
 * Related:  ui/StatePill.jsx (a state in a word).
 * History:  MEH-4467 (creation, 28/12/2026).
 */
const MOST = 99;
const TONES = { primary: "bg-primary text-white", warning: "bg-warning-200 text-warning-900" };

/** @param {{ count: number, label?: string, tone?: "primary" | "warning", testId?: string, className?: string }} props */
export default function CountDot({ count, label, tone = "primary", testId, className = "" }) {
  if (!(count > 0)) return null;
  const named = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <span
      {...named}
      data-testid={testId}
      className={`numeric inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-compact font-bold leading-none ${TONES[tone] ?? TONES.primary} ${className}`.trim()}
    >
      {count > MOST ? `${MOST}+` : count}
    </span>
  );
}
