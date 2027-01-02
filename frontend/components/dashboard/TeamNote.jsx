// @ts-check
/**
 * Module:   TeamNote
 * Purpose:  What the team wrote to the owner about one item it sent back or
 *           turned down, in the item's row, above its buttons: «הערה מהצוות של
 *           מהמקור:» or «סיבת דחייה:», the same words on every list.
 * Does NOT: decide when it shows; the page does, by the item's status.
 * Related:  app/[locale]/producer/dashboard/recipes/page.js ·
 *           app/[locale]/producer/dashboard/experiences/page.js ·
 *           components/ui/StatePill.jsx (the badge above it, same colours).
 * History:  Refs MEH-4467 (creation, from the recipes page's two copies).
 */
import { surfaceLook } from "@/components/ui/surface-look";
import { useTranslations } from "next-intl";
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";

/** @param {{ kind: "changes" | "rejected", text: string, className?: string }} props */
export default function TeamNote({ kind, text, className = "" }) {
  const t = useTranslations("recipes.dashboard");
  const rejected = kind === "rejected";
  return (
    <p data-testid="team-note" className={`whitespace-pre-wrap p-3 text-sm [overflow-wrap:anywhere] ${rejected ? `text-danger-700 ${surfaceLook("danger", "row")}` : `text-warning-800 ${surfaceLook("warning", "row")}`} ${className}`}>
      <strong>{t(rejected ? "notes_rejected" : "notes_needs_revision")}</strong> <bdi>{text}</bdi>
    </p>
  );
}
