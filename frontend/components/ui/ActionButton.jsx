// @ts-check
/**
 * Module:   ActionButton
 * Purpose:  One look for one action, on every screen. The caller names what the
 *           button does and the icon and the shape come from here:
 *           `ActionButton` print, download, copy, share, calendar, refresh, back;
 *           `AddButton` adds one more to a list; `RowAction` edits or deletes
 *           the row it stands in.
 * Does NOT: word anything (the caller's label; one wording per action is held
 *           by scripts/checks/action-words-guard.sh), or hold a screen's main
 *           button, which is a filled ui/Button.
 * Related:  __tests__/ActionButtonOwner.test.js stops an action icon drawn on
 *           a button by hand; docs/DESIGN.md «Icons».
 * History:  MEH-4821, Sapir 1/1/2027 (creation: 12 share buttons in six looks,
 *           25 "add" buttons in eight, and refresh with two different icons).
 */
import { ArrowRight, ArrowsClockwise, CalendarPlus, Check, Copy, DownloadSimple, EnvelopeSimple, PencilSimple, Plus, Printer, ShareNetwork, Trash } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";

const ICONS = {
  print: Printer,
  download: DownloadSimple,
  copy: Copy,
  share: ShareNetwork,
  calendar: CalendarPlus,
  refresh: ArrowsClockwise,
  email: EnvelopeSimple,
  // a step back inside a flow; a page's own way back is ui/BackLink
  back: ArrowRight,
};

/** @typedef {keyof typeof ICONS} Action */

/** The action's icon in its light circle, bare on a filled button.
 * `done`: a copy that reached the clipboard shows the check that pops in.
 * @param {{ action: Action, bare?: boolean, done?: boolean }} props */
export function ActionIcon({ action, bare = false, done = false }) {
  const Icon = done ? Check : ICONS[action];
  const icon = <Icon key={done ? "done" : "rest"} size={18} weight={done ? "bold" : undefined} aria-hidden="true" data-copy-icon={done ? "check" : undefined} className={done ? "copy-check-pop" : action === "back" ? "ltr:rotate-180" : undefined} />;
  if (bare) return icon;
  return (
    <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
      {icon}
    </span>
  );
}

/** Three quiet actions side by side: equal tiles, the icon above the word. */
export const ACTION_TILE =
  "press flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-lg border quiet-fill px-1 text-center text-sm font-medium text-text focus-ring";

/** The padding that lets the circle sit inside the pill's round end. */
export const ACTION_PAD = "ps-1.5 pe-4";

/**
 * @param {{ action: Action, children: React.ReactNode, done?: boolean, className?: string } & Record<string, any>} props
 *   The rest goes to ui/Button: onClick, busy, loading, disabled, data-testid, aria-*.
 *   done: the copy has just happened (the caller's `copied`).
 *   variant="primary" only where this action is the screen's main one (share a ready post).
 */
export default function ActionButton({ action, children, variant = "outlined", done, className = "", ...rest }) {
  const bare = variant !== "outlined";
  return (
    <Button size="sm" {...rest} variant={variant} className={`${bare ? "" : ACTION_PAD} ${className}`} leadingIcon={<ActionIcon action={action} bare={bare} done={done} />}>
      {children}
    </Button>
  );
}

const ADD = {
  // under a list, as wide as its rows: the place where the next one will be
  row: "flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border-[1.5px] border-dashed border-button-edge bg-surface px-4 hover:border-primary",
  // inside a form, beside other fields
  small: "inline-flex min-h-touch items-center gap-2 self-start rounded",
};

/** @param {{ size?: "row" | "small", children: React.ReactNode, className?: string } & Record<string, any>} props */
export function AddButton({ size = "row", children, className = "", ...rest }) {
  return (
    <Pressable {...rest} className={`press text-sm font-medium text-primary focus-ring disabled:opacity-50 ${ADD[size]} ${className}`}>
      {size === "row" ? (
        <Plus size={18} weight="bold" aria-hidden="true" />
      ) : (
        <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10">
          <Plus size={14} weight="bold" />
        </span>
      )}
      {children}
    </Pressable>
  );
}

const ROW = {
  edit: { Icon: PencilSimple, ink: "bg-primary/10 text-primary hover:bg-primary/20" },
  delete: { Icon: Trash, ink: "bg-danger-50 text-danger-600 hover:bg-danger-100" },
};

/**
 * @param {{ action: "edit" | "delete", label: string, href?: string, className?: string } & Record<string, any>} props
 *   label: what it acts on, in words: "מחיקה: לחם שאור". href: when it opens a page.
 */
export function RowAction({ action, label, href, className = "", ...rest }) {
  const { Icon, ink } = ROW[action];
  const look = `press grid size-touch shrink-0 place-items-center rounded-full focus-ring disabled:opacity-50 ${ink} ${className}`;
  const icon = <Icon size={20} aria-hidden="true" />;
  return href ? (
    <Link href={href} aria-label={label} {...rest} className={look}>{icon}</Link>
  ) : (
    <IconButton label={label} {...rest} className={look}>{icon}</IconButton>
  );
}
