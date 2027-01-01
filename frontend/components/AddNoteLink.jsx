// @ts-check
/**
 * Module:   AddNoteLink
 * Purpose:  The one-line link that opens a note field, in a form where most
 *           people write none: «+ הערה להזמנה». One size, on the text's edge.
 * Does NOT: hold the field, or whether it is open.
 * Related:  components/RegistrationCta.jsx · components/public/OrderSheetChoices.jsx ·
 *           components/public/OrderSheetLines.jsx
 * History:  MEH-4821 (Sapir 1/1/2027: three notes, three sizes)
 */
import { Plus } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";

/** @param {{ children: import("react").ReactNode, onClick: () => void, testId: string, className?: string }} props
 *   children: the words; the plus is drawn here. */
export default function AddNoteLink({ children, onClick, testId, className = "" }) {
  return (
    <Pressable type="button" onClick={onClick} className={`inline-flex min-h-touch items-center gap-1 self-start text-start text-sm text-primary text-link focus-ring ${className}`.trim()} data-testid={testId}>
      <Plus size={14} aria-hidden="true" className="shrink-0" />
      {children}
    </Pressable>
  );
}
