// @ts-check
"use client";

/**
 * Module:   FieldHelpLabel
 * Purpose:  A form field's label with a small «?» beside it that opens a
 *           one-line explanation of the field under the label (MEH-3740).
 *           The text comes from the caller (messages), so it shows with no
 *           server call.
 * Does NOT: draw the mark or its panel: ui/HelpMark does.
 * Related:  components/RecipeForm.jsx (nine fields) ·
 *           backend/app/data/form_maps/recipe.json (the field keys).
 * History:  MEH-3740 (creation) · MEH-3752 (labelId: a control named by
 *           aria-labelledby, such as a Switch)
 */

import HelpMark from "@/components/ui/HelpMark";

/**
 * @param {{ htmlFor?: string, labelId?: string, helpId?: string, as?: "h3" | "h4", label: string, help: string, required?: boolean, testId?: string }} props
 *   htmlFor: omit for a group heading (a <span>, not an orphan <label>).
 *   labelId: the label's own id, for a control that points at it with
 *   aria-labelledby.
 */
export default function FieldHelpLabel({ htmlFor, labelId, helpId, as, label, help, required = false, testId }) {
  // helpId: the field points its aria-describedby here; as="h3" / "h4": the label heads a section.
  const Tag = as ?? (htmlFor ? "label" : "span");
  return (
    <div className="mb-1">
      <div className="flex flex-wrap items-center gap-1">
        <Tag {...(htmlFor ? { htmlFor } : {})} id={labelId} className="text-sm font-medium text-text">
          {label}
          {required && (
            <>
              {" "}
              <span className="text-error" aria-hidden="true">*</span>
            </>
          )}
        </Tag>
        <HelpMark label={label} panelId={helpId} testId={testId}>
          {help}
        </HelpMark>
      </div>
    </div>
  );
}
