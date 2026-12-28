// @ts-check
"use client";

/**
 * Module:   AdminDescriptionFields
 * Purpose:  The short and the full description on the admin producer form,
 *           with the same caps and counters the owner sees in her dashboard,
 *           so a page an admin writes is a page the owner can still edit.
 * Does NOT: save anything (the form's own PUT/POST carries both fields) or
 *           edit the owner's dashboard card (dashboard/edit/cards/DescriptionCard.jsx).
 * Related:  lib/business-text-limits.js (the caps); AdminOwnerStoryFields.jsx
 *           (same counter pattern).
 * History:  MEH-4229 (creation: admin had no cap, the server cut at 2000 in
 *           silence, and the owner's box stops at 750).
 */

import { useTranslations } from "next-intl";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { DESC_MAX, TAGLINE_MAX } from "@/lib/business-text-limits";

/** @param {{ value: string, max: number, testId: string }} props */
function Count({ value, max, testId }) {
  return <span dir="ltr" className="numeric" data-testid={testId}>{value.length}/{max}</span>;
}

/**
 * @param {{
 *   tagline: string,
 *   description: string,
 *   onChange: (field: "short_description" | "description", value: string) => void,
 * }} props
 */
export default function AdminDescriptionFields({ tagline, description, onChange }) {
  const t = useTranslations("admin.producers.form.fields");
  const tag = tagline ?? "";
  const desc = description ?? "";
  return (
    <>
      <div className="md:col-span-2">
        <Input
          label={t("short_description")}
          value={tag}
          maxLength={TAGLINE_MAX}
          onChange={(e) => onChange("short_description", e.target.value)}
          helperText={<Count value={tag} max={TAGLINE_MAX} testId="admin-tagline-count" />}
        />
      </div>
      <div className="md:col-span-2">
        {/* MEH-4014 rule kept: no slice. maxLength stops new input past the
            cap; a longer saved text stays whole and can only be shortened. */}
        <Textarea
          id="admin-description"
          label={t("description_full")}
          value={desc}
          maxLength={DESC_MAX}
          rows={6}
          className="resize-y"
          onChange={(e) => onChange("description", e.target.value)}
          helperText={<Count value={desc} max={DESC_MAX} testId="admin-description-count" />}
        />
      </div>
    </>
  );
}
