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
import { AddButton } from "@/components/ui/ActionButton";

/** @param {{ children: import("react").ReactNode, onClick: () => void, testId: string, className?: string }} props
 *   children: the words; the plus is drawn here. */
export default function AddNoteLink({ children, onClick, testId, className = "" }) {
  return (
    <AddButton size="small" onClick={onClick} className={`text-start ${className}`.trim()} data-testid={testId}>
      {children}
    </AddButton>
  );
}
