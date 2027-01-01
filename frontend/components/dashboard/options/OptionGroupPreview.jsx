// @ts-check
"use client";
/**
 * Module:   OptionGroupPreview
 * Purpose:  «כך זה ייראה ללקוחות» in the add-on group editor: the draft as the
 *           product sheet will show it, redrawn on every change. The rows can
 *           be pressed, so the owner feels what «אחת, חובה» does.
 * States:   no name or no add-on yet = nothing · one · many.
 * Does NOT: save anything or say what is wrong with the draft (problemOf).
 * Related:  components/public/OptionGroupChoice.jsx (the customer's own rows)
 * History:  MEH-4821 (creation; Sapir approved it 01/01/2027)
 */
import { useId, useState } from "react";
import { Eye } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import OptionGroupChoice from "@/components/public/OptionGroupChoice";
import { defaultCounts } from "@/lib/dish-choice";
import { previewGroup } from "@/lib/option-groups";

/** @param {{ draft: import("@/lib/option-groups").Draft }} props */
export default function OptionGroupPreview({ draft }) {
  const t = useTranslations("option_groups");
  const titleId = useId();
  const group = previewGroup(draft);
  // What was pressed here holds only while the rule and the add-ons stay the same.
  const shape = group && JSON.stringify([group.min_select, group.max_select, group.max_per_option, group.options.map((o) => [o.id, o.in_stock, o.is_default])]);
  const [pressed, setPressed] = useState(/** @type {{ shape: string | null, counts: import("@/lib/dish-choice").Counts }} */ ({ shape: null, counts: {} }));
  if (!group) return null;
  return (
    <section aria-labelledby={titleId} className="rounded-lg border border-border bg-background p-3" data-testid="option-group-preview">
      <p id={titleId} className="mb-2 flex items-center gap-2 text-sm font-medium text-text">
        <Eye size={18} className="shrink-0 text-primary" aria-hidden="true" />
        {t("preview_title")}
      </p>
      <div className="rounded-md bg-surface px-4 py-1">
        <OptionGroupChoice
          group={group}
          counts={pressed.shape === shape ? pressed.counts : defaultCounts([group])}
          onCounts={(counts) => setPressed({ shape, counts })}
        />
      </div>
    </section>
  );
}
