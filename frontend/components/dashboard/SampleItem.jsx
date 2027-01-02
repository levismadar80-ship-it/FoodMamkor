// @ts-check
/**
 * Module:   SampleItem
 * Purpose:  «This is what one looks like», under an empty list of products or
 *           recipes: a picture place, a name and a line (MEH-1097, MEH-1172).
 * History:  MEH-4821 (creation, 2/1/2027).
 */
import Box from "@/components/ui/Box";

/** @param {{ icon: import("react").ElementType, label: string, title: string, meta: string }} props */
export default function SampleItem({ icon: Icon, label, title, meta }) {
  return (
    <div className="w-full max-w-sm text-start">
      <p className="mb-1 text-xs text-fg-muted">{label}</p>
      <Box tone="white" className="flex items-center gap-3 p-3">
        <Box tone="green" corner="field" bare className="flex h-14 w-14 shrink-0 items-center justify-center">
          <Icon size={24} className="text-fg-muted" aria-hidden="true" />
        </Box>
        <div className="min-w-0">
          <p className="text-sm font-medium text-text">{title}</p>
          <p className="text-xs text-fg-muted">{meta}</p>
        </div>
      </Box>
    </div>
  );
}
