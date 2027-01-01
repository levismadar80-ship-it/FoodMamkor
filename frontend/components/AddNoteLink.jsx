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
import Pressable from "@/components/ui/Pressable";

/** @param {{ children: import("react").ReactNode, onClick: () => void, testId: string, className?: string }} props
 *   children: the words, with their «+». */
export default function AddNoteLink({ children, onClick, testId, className = "" }) {
  return (
    <Pressable type="button" onClick={onClick} className={`min-h-touch self-start text-start text-sm text-primary text-link focus-ring ${className}`.trim()} data-testid={testId}>
      {children}
    </Pressable>
  );
}
